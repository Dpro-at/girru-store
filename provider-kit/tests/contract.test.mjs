import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { inspect } from 'node:util';
import { createProviderClient, retryAfterSeconds } from '../provider-client.mjs';
import { GOOD_KEY, startMock } from '../mock-api.mjs';
import { runContract } from '../contract.mjs';

const manifest = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../example-router/manifest.json'), 'utf8'));
const timeouts = { list: 250, first: 250, idle: 150 };
const TOOL = { type: 'function', function: { name: 'get_weather', parameters: { type: 'object' } } };
const HI = { model: 'example/small-chat', messages: [{ role: 'user', content: 'Hi' }] };
let mock;
const client = (over = {}) => createProviderClient({ manifest, key: GOOD_KEY, enabled: true, fetchImpl: mock.fetchFor(over.manifest ?? manifest), timeouts, ...over });
/** The call must fail with this code, and nothing in the error may hold the key or the provider's text. */
async function fails(promise, code, extra = {}) {
  const err = await promise.then(() => assert.fail(`expected ${code}`), (e) => e);
  assert.equal(err.code, code, inspect(err));
  for (const [k, v] of Object.entries(extra)) assert.equal(err[k], v);
  assert.ok(!/mock-key|Problem with/.test(inspect(err, { depth: 9, showHidden: true })), 'the error holds the key or the provider text');
}
before(async () => { mock = await startMock(); });
beforeEach(() => { mock.mode = 'ok'; mock.requests.length = 0; });
after(() => mock.close());

test('the whole contract passes', async () => {
  const results = await runContract({ manifest, key: GOOD_KEY, fetchImpl: mock.fetchFor(manifest), timeouts });
  assert.equal(results.length, 5);
  assert.deepEqual(results.filter((r) => !r.ok), []);
});
test('the contract notices a broken API', async () => {
  mock.mode = 'cut';
  const results = await runContract({ manifest, key: GOOD_KEY, fetchImpl: mock.fetchFor(manifest), timeouts });
  assert.equal(results.find((r) => r.name.startsWith('Streams')).ok, false);
});

test('models: list, context size', async () => {
  const { models } = await client().listModels();
  assert.deepEqual(models, [{ id: 'example/small-chat', name: 'Small chat', contextTokens: 32768 }, { id: 'example/large-chat:free', name: 'example/large-chat:free' }]);
});
test('models: odd rows are left out, names are cleaned', async () => {
  mock.mode = 'models-odd';
  assert.deepEqual(await client().listModels(), { models: [{ id: 'example/small-chat', name: 'Small chat' }], skipped: 6 });
});
test('models: a page that is not a list, or too large, is refused', async () => {
  mock.mode = 'models-html'; await fails(client().listModels(), 'bad_response');
  mock.mode = 'models-huge'; await fails(client().listModels(), 'bad_response');
});
test('models: a fixed list makes no call', async () => {
  const list = [{ id: 'example/small-chat', name: 'Small chat' }];
  assert.deepEqual((await client({ manifest: { ...manifest, models: { source: 'manifest', list } } }).listModels()).models, list);
  assert.equal(mock.requests.length, 0);
});

test('key: a wrong key is refused, and its text never comes back', async () => {
  await fails(client({ key: 'mock-key-wrong' }).chat(HI), 'invalid_key', { status: 401 });
  mock.mode = 'forbidden'; await fails(client().chat(HI), 'invalid_key', { status: 403 });
});
for (const header of ['x-api-key', 'api-key']) test(`key: sends only ${header}`, async () => {
  const other = await startMock({ authHeader: header });
  try {
    const m = { ...manifest, api: { ...manifest.api, auth: { type: 'header', header, keyPageUrl: 'https://router.example/keys' } } };
    await createProviderClient({ manifest: m, key: GOOD_KEY, enabled: true, fetchImpl: other.fetchFor(m), timeouts }).chat(HI);
    assert.equal(other.requests[0].headers[header], GOOD_KEY);
    assert.equal(other.requests[0].headers.authorization, undefined);
  } finally { await other.close(); }
});

test('unknown or inconsistent authentication never reaches the network', async () => {
  for (const auth of [null, { type: 'other' }, { type: 'header' }, { type: 'header', header: 'x-custom' }, { type: 'bearer', header: 'api-key' }]) {
    const m = { ...manifest, api: { ...manifest.api, auth } };
    let called = false;
    await fails(client({ manifest: m, fetchImpl: async () => { called = true; } }).chat(HI), 'provider_rejected');
    assert.equal(called, false);
  }
});

