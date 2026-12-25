// providers.json (scripts/providers.mjs) and its signature. A throwaway key is made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { buildProviders } from '../providers.mjs';
import { checkProviderSignature } from '../verify-signature.mjs';

const SAMPLE = path.join(import.meta.dirname, '../../provider-kit/example-router');
const sha = (b) => createHash('sha256').update(b).digest('hex');
function store(ids = [], edit = () => {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'store-providers-'));
  fs.mkdirSync(path.join(root, 'providers')); fs.writeFileSync(path.join(root, 'providers/.gitkeep'), '');
  for (const id of ids) {
    const dir = path.join(root, 'providers', id);
    fs.cpSync(SAMPLE, dir, { recursive: true });
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8').replaceAll('router.example', `${id}.com`).replace('"example-router"', `"${id}"`));
    edit(m, id);
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
  }
  return root;
}

test('no provider yet is an empty list', () => assert.deepEqual(buildProviders(store()), { schema: 1, providers: [] }));
test('a provider is listed with its manifest and the checksum of each logo', () => {
  const root = store(['beta-router', 'acme-router']), { providers } = buildProviders(root);
  assert.deepEqual(providers.map((p) => p.manifest.id), ['acme-router', 'beta-router']);
  assert.deepEqual(providers[0].logos, { 'logo.png': sha(fs.readFileSync(path.join(SAMPLE, 'logo.png'))), 'logo-small.png': sha(fs.readFileSync(path.join(SAMPLE, 'logo-small.png'))) });
});
test('a bad manifest, the sample, a loose file and a second entry for one host are refused', () => {
  assert.throws(() => buildProviders(store(['acme-router'], (m) => { delete m.privacy; })), /acme-router: manifest: privacy is missing/);
  assert.throws(() => buildProviders(store(['example-router'])), /the sample stays/);
  const root = store(); fs.writeFileSync(path.join(root, 'providers/x.json'), '{}');
  assert.throws(() => buildProviders(root), /only provider folders/);
  assert.throws(() => buildProviders(store(['acme-router', 'beta-router'], (m) => { delete m.api.auth.signIn; m.api.baseUrl = 'https://api.acme-router.com/v1'; })), /already used by providers\/acme-router/);
});
test('a dotted host is not a second entry for the same host', () => {
  assert.throws(() => buildProviders(store(['acme-router', 'beta-router'], (m, id) => { m.api.baseUrl = `https://api.acme-router.com${id === 'beta-router' ? '.' : ''}/v1`; })), /end the host name with a dot/);
});

const ALG = 'ED25519+MLDSA65', b64 = (b) => Buffer.from(b).toString('base64url');
const key = { c: generateKeyPairSync('ed25519'), q: generateKeyPairSync('ml-dsa-65') };
const spki = (k) => b64(k.publicKey.export({ format: 'der', type: 'spki' }));
const now = new Date('2026-12-25T00:00:00Z');
function signed({ label = 'store.providers', ...over } = {}) {
  const dir = store(), list = '{"schema":1,"providers":[]}\n';
  fs.mkdirSync(path.join(dir, 'signing'));
  fs.writeFileSync(path.join(dir, 'signing/store-keys.json'), JSON.stringify({ keys: [{ keyId: 'store-test', publicKey: `gqp1:${b64(JSON.stringify({ v: 1, alg: ALG, c: spki(key.c), q: spki(key.q) }))}` }] }));
  fs.writeFileSync(path.join(dir, 'providers.json'), list);
  const s = { v: 1, keyId: 'store-test', seq: 1, issued: '2026-12-24T00:00:00.000Z', expires: '2027-06-01T00:00:00.000Z', file: sha(list), ...over };
  const text = `{${Object.keys(s).sort().map((k) => `${JSON.stringify(k)}:${JSON.stringify(s[k])}`).join(',')}}`;
  const data = Buffer.from(`girru-qsl/v1/sig\n${ALG}\n${label}\n${text}`);
  const sig = `gqs1:${b64(JSON.stringify({ v: 1, alg: ALG, c: b64(sign(null, data, key.c.privateKey)), q: b64(sign(null, data, { key: key.q.privateKey, context: Buffer.from(`girru-qsl/v1/${ALG}`) })) }))}`;
  fs.writeFileSync(path.join(dir, 'providers.sig.json'), JSON.stringify({ ...s, sig }));
  return dir;
}
test('the signature of providers.json: good, missing, changed, expired, or made for the index', () => {
  assert.equal(checkProviderSignature(signed(), now).ok, true);
  assert.equal(checkProviderSignature(store(), now).stale, true);
  const d = signed(); fs.appendFileSync(path.join(d, 'providers.json'), ' ');
  assert.equal(checkProviderSignature(d, now).stale, true);
  assert.equal(checkProviderSignature(signed(), new Date('2027-07-01')).stale, true);
  const other = checkProviderSignature(signed({ label: 'store.index' }), now);
  assert.equal(other.ok, false); assert.match(other.problem, /does not verify/);
});
