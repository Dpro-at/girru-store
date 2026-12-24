// The checks a provider's API must pass. Used by the tests (against the mock) and by live-check.mjs (against your API).
import { createProviderClient, ProviderError } from './provider-client.mjs';

const TOOL = { type: 'function', function: { name: 'get_weather', description: 'Current weather in a city', parameters: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] } } };
const need = (ok, text) => { if (!ok) throw new Error(text); };
async function refusal(promise) {
  try { await promise; } catch (err) { if (err instanceof ProviderError) return err; throw err; }
  return null;
}

/** Runs every check; returns [{ name, ok, detail }]. `detail` never holds text from the provider. */
export async function runContract({ manifest, key, fetchImpl, timeouts }) {
  const make = (k) => createProviderClient({ manifest, key: k, enabled: true, fetchImpl, timeouts });
  const client = make(key), wrong = make('wrong-key-sent-by-the-contract-check');
  const model = manifest.test.model;
  const ask = (text, extra) => ({ model, messages: [{ role: 'user', content: text }], maxTokens: 400, ...extra });
  const checks = [];
  if (manifest.models.source === 'api') {
    checks.push(['Lists models, with the test model among them', async () => {
      const { models, skipped } = await client.listModels();
      need(models.some((m) => m.id === model), 'the test model is not in the list');
      return `${models.length} usable, ${skipped} skipped`;
    }]);
  }
  checks.push(
    ['Refuses a wrong key with 401 or 403', async () => {
      const err = await refusal(wrong.chat(ask('Hi')));
      need(err?.code === 'invalid_key', err ? `answered ${err.code}` : 'accepted a wrong key');
      return `HTTP ${err.status}`;
    }],
    ['Streams an answer and ends it properly', async () => {
      let pieces = 0;
      const r = await client.chat(ask('Say hello in one short sentence.', { onText: () => { pieces++; } }));
      need(r.text.trim(), 'the answer is empty');
      return `${pieces} piece(s), token usage ${r.usage ? 'reported' : 'not reported'}`;
    }],
    ['Refuses an unknown model with a 4xx status', async () => {
      const err = await refusal(client.chat({ ...ask('Hi'), model: 'girru-contract-check/no-such-model' }));
      need(err && err.status >= 400 && err.status < 500, err ? `answered ${err.code}` : 'accepted an unknown model');
      return `HTTP ${err.status}`;
    }],
  );
  if (manifest.capabilities.tools) {
    checks.push(['Returns a tool call with valid arguments', async () => {
      const r = await client.chat(ask('What is the weather in Wien? Use the tool.', { tools: [TOOL] }));
      need(r.toolCalls.length > 0, 'no tool call came back');
      need(typeof r.toolCalls[0].args.city === 'string', 'the arguments do not follow the schema');
      return `${r.toolCalls.length} call(s)`;
    }]);
  }
  const results = [];
  for (const [name, run] of checks) {
    try { results.push({ name, ok: true, detail: await run() }); }
    catch (err) { results.push({ name, ok: false, detail: err instanceof ProviderError ? `${err.code}${err.status ? ` (HTTP ${err.status})` : ''}` : err.message }); }
  }
  return results;
}
