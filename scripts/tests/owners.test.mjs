// Who may change what: maintainers anything; others one new item folder, their own avatars and the generated files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ownerCheck } from '../owners.mjs';

const base = new Set(['mcp/aimlapi', 'apps/genvr', 'skills/writing', 'providers/listed']);
const ctx = { maintainers: [45152485], existsInBase: (d) => base.has(d), ownerIds: { sara: [42] } };
const pr = (files, extra = {}) => ownerCheck({ author: 'sara', authorId: 42, association: 'CONTRIBUTOR', files, ...extra }, ctx);

test('a maintainer may change anything, even when GitHub calls them a contributor', () => {
  assert.equal(ownerCheck({ author: '9mtm', authorId: 45152485, association: 'CONTRIBUTOR', files: ['apps/genvr/manifest.json', 'index.sig.json', 'scripts/build-index.mjs'] }, ctx).ok, true);
});

test('anyone may add one new item folder with the generated index', () => {
  const r = pr(['mcp/revenuescout/manifest.json', 'mcp/revenuescout/icon.png', 'index.json']);
  assert.equal(r.ok, true); assert.match(r.why, /mcp\/revenuescout/);
});

test('setups are made by the Girru team only', () => {
  const files = ['setups/shop/manifest.json', 'setups.json', 'index.json'];
  const r = pr(files);
  assert.equal(r.ok, false); assert.match(r.why, /Setups are made by the Girru team/); assert.deepEqual(r.bad, [files[0]]);
  assert.equal(pr(files, { association: 'MEMBER' }).ok, true);
});

test('a company may add its own model provider, but not touch another one, the kit or a signature', () => {
  assert.equal(pr(['providers/acme-router/manifest.json', 'providers/acme-router/logo.png', 'providers.json']).ok, true);
  for (const f of ['providers/listed/manifest.json', 'provider-kit/validate.mjs', 'providers.sig.json', 'docs/model-providers.md']) assert.equal(pr(['providers/acme-router/manifest.json', f]).ok, false, f);
});

test('own avatars still work, and avatars.json may change with them', () => {
  assert.equal(pr(['avatars/sara/cat/avatar.json', 'avatars.json']).ok, true);
});

test('changing someone else’s item, scripts, workflows or the signature is refused', () => {
  for (const f of ['mcp/aimlapi/manifest.json', 'apps/genvr/manifest.json', 'scripts/build-index.mjs', 'scripts/maintainers.json', '.github/workflows/index.yml', 'index.sig.json', 'signing/store-keys.json', 'README.md', 'mcp/manifest.json']) {
    const r = pr(['mcp/revenuescout/manifest.json', f]);
    assert.equal(r.ok, false, f); assert.deepEqual(r.bad, [f]);
  }
});

test('one item per pull request', () => {
  const r = pr(['mcp/one/manifest.json', 'skills/two/manifest.json', 'index.json']);
  assert.equal(r.ok, false); assert.match(r.why, /one item per pull request/);
});

test('a team association from GitHub is still accepted', () => {
  assert.equal(pr(['README.md'], { association: 'MEMBER' }).ok, true);
});
