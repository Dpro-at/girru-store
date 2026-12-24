#!/usr/bin/env node
// Checks index.sig.json: the signed statement Girru uses to trust index.json and setups.json,
// and providers.sig.json, the same for providers.json (model providers).
// The maintainer signs offline with the Girru signing tool; the private key is never in this
// repository. Public keys: signing/store-keys.json (the same keys Girru pins).
// Node 24+ (ML-DSA), no packages.
//
//   node scripts/verify-signature.mjs          prints the result; exit 1 only for a broken or
//                                              foreign signature, a warning when it is out of date
//   node scripts/verify-signature.mjs --strict also fails when it is missing or out of date
import fs from 'node:fs';
import path from 'node:path';
import { createHash, createPublicKey, verify } from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const LABEL = 'store.index', PROVIDER_LABEL = 'store.providers';
const ALG = 'ED25519+MLDSA65';
const KEYS = ['v', 'keyId', 'seq', 'issued', 'expires', 'files', 'sig'];
const PROVIDER_KEYS = ['v', 'keyId', 'seq', 'issued', 'expires', 'file', 'sig'];

const sha256 = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
const b64 = (s) => { if (typeof s !== 'string' || !/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('bad base64url'); return Buffer.from(s, 'base64url'); };
const exact = (o, keys) => o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).sort().join() === [...keys].sort().join();
// Same canonical JSON as Girru: sorted keys, no spaces.
const canonical = (v) => Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  : JSON.stringify(v);

function decodePublicKey(text) {
  if (typeof text !== 'string' || !text.startsWith('gqp1:')) throw new Error('public key: not gqp1');
  const r = JSON.parse(b64(text.slice(5)).toString('utf8'));
  if (!exact(r, ['v', 'alg', 'c', 'q']) || r.v !== 1 || r.alg !== ALG) throw new Error('public key: unsupported');
  const classic = createPublicKey({ key: b64(r.c), format: 'der', type: 'spki' });
  const pq = createPublicKey({ key: b64(r.q), format: 'der', type: 'spki' });
  if (classic.asymmetricKeyType !== 'ed25519' || pq.asymmetricKeyType !== 'ml-dsa-65') throw new Error('public key: wrong key types');
  return { classic, pq };
}

function verifyComposite(key, message, sigText, label = LABEL) {
  if (typeof sigText !== 'string' || !sigText.startsWith('gqs1:')) return false;
  let r;
  try { r = JSON.parse(b64(sigText.slice(5)).toString('utf8')); } catch { return false; }
  if (!exact(r, ['v', 'alg', 'c', 'q']) || r.v !== 1 || r.alg !== ALG) return false;
  const data = Buffer.concat([Buffer.from(`girru-qsl/v1/sig\n${ALG}\n${label}\n`, 'utf8'), Buffer.from(message, 'utf8')]);
  try {
    const c = b64(r.c), q = b64(r.q);
    return c.length === 64 && q.length === 3309 && verify(null, data, key.classic, c)
      && verify(null, data, { key: key.pq, context: Buffer.from(`girru-qsl/v1/${ALG}`, 'utf8') }, q);
  } catch { return false; }
}

/** { ok, problem?, stale?, statement? } for the files in `dir`. */
export function checkSignature(dir = ROOT, now = new Date()) {
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  const sigText = read('index.sig.json');
  if (sigText === null) return { ok: false, stale: true, problem: 'index.sig.json is missing' };
  let s;
  try { s = JSON.parse(sigText); } catch { return { ok: false, problem: 'index.sig.json is not JSON' }; }
  if (!exact(s, KEYS) || s.v !== 1 || !exact(s.files, ['index.json', 'setups.json'])) return { ok: false, problem: 'index.sig.json has the wrong shape' };
  const keys = JSON.parse(read('signing/store-keys.json') ?? '{"keys":[]}').keys;
  const entry = keys.find((k) => k.keyId === s.keyId);
  if (!entry) return { ok: false, problem: `unknown key ${s.keyId}` };
  if (entry.revoked) return { ok: false, problem: `key ${s.keyId} is revoked` };
  const { sig, ...statement } = s;
  if (!verifyComposite(decodePublicKey(entry.publicKey), canonical(statement), sig)) return { ok: false, problem: 'the signature does not verify' };
  const setups = read('setups.json');
  if (s.files['index.json'] !== sha256(read('index.json') ?? '') || s.files['setups.json'] !== (setups === null ? null : sha256(setups))) {
    return { ok: false, stale: true, statement, problem: 'index.json or setups.json changed after signing: the maintainer must sign again' };
  }
  if (Date.parse(s.expires) <= now.getTime()) return { ok: false, stale: true, statement, problem: `the signature expired on ${s.expires}: the maintainer must sign again` };
  return { ok: true, statement };
}

/** The same for providers.json. Girru never uses that list without a valid signature. */
export function checkProviderSignature(dir = ROOT, now = new Date()) {
  const read = (f) => (fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'utf8') : null);
  const sigText = read('providers.sig.json');
  if (sigText === null) return { ok: false, stale: true, problem: 'providers.sig.json is missing' };
  let s;
  try { s = JSON.parse(sigText); } catch { return { ok: false, problem: 'providers.sig.json is not JSON' }; }
  if (!exact(s, PROVIDER_KEYS) || s.v !== 1) return { ok: false, problem: 'providers.sig.json has the wrong shape' };
  const entry = JSON.parse(read('signing/store-keys.json') ?? '{"keys":[]}').keys.find((k) => k.keyId === s.keyId);
  if (!entry) return { ok: false, problem: `unknown key ${s.keyId}` };
  if (entry.revoked) return { ok: false, problem: `key ${s.keyId} is revoked` };
  const { sig, ...statement } = s;
  if (!verifyComposite(decodePublicKey(entry.publicKey), canonical(statement), sig, PROVIDER_LABEL)) return { ok: false, problem: 'the signature of providers.json does not verify' };
  if (s.file !== sha256(read('providers.json') ?? '')) return { ok: false, stale: true, statement, problem: 'providers.json changed after signing: the maintainer must sign again' };
  if (Date.parse(s.expires) <= now.getTime()) return { ok: false, stale: true, statement, problem: `the signature of providers.json expired on ${s.expires}: the maintainer must sign again` };
  return { ok: true, statement };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const strict = process.argv.includes('--strict');
  for (const [name, r] of [['index.sig.json', checkSignature()], ['providers.sig.json', checkProviderSignature()]]) {
    if (r.ok) {
      const days = Math.floor((Date.parse(r.statement.expires) - Date.now()) / 86_400_000);
      console.log(`${name} OK: key ${r.statement.keyId}, seq ${r.statement.seq}, valid ${days} more days`);
      if (days < 30) console.log(`::warning::${name} expires in ${days} days: sign again`);
    } else if (r.stale && !strict) {
      console.log(`::warning::${r.problem}. Girru keeps showing the last signed list until then.`);
    } else {
      console.error(`::error::${r.problem}`);
      process.exitCode = 1;
    }
  }
}
