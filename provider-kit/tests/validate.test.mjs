import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkFolder, checkLogo, checkManifest, checkSchema, warnings } from '../validate.mjs';

const SAMPLE_DIR = path.join(import.meta.dirname, '../example-router');
const sample = () => JSON.parse(fs.readFileSync(path.join(SAMPLE_DIR, 'manifest.json'), 'utf8'));
/** A copy of the sample as a real company would write it, changed by `edit`. */
function real(edit = () => {}) {
  const m = JSON.parse(JSON.stringify(sample()).replaceAll('router.example', 'acme-router.com').replace('"example-router"', '"acme-router"'));
  edit(m);
  return m;
}
const fails = (edit, text) => assert.match(checkManifest(real(edit)).join('\n'), text);

test('the sample folder is valid', () => assert.deepEqual(checkFolder(SAMPLE_DIR).problems, []));
test('a company manifest is valid', () => assert.deepEqual(checkManifest(real(), { folder: 'acme-router' }), []));

test('every required field is required', () => {
  for (const k of ['schemaVersion', 'kind', 'id', 'name', 'summary', 'maker', 'version', 'updated', 'website', 'docsUrl', 'supportUrl', 'api', 'models', 'capabilities', 'privacy', 'pricing', 'test']) {
    fails((m) => { delete m[k]; }, new RegExp(`${k} is missing`));
  }
});
test('nothing that could run, install or download is accepted', () => {
  for (const k of ['script', 'command', 'install', 'postinstall', 'entry', 'package', 'download', 'headers', 'env', 'key', 'apiKey']) {
    fails((m) => { m[k] = 'x'; }, new RegExp(`${k} is not a known field`));
    fails((m) => { m.api[k] = 'x'; }, new RegExp(`${k} is not a known field`));
  }
});
test('the API address must be a public https host', () => {
  for (const url of ['http://api.acme-router.com/v1', 'https://127.0.0.1/v1', 'https://10.0.0.5/v1', 'https://2130706433/v1', 'https://0x7f.1/v1', 'https://localhost/v1', 'https://router.internal/v1', 'https://nas.local/v1',
    'https://api.router.example/v1', 'https://u:p@api.acme-router.com/v1', 'https://api.acme-router.com:8443/v1', 'https://api.acme-router.com/v1?key=1', 'https://api.acme-router.com/v1/', 'https://api.acme-router.com/a/../v1', 'https://api.acme-router.com/v1/chat/completions']) {
    assert.notDeepEqual(checkManifest(real((m) => { m.api.baseUrl = url; })), [], url);
  }
});
test('ids and hosts of others cannot be taken', () => {
  fails((m) => { m.id = 'claude'; }, /already used by Girru/);
  fails((m) => { m.id = 'openrouter'; }, /must use openrouter\.ai/);
  fails((m) => { m.api.baseUrl = 'https://openrouter.ai/api/v1'; }, /belongs to openrouter/);
  fails((m) => { m.api.baseUrl = 'https://api.openai.com/v1'; }, /already used by Girru/);
  fails((m) => { m.id = 'claude-code'; }, /already used by Girru/);
  assert.match(checkManifest(real(), { folder: 'other' }).join(), /folder name/);
});
test('a dotted host cannot slip past the host rules', () => {
  for (const h of ['api.openai.com.', 'openrouter.ai.', 'api.acme-router.com.']) fails((m) => { m.api.baseUrl = `https://${h}/v1`; }, /end the host name with a dot/);
});
test('invisible and direction characters are refused in every text', () => {
  for (const c of ['\u0007', '\u001b[2J', '\n', '\u0085', '\u200b', '\u200f', '\u202e', '\u2066', '\ufeff', '\u2028']) {
    fails((m) => { m.name = `Acme${c}Router`; }, /name: has invisible characters/);
    fails((m) => { m.models = { source: 'manifest', list: [{ id: m.test.model, name: `Small${c}` }] }; }, /models\.list\.0\.name: has invisible/);
  }
  assert.deepEqual(checkManifest(real((m) => { m.name = 'Café 模型'; })), []);
});
test('fields that belong together are checked together', () => {
  fails((m) => { m.api.auth.type = 'header'; }, /auth\.header/);
  fails((m) => { m.api.auth.header = 'x-api-key'; }, /auth\.header/);
  fails((m) => { m.models.source = 'manifest'; }, /models\.list/);
  fails((m) => { m.models = { source: 'manifest', list: [{ id: 'a', name: 'A' }] }; }, /test\.model/);
  fails((m) => { delete m.privacy.subprocessorsUrl; }, /subprocessorsUrl/);
  fails((m) => { delete m.pricing.billedBy; }, /billedBy/);
  fails((m) => { m.updated = '2026-02-31'; }, /real date/);
});
test('a sign-in: public, complete, and only the company’s own', () => {
  const s = (o) => (m) => { Object.assign(m.api.auth.signIn, o); for (const k of Object.keys(o)) if (o[k] === undefined) delete m.api.auth.signIn[k]; };
  const at = 'https://login.acme-router.com/';
  assert.deepEqual(checkManifest(real((m) => { delete m.api.auth.signIn; })), [], 'only a key');
  assert.deepEqual(checkManifest(real((m) => { delete m.api.auth.keyPageUrl; })), [], 'only signing in');
  assert.deepEqual(checkManifest(real(s({ flow: 'code', authorizeUrl: undefined, deviceUrl: `${at}device`, pageUrl: `${at}activate` }))), []);
  fails((m) => { delete m.api.auth.keyPageUrl; delete m.api.auth.signIn; }, /needs keyPageUrl, signIn or both/);
  fails((m) => { delete m.api.auth.keyPageUrl; Object.assign(m.api.auth, { type: 'header', header: 'x-api-key' }); }, /needs keyPageUrl/);
  fails(s({ clientSecret: 'x' }), /clientSecret is not a known field/);
  fails(s({ authorizeUrl: undefined }), /authorizeUrl: is needed/); fails(s({ flow: 'code' }), /pageUrl: is needed/); fails(s({ pageUrl: `${at}x` }), /pageUrl: is needed with flow "code" and only there/);
  for (const u of ['https://accounts.google.com/token', 'https://api.openai.com/token', 'https://www.microsoft.com/devicelogin', 'https://openrouter.ai/token', 'https://auth.mistral.ai/token']) fails(s({ tokenUrl: u }), /not your own sign-in/);
  for (const u of ['https://elsewhere.com/t', 'https://notacme-router.com/t']) fails(s({ tokenUrl: u }), /not on your own domain/);
  fails((m) => { m.api.baseUrl = 'https://api.elsewhere.com/v1'; }, /same domain as the sign-in/);
  fails((m) => { m.website = 'https://mistral.ai'; s({ tokenUrl: 'https://auth.mistral.ai/token' })(m); }, /not your own sign-in/);
  for (const w of ['https://www.co.uk', 'https://co.uk', 'https://www.com.au', 'https://github.io', 'https://acme.github.io', 'https://acme.vercel.app']) fails((m) => { m.website = w; }, /domain of your own/);
  fails((m) => { m.website = 'https://www.com'; }, /not on your own domain www\.com/);
  const known = (tokenUrl) => checkManifest(real((m) => { m.id = 'openrouter'; m.api.baseUrl = 'https://openrouter.ai/api/v1'; Object.assign(m.api.auth.signIn, { authorizeUrl: 'https://openrouter.ai/auth', tokenUrl }); delete m.api.auth.signIn.revokeUrl; })).join();
  assert.match(known(`${at}token`), /not on your own domain openrouter\.ai/); assert.equal(known('https://openrouter.ai/token'), '');
  for (const u of [`${at}x&y`, `${at}x?y=1`, 'http://login.acme-router.com/x', at]) fails(s({ authorizeUrl: u }), /wrong format/);
  fails(s({ tokenUrl: `${at}a/../b` }), /plain form/); fails(s({ tokenUrl: 'https://127.0.0.1/t' }), /public host/);
});
test('things a user must know become notes for the reviewer', () => {
  assert.equal(warnings(real()).length, 0);
  assert.equal(warnings(real((m) => { m.privacy.trainsOnUserData = 'yes'; m.privacy.retentionDays = null; m.api.auth.keyPageUrl = 'https://elsewhere.com/keys'; })).length, 3);
});
test('an unknown schema rule stops the check instead of being skipped', () => assert.throws(() => checkSchema({}, { oneOf: [] }), /Unsupported/));

