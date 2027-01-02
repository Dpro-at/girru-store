// Reference client: how Girru talks to a provider that is described only by its manifest.
// Node built-ins only. It never retries by itself, never follows a redirect with the key,
// and never passes on the provider's error text (it can repeat the key or the account).

export const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9_.:@/-]{0,79}$/;
const LIST_BYTES = 4 * 1024 * 1024, LINE_CHARS = 1024 * 1024, ANSWER_CHARS = 4 * 1024 * 1024, MAX_MODELS = 1000, MAX_CALLS = 64;

export class ProviderError extends Error {
  /** code: one of the fixed codes below; status and retryAfter are numbers or undefined. */
  constructor(code, { status, retryAfter } = {}) { super(code); this.name = 'ProviderError'; this.code = code; this.status = status; this.retryAfter = retryAfter; }
}

/** Fixed code for an HTTP status. The first four are the codes Girru already uses. */
export function statusCode(status) {
  if (status === 401 || status === 403) return 'invalid_key';
  if (status === 429) return 'provider_rate_limited';
  if (status >= 500 && status <= 599) return 'provider_unavailable';
  if (status === 402) return 'provider_no_credit';
  return 'provider_rejected';
}

/** Seconds to wait from a Retry-After header (number or date), 1 to 3600, or undefined. */
export function retryAfterSeconds(value, now = Date.now()) {
  if (!value) return undefined;
  const s = /^\d+$/.test(value.trim()) ? Number(value) : (Date.parse(value) - now) / 1000;
  return Number.isFinite(s) && s > 0 ? Math.min(3600, Math.max(1, Math.ceil(s))) : undefined;
}