test('streaming: text cut inside a character, comments, thinking and usage', async () => {
  const seen = [];
  const r = await client().chat({ ...HI, onText: (t) => seen.push(t) });
  assert.equal(r.text, 'Grüß dich, مرحبا');
  assert.equal(seen.join(''), r.text);
  assert.equal(r.reasoning, 'Short greeting.');
  assert.deepEqual(r.usage, { inputTokens: 12, outputTokens: 5 });
  assert.equal(r.finish, 'stop');
});
test('streaming: a stream that is cut, broken or fails inside is an error, not an answer', async () => {
  mock.mode = 'cut'; await fails(client().chat(HI), 'stream_cut');
  mock.mode = 'broken-json'; await fails(client().chat(HI), 'bad_response');
  mock.mode = 'error-inside'; await fails(client().chat(HI), 'provider_rate_limited');
});

test('errors: each status has one fixed code', async () => {
  mock.mode = 'server-error'; await fails(client().chat(HI), 'provider_unavailable', { status: 503 });
  mock.mode = 'no-credit'; await fails(client().chat(HI), 'provider_no_credit', { status: 402 });
  mock.mode = 'drop'; await fails(client().chat(HI), 'provider_unreachable');
  mock.mode = 'ok'; await fails(client().chat({ ...HI, model: 'nope' }), 'provider_rejected', { status: 404 });
});
test('errors: a redirect is not followed, so the key stays with the host', async () => {
  mock.mode = 'redirect';
  await fails(client().listModels(), 'provider_rejected', { status: 307 });
  assert.equal(mock.requests.length, 1);
});

test('rate limit: the wait time is given and nothing is sent again', async () => {
  mock.mode = 'rate-limit';
  await fails(client().chat(HI), 'provider_rate_limited', { status: 429, retryAfter: 7 });
  assert.equal(mock.requests.length, 1);
  assert.equal(retryAfterSeconds('999999'), 3600);
  assert.equal(retryAfterSeconds('soon'), undefined);
  assert.equal(retryAfterSeconds(new Date(20_000).toUTCString(), 10_000), 10);
});

test('timeouts: no answer, and an answer that goes silent', { timeout: 3000 }, async () => {
  mock.mode = 'hang'; await fails(client().listModels(), 'provider_timeout');
  await fails(client().chat(HI), 'provider_timeout');
  mock.mode = 'stall'; await fails(client().chat(HI), 'provider_timeout');
});
test('stop: the user\'s Stop ends the call at the provider too', async () => {
  mock.mode = 'stall';
  const stop = new AbortController(), before = mock.closed;
  await fails(client({ timeouts: { first: 5000, idle: 5000 } }).chat({ ...HI, signal: stop.signal, onText: () => stop.abort() }), 'stopped');
  for (let i = 0; i < 50 && mock.closed === before; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mock.closed, before + 1);
});

test('permissions: nothing is sent until the user turned it on and gave a key', async () => {
  const c = { manifest, key: GOOD_KEY, fetchImpl: mock.fetchFor(manifest) };
  await fails(createProviderClient(c).chat(HI), 'provider_not_enabled');
  await fails(createProviderClient({ ...c, enabled: 'yes' }).listModels(), 'provider_not_enabled');
  await fails(client({ key: '' }).chat(HI), 'key_not_configured');
  await fails(client({ key: 'a\r\nX-Evil: 1' }).chat(HI), 'invalid_key');
  assert.equal(mock.requests.length, 0);
});
test('permissions: what the manifest does not declare is not sent', async () => {
  const none = { ...manifest, capabilities: { ...manifest.capabilities, tools: false } };
  await fails(client({ manifest: none }).chat({ ...HI, tools: [TOOL] }), 'tools_not_supported');
  await fails(client().chat({ ...HI, messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }] }), 'images_not_supported');
  assert.equal(mock.requests.length, 0);
});
test('permissions: the request holds the chat and nothing about the user or the computer', async () => {
  await client().chat(HI);
  const [r] = mock.requests;
  assert.deepEqual(Object.keys(r.body).sort(), ['messages', 'model', 'stream']);
  assert.deepEqual(Object.keys(r.headers).filter((h) => !['host', 'connection', 'accept', 'accept-encoding', 'accept-language', 'sec-fetch-mode', 'user-agent', 'content-type', 'content-length', 'authorization'].includes(h)), []);
});
test('tools: two calls in pieces are put together, and only offered tools come back', async () => {
  const r = await client().chat({ ...HI, tools: [TOOL] });
  assert.deepEqual(r.toolCalls, [{ id: 'c1', name: 'get_weather', args: { city: 'Wien' } }, { id: 'c2', name: 'get_weather', args: { city: 'Graz' } }]);
  mock.mode = 'foreign-tool';
  await fails(client().chat({ ...HI, tools: [TOOL] }), 'unknown_tool');
});
