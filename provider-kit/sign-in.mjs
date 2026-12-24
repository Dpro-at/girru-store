// Reference sign-in: how Girru signs a user in on your page (api.auth.signIn in the manifest).
// Node built-ins only. A public client: a one-time proof (PKCE) instead of a secret. The access stays in
// memory, is never printed, and errors never repeat your server's text.
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

/** The address to allow for Girru at your sign-in server, for flow "browser". */
export const redirectOf = (manifest, port = 53682) => `http://127.0.0.1:${port}/${manifest.id}`;
const fail = (text) => { throw new Error(text); };

async function post(url, fields, fetchImpl) {
  let res;
  try { res = await fetchImpl(url, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000), headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() }); }
  catch { fail(`${new URL(url).pathname} did not answer`); }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body: body && typeof body === 'object' ? body : {} };
}
function tokens({ status, body }) {
  if (status < 200 || status > 299) fail(`tokenUrl answered HTTP ${status}`);
  if (typeof body.access_token !== 'string' || !/^[\x21-\x7e]{4,8000}$/.test(body.access_token)) fail('tokenUrl gave no usable access_token');
  if (body.token_type !== undefined && String(body.token_type).toLowerCase() !== 'bearer') fail('token_type must be Bearer');
  return { access: body.access_token, refresh: typeof body.refresh_token === 'string' ? body.refresh_token : null, expiresIn: Number(body.expires_in) || null };
}

/** Opens a small server on this computer and waits for the way back with our own state. */
function wayBack(manifest, state, port) {
  let settle; const code = new Promise((ok, no) => { settle = { ok, no }; });
  code.catch(() => {}); // may fail before anyone waits for it
  const server = http.createServer((req, res) => {
    const u = req.method === 'GET' && URL.canParse(req.url, 'http://127.0.0.1') ? new URL(req.url, 'http://127.0.0.1') : null;
    if (!u) { res.writeHead(400).end(); return; }
    if (u.pathname !== `/${manifest.id}` || !(u.searchParams.has('code') || u.searchParams.has('error'))) { res.writeHead(404).end(); return; }
    // Without our state it is not your answer: it cannot stop the sign-in.
    if (u.searchParams.get('state') !== state) { res.writeHead(400).end(); return; }
    res.writeHead(200, { 'Content-Type': 'text/plain', Connection: 'close' }).end('You can close this window.');
    if (!u.searchParams.get('code')) settle.no(new Error('the sign-in was not allowed'));
    else settle.ok(u.searchParams.get('code'));
  });
  return new Promise((ready, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ready({ port: server.address().port, code, close: () => server.close() })); });
}

/** Signs in once. `show(text, url)` tells the user what to open. Returns { access, refresh, expiresIn }. */
export async function signIn({ manifest, show, fetchImpl = fetch, port = 53682, timeoutMs = 300_000 }) {
  const s = manifest.api.auth.signIn ?? fail('the manifest has no signIn'), scope = (s.scopes ?? []).join(' ');
  if (s.flow === 'browser') {
    const verifier = randomBytes(48).toString('base64url'), state = randomBytes(24).toString('base64url'), back = await wayBack(manifest, state, port);
    try {
      const redirect = redirectOf(manifest, back.port), u = new URL(s.authorizeUrl);
      for (const [k, v] of Object.entries({ client_id: s.clientId, response_type: 'code', redirect_uri: redirect, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', state, ...(scope ? { scope } : {}) })) u.searchParams.set(k, v);
      show('Open this page and allow Girru:', u.href);
      const code = await Promise.race([back.code, wait(timeoutMs, null, { ref: false }).then(() => fail('nobody finished the sign-in'))]);
      return tokens(await post(s.tokenUrl, { grant_type: 'authorization_code', client_id: s.clientId, code, code_verifier: verifier, redirect_uri: redirect }, fetchImpl));
    } finally { back.close(); }
  }
  const d = await post(s.deviceUrl, { client_id: s.clientId, ...(scope ? { scope } : {}) }, fetchImpl);
  if (d.status < 200 || d.status > 299) fail(`deviceUrl answered HTTP ${d.status}`);
  const user = d.body.user_code;
  if (typeof d.body.device_code !== 'string' || typeof user !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 -]{2,18}[A-Za-z0-9]$/.test(user)) fail('deviceUrl gave no usable code');
  show(`Type ${user} on this page:`, s.pageUrl);
  let every = Math.min(60, Math.max(1, Number(d.body.interval) || 5)) * 1000;
  for (const end = Date.now() + Math.min(timeoutMs, (Number(d.body.expires_in) || 900) * 1000); Date.now() < end;) {
    await wait(every);
    const r = await post(s.tokenUrl, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', client_id: s.clientId, device_code: d.body.device_code }, fetchImpl);
    if (r.status >= 400 && r.body.error === 'authorization_pending') continue;
    if (r.status >= 400 && r.body.error === 'slow_down') { every += 5000; continue; }
    return tokens(r);
  }
  return fail('nobody finished the sign-in');
}
export async function renew({ manifest, refresh, fetchImpl = fetch }) {
  const s = manifest.api.auth.signIn, next = tokens(await post(s.tokenUrl, { grant_type: 'refresh_token', client_id: s.clientId, refresh_token: refresh }, fetchImpl));
  return { ...next, refresh: next.refresh ?? refresh };
}
/** Ends a sign-in. True when the server took it. */
export async function revoke({ manifest, token, fetchImpl = fetch }) {
  const s = manifest.api.auth.signIn;
  return !!s.revokeUrl && (await post(s.revokeUrl, { token, token_type_hint: 'refresh_token', client_id: s.clientId }, fetchImpl)).status === 200;
}
/** The manifest for calls with a sign-in: always "Authorization: Bearer". */
export const asBearer = (manifest) => ({ ...manifest, api: { ...manifest.api, auth: { type: 'bearer' } } });

/** Every step a user's sign-in goes through; results like runContract, never with a token in them. */
export async function checkSignIn({ manifest, show, fetchImpl, port, timeoutMs }) {
  const out = [], step = async (name, fn) => { try { const [detail, value] = await fn(); out.push({ name, ok: true, detail }); return value; } catch (err) { out.push({ name, ok: false, detail: err.message }); return null; } };
  let t = await step('Signs in on your page', async () => { const x = await signIn({ manifest, show, fetchImpl, port, timeoutMs }); return [x.expiresIn ? `access for ${x.expiresIn} seconds` : 'access without an end', x]; });
  if (!t) return { results: out, access: null, end: async () => {} };
  if (t.refresh) t = await step('Renews without the user', async () => ['new access received', await renew({ manifest, refresh: t.refresh, fetchImpl })]) ?? t;
  else if (t.expiresIn) out.push({ name: 'Renews without the user', ok: true, detail: 'no refresh_token: users sign in again each time the access ends' });
  return { results: out, access: t.access, end: () => (manifest.api.auth.signIn.revokeUrl ? step('Ends the sign-in', async () => ((await revoke({ manifest, token: t.refresh ?? t.access, fetchImpl })) ? ['ended', true] : fail('revokeUrl did not answer HTTP 200'))) : undefined) };
}
