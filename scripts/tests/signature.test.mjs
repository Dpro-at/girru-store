// index.sig.json checks (scripts/verify-signature.mjs). A throwaway key is made here; the real
// signing key stays offline with the maintainer. Run: node --test scripts/tests/signature.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { checkSignature } from '../verify-signature.mjs';

const ALG = 'ED25519+MLDSA65';
const b64 = (b) => Buffer.from(b).toString('base64url');
const sha = (t) => createHash('sha256').update(Buffer.from(t, 'utf8')).digest('hex');
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v);
const pair = () => ({ c: generateKeyPairSync('ed25519'), q: generateKeyPairSync('ml-dsa-65') });
const pub = (k) => 'gqp1:' + b64(JSON.stringify({ v: 1, alg: ALG, c: b64(k.c.publicKey.export({ format: 'der', type: 'spki' })), q: b64(k.q.publicKey.export({ format: 'der', type: 'spki' })) }));
function signDir(dir, k, over = {}) {
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  const setups = read('setups.json');
  const st = { v: 1, keyId: 'store-test', seq: 1, issued: '2026-12-09T00:00:00.000Z', expires: '2027-06-07T00:00:00.000Z', files: { 'index.json': sha(read('index.json')), 'setups.json': setups === null ? null : sha(setups) }, ...over };
  const data = Buffer.concat([Buffer.from(`girru-qsl/v1/sig\n${ALG}\nstore.index\n`), Buffer.from(canonical(st))]);
  const sig = 'gqs1:' + b64(JSON.stringify({ v: 1, alg: ALG, c: b64(sign(null, data, k.c.privateKey)), q: b64(sign(null, data, { key: k.q.privateKey, context: Buffer.from(`girru-qsl/v1/${ALG}`) })) }));
  fs.writeFileSync(path.join(dir, 'index.sig.json'), JSON.stringify({ ...st, sig }, null, 2));
}
const key = pair(), other = pair();
function store(keys = [{ keyId: 'store-test', publicKey: pub(key) }]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'store-sig-'));
  fs.mkdirSync(path.join(dir, 'signing'));
  fs.writeFileSync(path.join(dir, 'signing/store-keys.json'), JSON.stringify({ keys }));
  fs.writeFileSync(path.join(dir, 'index.json'), '{"schema":1,"items":[]}\n');
  fs.writeFileSync(path.join(dir, 'setups.json'), '{"schema":1,"items":[]}\n');
  return dir;
}
const now = new Date('2026-12-10T00:00:00Z');

test('a fresh signature verifies', () => { const d = store(); signDir(d, key); assert.equal(checkSignature(d, now).ok, true); });
test('missing → stale (warning), not broken', () => { const r = checkSignature(store(), now); assert.equal(r.ok, false); assert.equal(r.stale, true); });
test('index.json or setups.json changed after signing → stale', () => {
  const d = store(); signDir(d, key);
  fs.writeFileSync(path.join(d, 'index.json'), '{"schema":1,"items":[1]}\n');
  assert.equal(checkSignature(d, now).stale, true);
  const e = store(); signDir(e, key); fs.rmSync(path.join(e, 'setups.json'));
  assert.equal(checkSignature(e, now).stale, true);
});
test('expired → stale', () => { const d = store(); signDir(d, key); assert.equal(checkSignature(d, new Date('2027-07-01')).stale, true); });
test('another key, an unknown key id, a revoked key, or an edited statement → broken', () => {
  let d = store(); signDir(d, other); assert.match(checkSignature(d, now).problem, /does not verify/);
  d = store(); signDir(d, key, { keyId: 'store-x' }); assert.match(checkSignature(d, now).problem, /unknown key/);
  d = store([{ keyId: 'store-test', publicKey: pub(key), revoked: true }]); signDir(d, key); assert.match(checkSignature(d, now).problem, /revoked/);
  d = store(); signDir(d, key); const s = JSON.parse(fs.readFileSync(path.join(d, 'index.sig.json'))); s.seq = 9; fs.writeFileSync(path.join(d, 'index.sig.json'), JSON.stringify(s));
  assert.match(checkSignature(d, now).problem, /does not verify/);
  for (const r of [checkSignature(d, now)]) assert.notEqual(r.stale, true);
});
test('the real key list holds only public keys', () => {
  const k = JSON.parse(fs.readFileSync(new URL('../../signing/store-keys.json', import.meta.url)));
  assert.ok(k.keys.length >= 1);
  for (const x of k.keys) { assert.deepEqual(Object.keys(x).sort().filter((n) => n !== 'revoked'), ['added', 'keyId', 'publicKey']); assert.match(x.publicKey, /^gqp1:/); }
});