export function createProviderClient({ manifest, key, enabled = false, fetchImpl = fetch, timeouts = {} }) {
  const t = { list: 15_000, first: (manifest.limits?.firstTokenSeconds ?? 60) * 1000, idle: 60_000, ...timeouts };
  const base = new URL(manifest.api.baseUrl);

  async function request(path, init, signal) {
    // The user's own choice comes first: without it nothing leaves the computer.
    if (enabled !== true) throw new ProviderError('provider_not_enabled');
    if (typeof key !== 'string' || !key) throw new ProviderError('key_not_configured');
    if (/[^\x21-\x7e]/.test(key)) throw new ProviderError('invalid_key');
    const url = new URL(`${manifest.api.baseUrl}${path}`);
    if (url.protocol !== 'https:' || url.host !== base.host) throw new ProviderError('provider_rejected');
    // Match the provider schema even when the caller supplied an unvalidated manifest.
    const { type, header } = manifest.api.auth ?? {};
    let auth;
    if (type === 'bearer' && header === undefined) auth = { Authorization: `Bearer ${key}` };
    else if (type === 'header' && header === 'x-api-key') auth = { 'x-api-key': key };
    else if (type === 'header' && header === 'api-key') auth = { 'api-key': key };
    else throw new ProviderError('provider_rejected');
    let res;
    try {
      res = await fetchImpl(url.href, { ...init, headers: { Accept: 'application/json', ...init.headers, ...auth }, redirect: 'manual', signal });
    } catch (err) {
      if (signal.aborted) throw err;
      throw new ProviderError('provider_unreachable');
    }
    if (res.status < 200 || res.status > 299 || !res.body) {
      await res.body?.cancel().catch(() => {});
      throw new ProviderError(statusCode(res.status), { status: res.status, retryAfter: retryAfterSeconds(res.headers.get('retry-after')) });
    }
    return res;
  }

  /** One timer for the whole call; tick(ms) starts it again. */
  function timer(ms, parent) {
    const own = new AbortController();
    let id = setTimeout(() => own.abort(), ms);
    return {
      signal: parent ? AbortSignal.any([own.signal, parent]) : own.signal,
      tick(next) { clearTimeout(id); id = setTimeout(() => own.abort(), next); },
      done() { clearTimeout(id); },
      error(err) {
        if (parent?.aborted) return new ProviderError('stopped');
        if (own.signal.aborted) return new ProviderError('provider_timeout');
        return err instanceof ProviderError ? err : new ProviderError('provider_unreachable');
      },
    };
  }

  return {
    /** The models this key can use: { models: [{ id, name, contextTokens? }], skipped }. */
    async listModels({ signal } = {}) {
      if (manifest.models.source === 'manifest') return { models: manifest.models.list, skipped: 0 };
      const guard = timer(t.list, signal);
      try {
        const res = await request('/models', { method: 'GET' }, guard.signal);
        const parts = [];
        let size = 0;
        for await (const part of res.body) {
          size += part.length;
          if (size > LIST_BYTES) throw new ProviderError('bad_response');
          parts.push(part);
        }
        let rows;
        try { rows = JSON.parse(Buffer.concat(parts).toString('utf8'))?.data; } catch { rows = null; }
        if (!Array.isArray(rows)) throw new ProviderError('bad_response');
        const models = new Map();
        for (const r of rows) {
          if (models.size >= MAX_MODELS) break;
          if (typeof r?.id !== 'string' || !MODEL_ID.test(r.id) || models.has(r.id)) continue;
          const context = r.context_length ?? r.context_window ?? r.max_model_len;
          const name = typeof r.name === 'string' ? r.name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 80) : '';
          models.set(r.id, { id: r.id, name: name || r.id, ...(Number.isInteger(context) && context >= 2048 && context <= 10_000_000 ? { contextTokens: context } : {}) });
        }
        return { models: [...models.values()], skipped: rows.length - models.size };
      } catch (err) { throw guard.error(err); } finally { guard.done(); }
    },

    /**
     * One streamed model step. Resolves with { text, reasoning, toolCalls, usage, finish }.
     * Tool calls are only returned: running one stays with Girru's own permissions.
     */
    async chat({ model, messages, tools = [], maxTokens, onText = () => {}, onReasoning = () => {}, signal }) {
      if (typeof model !== 'string' || !MODEL_ID.test(model)) throw new ProviderError('invalid_model');
      if (tools.length && !manifest.capabilities.tools) throw new ProviderError('tools_not_supported');
      if (!manifest.capabilities.imageInput && messages.some((m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url'))) throw new ProviderError('images_not_supported');
      const guard = timer(t.first, signal);
      const out = { text: '', reasoning: '', toolCalls: [], usage: null, finish: null };
      const calls = new Map();
      let ended = false, received = 0;
      const line = (raw) => {
        const s = raw.trim();
        if (!s.startsWith('data:')) return; // comments (": keep-alive"), event: and id: lines
        const payload = s.slice(5).trim();
        if (!payload) return;
        if (payload === '[DONE]') { ended = true; return; }
        received += payload.length;
        if (received > ANSWER_CHARS) throw new ProviderError('bad_response');
        let json;
        try { json = JSON.parse(payload); } catch { throw new ProviderError('bad_response'); }
        if (json?.error) throw new ProviderError(Number.isInteger(json.error.code) ? statusCode(json.error.code) : 'provider_unavailable');
        const u = json?.usage;
        if (u && Number.isInteger(u.prompt_tokens) && Number.isInteger(u.completion_tokens)) out.usage = { inputTokens: u.prompt_tokens, outputTokens: u.completion_tokens };
        const choice = json?.choices?.[0];
        if (!choice) return;
        const d = choice.delta ?? {};
        const thought = typeof d.reasoning_content === 'string' ? d.reasoning_content : typeof d.reasoning === 'string' ? d.reasoning : '';
        if (thought) { out.reasoning += thought; onReasoning(thought); }
        if (typeof d.content === 'string' && d.content) { out.text += d.content; onText(d.content); }
        for (const c of Array.isArray(d.tool_calls) ? d.tool_calls : []) {
          const i = Number.isInteger(c?.index) ? c.index : calls.size;
          const cur = calls.get(i) ?? { id: '', name: '', args: '' };
          if (typeof c?.id === 'string' && c.id) cur.id = c.id;
          if (typeof c?.function?.name === 'string') cur.name += c.function.name;
          if (typeof c?.function?.arguments === 'string') cur.args += c.function.arguments;
          calls.set(i, cur);
          if (calls.size > MAX_CALLS) throw new ProviderError('bad_response');
        }
        if (typeof choice.finish_reason === 'string') out.finish = choice.finish_reason;
      };
      try {
        const res = await request('/chat/completions', {
          method: 'POST',
          headers: { Accept: 'text/event-stream', 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, messages, stream: true, ...(tools.length ? { tools } : {}), ...(maxTokens ? { max_tokens: maxTokens } : {}) }),
        }, guard.signal);
        if (!/^text\/event-stream\b/i.test(res.headers.get('content-type') ?? '')) { await res.body.cancel().catch(() => {}); throw new ProviderError('bad_response'); }
        const decoder = new TextDecoder();
        let buffer = '';
        for await (const part of res.body) {
          guard.tick(t.idle);
          buffer += decoder.decode(part, { stream: true });
          const lines = buffer.split(/\r?\n/);
          buffer = lines.pop();
          if (buffer.length > LINE_CHARS) throw new ProviderError('bad_response');
          lines.forEach(line);
          if (ended) break;
        }
        if (!ended) line(buffer + decoder.decode());
        // A stream that just stops is a failure, not a short answer.
        if (!ended && !out.finish) throw new ProviderError('stream_cut');
        const offered = new Set(tools.map((x) => x.function?.name));
        for (const [, c] of [...calls].sort((a, b) => a[0] - b[0])) {
          let args;
          try { args = c.args.trim() ? JSON.parse(c.args) : {}; } catch { throw new ProviderError('bad_response'); }
          // Only a tool Girru offered in this very step may come back.
          if (!offered.has(c.name)) throw new ProviderError('unknown_tool');
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw new ProviderError('bad_response');
          out.toolCalls.push({ id: c.id, name: c.name, args });
        }
        return out;
      } catch (err) { throw guard.error(err); } finally { guard.done(); }
    },
  };
}
