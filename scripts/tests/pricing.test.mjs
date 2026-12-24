// Pricing kinds: free, free plan, pay as you go or paid, billed by the item's maker; billing through Girru is not open yet.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

async function build(t, pricing) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'girru-pricing-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'scripts'));
  for (const f of await fs.readdir(path.join(source, 'scripts'))) if (f.endsWith('.mjs')) await fs.copyFile(path.join(source, 'scripts', f), path.join(root, 'scripts', f));
  await fs.mkdir(path.join(root, 'provider-kit'));
  for (const f of ['validate.mjs', 'provider-1.schema.json']) await fs.copyFile(path.join(source, 'provider-kit', f), path.join(root, 'provider-kit', f));
  const m = JSON.parse(await fs.readFile(path.join(source, 'mcp/aimlapi/manifest.json'), 'utf8'));
  if (pricing === undefined) delete m.pricing; else m.pricing = pricing;
  await fs.mkdir(path.join(root, 'mcp/aimlapi'), { recursive: true });
  await fs.writeFile(path.join(root, 'mcp/aimlapi/manifest.json'), JSON.stringify(m));
  try {
    execFileSync(process.execPath, [path.join(root, 'scripts/build-index.mjs')], { cwd: root, stdio: 'pipe' });
    const index = JSON.parse(await fs.readFile(path.join(root, 'index.json'), 'utf8'));
    return { ok: true, pricing: index.items.find((x) => x.id === 'aimlapi').pricing };
  } catch (e) { return { ok: false, error: String(e.stderr || e.message) }; }
}

test('free, free plan, pay as you go and paid by the maker are accepted and kept', async (t) => {
  assert.deepEqual((await build(t, { model: 'free' })).pricing, { model: 'free' });
  assert.deepEqual((await build(t, { model: 'usage', billedBy: 'provider' })).pricing, { model: 'usage', billedBy: 'provider' });
  assert.deepEqual((await build(t, { model: 'free_plan', billedBy: 'provider' })).pricing, { model: 'free_plan', billedBy: 'provider' });
  assert.deepEqual((await build(t, { model: 'paid', billedBy: 'provider' })).pricing, { model: 'paid', billedBy: 'provider' });
});

test('missing billedBy, billing through Girru, unknown kinds and extra fields are refused', async (t) => {
  for (const [pricing, says] of [
    [{ model: 'usage' }, /billedBy/],
    [{ model: 'paid', billedBy: 'girru' }, /not open yet/],
    [{ model: 'free', billedBy: 'provider' }, /no billedBy/],
    [{ model: 'tokens', billedBy: 'provider' }, /pricing must be/],
    [{ model: 'usage', billedBy: 'provider', amount: 5 }, /pricing must be/],
    [undefined, /pricing must be/],
  ]) {
    const r = await build(t, pricing);
    assert.equal(r.ok, false, JSON.stringify(pricing));
    assert.match(r.error, says, JSON.stringify(pricing));
  }
});