test('folder: extra files, links, keys and bad logos are refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'girru-provider-kit-'));
  try {
    const make = (name, files) => {
      const dir = path.join(root, name, 'acme-router');
      fs.mkdirSync(dir, { recursive: true });
      for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), v);
      return dir;
    };
    const plain = real();
    const pic = (n) => fs.readFileSync(path.join(SAMPLE_DIR, n));
    const logos = { 'logo.png': pic('logo.png'), 'logo-small.png': pic('logo-small.png') };
    assert.deepEqual(checkFolder(make('ok', { 'manifest.json': JSON.stringify(plain), ...logos })).problems, []);
    assert.match(checkFolder(make('extra', { 'manifest.json': JSON.stringify(plain), 'index.js': '1' })).problems.join(), /only manifest\.json and the logo files/);
    const linked = make('link', {});
    fs.symlinkSync('/etc/hosts', path.join(linked, 'manifest.json'));
    assert.match(checkFolder(linked).problems.join(), /only plain files/);
    const fake = ['sk', 'a1B2'.repeat(8)].join('-'); // built here, so no key-like text is in this file
    const leaked = checkFolder(make('key', { 'manifest.json': JSON.stringify({ ...plain, summary: `Use this key to try it: ${fake}` }) })).problems.join();
    assert.match(leaked, /looks like a key/);
    assert.ok(!leaked.includes(fake), 'the key is not repeated');
    const text = JSON.stringify(plain);
    assert.deepEqual(checkFolder(make('nologo', { 'manifest.json': text })).problems, ['logo.png: is missing', 'logo-small.png: is missing']);
    assert.match(checkFolder(make('swapped', { 'manifest.json': text, 'logo.png': logos['logo-small.png'], 'logo-small.png': logos['logo-small.png'] })).problems.join(), /logo\.png: must be exactly 512x512 px \(this is 96x96\)/);
    assert.match(checkFolder(make('halfdark', { 'manifest.json': text, ...logos, 'logo-dark.png': logos['logo.png'] })).problems.join(), /add both or none/);
    assert.deepEqual(checkFolder(make('dark', { 'manifest.json': text, ...logos, 'logo-dark.png': logos['logo.png'], 'logo-small-dark.png': logos['logo-small.png'] })).problems, []);
    assert.deepEqual(checkLogo(Buffer.concat([logos['logo-small.png'], Buffer.from('acTL')]), 'logo-small.png'), ['logo-small.png: must not be animated']);
    assert.deepEqual(checkLogo(Buffer.alloc(21 * 1024), 'logo-small.png'), ['logo-small.png: is larger than 20 KB']);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
  assert.deepEqual(checkLogo(Buffer.from('<svg onload="x"/>'.padEnd(60))), ['logo.png: is not a PNG file']);
});
