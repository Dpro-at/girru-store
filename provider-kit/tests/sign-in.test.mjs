import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { asBearer, checkSignIn, redirectOf, signIn } from '../sign-in.mjs';
import { runContract } from '../contract.mjs';
import { GOOD_KEY, startMock } from '../mock-api.mjs';

const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../example-router/manifest.json'), 'utf8'));
const { signIn: browser } = manifest.api.auth;
const code = { ...manifest, api: { ...manifest.api, auth: { type: 'bearer', signIn: { flow: 'code', clientId: browser.clientId, deviceUrl: 'https://login.router.example/device', pageUrl: 'https://login.router.example/activate', tokenUrl: browser.tokenUrl } } } };
let api;
before(async () => { api = await startMock(); });
after(() => api.close());

/** A small sign-in server in memory; it gives out the mock API's own key as access. */
function company({ rotate = true } = {}) {
  const s = { codes: new Map(), refresh: null, device: 'allow', asked: 0, forms: [] };
  const answer = (status, body) => new Response(JSON.stringify(body), { status });
  const grant = (withRefresh) => answer(200, { access_token: GOOD_KEY, token_type: 'bearer', expires_in: 3600, ...(withRefresh ? { refresh_token: (s.refresh = randomBytes(12).toString('hex')) } : {}) });
  s.fetchImpl = async (url, init) => {
    const u = new URL(url); if (u.host !== 'login.router.example') return api.fetchFor(manifest)(url, init);
    const f = Object.fromEntries(new URLSearchParams(init.body)); s.forms.push(f);
    if (u.pathname === '/device') return answer(200, { device_code: 'device-1', user_code: 'WDJB-MJHT', interval: 1, expires_in: 60 });
    if (u.pathname === '/oauth/revoke') { const ok = f.token === s.refresh; s.refresh = null; return answer(ok ? 200 : 400, {}); }
    if (f.grant_type === 'refresh_token') return f.refresh_token === s.refresh ? grant(rotate) : answer(400, { error: 'invalid_grant' });
    if (f.grant_type === 'authorization_code') { const c = s.codes.get(f.code); return c && c.redirect === f.redirect_uri && c.challenge === createHash('sha256').update(f.code_verifier).digest('base64url') ? grant(true) : answer(400, { error: 'invalid_grant' }); }
    s.asked++; return s.asked < 2 ? answer(400, { error: 'authorization_pending' }) : s.device === 'allow' ? grant(true) : answer(400, { error: 'access_denied', error_description: 'secret text' });
  };
  /** The user's browser. */
  s.show = (how = {}) => (_text, url) => {
    const q = new URL(url).searchParams, back = new URL(q.get('redirect_uri'));
    s.codes.set('code-1', { redirect: q.get('redirect_uri'), challenge: q.get('code_challenge') });
    for (const [k, v] of Object.entries({ code: 'code-1', state: q.get('state'), ...how })) if (v !== null) back.searchParams.set(k, v);
    void fetch(back);
  };
  return s;
}

test('the address to allow has the provider id', () => assert.equal(redirectOf(manifest), 'http://127.0.0.1:53682/example-router'));
test('browser: sign in, the whole contract, renew, end', async () => {
  for (const rotate of [true, false]) {
    const c = company({ rotate }), s = await checkSignIn({ manifest, port: 0, show: c.show(), fetchImpl: c.fetchImpl });
    assert.deepEqual(s.results.map((r) => r.ok), [true, true]); assert.ok(!JSON.stringify(s.results).includes(GOOD_KEY));
    assert.deepEqual((await runContract({ manifest: asBearer(manifest), key: s.access, fetchImpl: c.fetchImpl })).filter((r) => !r.ok), []);
    await s.end(); assert.deepEqual(s.results.at(-1), { name: 'Ends the sign-in', ok: true, detail: 'ended' });
    assert.ok(c.forms.every((f) => f.client_id === browser.clientId && f.client_secret === undefined));
  }
});
test('browser: refused, another state, nobody there', async () => {
  const c = company(), run = (show, o) => signIn({ manifest, port: 0, show, fetchImpl: c.fetchImpl, ...o });
  await assert.rejects(run(c.show({ code: null, error: 'access_denied' })), /not allowed/);
  await assert.rejects(run(c.show({ state: 'x' }), { timeoutMs: 100 }), /nobody finished/);
  // A stranger's requests change nothing: the real answer still counts.
  const real = company();
  const t = await signIn({ manifest, port: 0, fetchImpl: real.fetchImpl, show: async (text, url) => {
    const { port } = new URL(new URL(url).searchParams.get('redirect_uri'));
    await new Promise((ok) => { const s = connect(port, '127.0.0.1', () => s.end('GET //[ HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n')); s.on('close', ok).resume(); });
    await fetch(`http://127.0.0.1:${port}/example-router?code=x&state=y`); real.show()(text, url);
  } });
  assert.equal(t.access, GOOD_KEY);
  await assert.rejects(run(() => {}, { timeoutMs: 50 }), /nobody finished/);
  assert.equal(c.forms.length, 0, 'no code was exchanged');
});
test('code: the page is the manifest’s; a refusal does not repeat the server’s text', async () => {
  const c = company(), shown = [];
  const t = await signIn({ manifest: code, show: (...a) => shown.push(a), fetchImpl: c.fetchImpl });
  assert.equal(t.access, GOOD_KEY); assert.deepEqual(shown, [['Type WDJB-MJHT on this page:', 'https://login.router.example/activate']]);
  const d = company(); d.device = 'refuse';
  await assert.rejects(signIn({ manifest: code, show() {}, fetchImpl: d.fetchImpl }), (e) => e.message === 'tokenUrl answered HTTP 400');
});
