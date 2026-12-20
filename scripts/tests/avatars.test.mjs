import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildAvatars, ownerProblems } from '../avatars.mjs';

const source = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const manifest = (x = {}) => ({ schema: 1, id: 'test-kit', kind: 'avatar', type: '2d-layers', owner: { id: 'sara', name: 'Sara', githubId: 42 }, figure: 'animal', portrays: 'fictional', name: { en: 'Test' }, summary: { en: 'A test kit' }, version: '1.0.0', updated: '2026-12-07', maker: 'Girru', license: 'own-art', madeWithAI: true, gender: 'none', framing: 'head', style: 'flat-2d', canvas: [100, 100], crops: { head: [0, 0, 100, 100] }, expressions: [{ id: 'smile', label: { en: 'Smile' }, talk: true }], ...x });
async function kit(t, change = (m) => m, extra = async () => {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-avatars-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'avatars', 'sara', 'test-kit');
  await fs.mkdir(path.join(dir, 'layers', 'expressions'), { recursive: true });
  await fs.writeFile(path.join(dir, 'avatar.json'), JSON.stringify(change(manifest())));
  for (const f of ['cover.png', 'layers/face.png', 'layers/mouth_closed.png', 'layers/expressions/smile.png', 'layers/expressions/smile_talk.png']) await fs.writeFile(path.join(dir, f), PNG);
  await fs.writeFile(path.join(dir, 'LICENSE.md'), 'Own art.\n');
  await fs.writeFile(path.join(dir, 'README.md'), 'A test kit.\n');
  await extra(dir);
  return () => buildAvatars(root);
}

test('an avatar is listed with every file, its size and SHA-256', async (t) => {
  const { items } = (await kit(t))();
  assert.equal(items.length, 1);
  const a = items[0];
  assert.equal(a.kind, 'avatar');
  assert.deepEqual(a.crops, { head: [0, 0, 100, 100] });
  assert.deepEqual(a.package.files.map((f) => f.path), ['LICENSE.md', 'README.md', 'avatar.json', 'cover.png', 'layers/expressions/smile.png', 'layers/expressions/smile_talk.png', 'layers/face.png', 'layers/mouth_closed.png']);
  assert.equal(a.package.sha256, createHash('sha256').update(JSON.stringify(a.package.files)).digest('hex'));
  assert.ok(a.package.files.every((f) => /^[a-f0-9]{64}$/.test(f.sha256) && f.size > 0));
});

test('an avatar holds pictures and text only, in the known places', async (t) => {
  assert.throws(await kit(t, (m) => m, (d) => fs.writeFile(path.join(d, 'layers', 'run.js'), 'x')), /layers\/run\.js/);
  assert.throws(await kit(t, (m) => m, (d) => fs.mkdir(path.join(d, 'media'))), /only layers\//);
  assert.throws(await kit(t, (m) => m, (d) => fs.writeFile(path.join(d, 'layers', 'fake.webp'), PNG)), /not the image its name says/);
  assert.throws(await kit(t, (m) => m, (d) => fs.symlink('/etc/hosts', path.join(d, 'layers', 'x.png'))), /is a link/);
  assert.throws(await kit(t, (m) => m, (d) => fs.rm(path.join(d, 'LICENSE.md'))), /LICENSE\.md is missing/);
});

test('the manifest follows Girru\'s rules', async (t) => {
  assert.throws(await kit(t, (m) => ({ ...m, id: 'other' })), /equal the folder name/);
  assert.throws(await kit(t, (m) => ({ ...m, type: 'vr' })), /type must be/);
  assert.throws(await kit(t, (m) => ({ ...m, type: '3d' })), /body must be/);
  assert.throws(await kit(t, (m) => ({ ...m, body: { engine: 'genvr', id: 'robot' } })), /only a 3D avatar names a body/);
  assert.throws(await kit(t, (m) => ({ ...m, license: 'unknown' })), /license must be/);
  assert.throws(await kit(t, (m) => ({ ...m, script: 'x' })), /unknown field "script"/);
  assert.throws(await kit(t, (m) => ({ ...m, expressions: [{ id: 'dance' }] })), /expressions\[0\]\.id/);
  assert.throws(await kit(t, (m) => ({ ...m, expressions: [{ id: 'sad', talk: false }] })), /no layers\/expressions\/sad/);
  assert.throws(await kit(t, (m) => ({ ...m, crops: { head: [0, 0, 200, 100] } })), /inside the canvas/);
  assert.equal((await kit(t, (m) => ({ ...m, hidden: true })))().items.length, 0);
});

test('every avatar says who owns it, what it is and whether it is real', async (t) => {
  const { items: [a] } = (await kit(t))();
  assert.deepEqual(a.owner, { id: 'sara', name: 'Sara', githubId: 42 });
  assert.throws(await kit(t, (m) => ({ ...m, owner: { id: 'sara', name: 'Girru team', githubId: 42 } })), /may not use the name Girru/);
  assert.throws(await kit(t, (m) => ({ ...m, owner: { id: 'sara', name: 'Sara' } })), /githubId/);
  assert.equal(a.path, 'avatars/sara/test-kit');
  assert.equal(a.figure, 'animal');
  assert.throws(await kit(t, (m) => ({ ...m, owner: { id: 'other', name: 'X' } })), /owner\.id must equal/);
  assert.throws(await kit(t, (m) => ({ ...m, owner: undefined })), /owner must be/);
  assert.throws(await kit(t, (m) => ({ ...m, figure: 'car' })), /figure must be/);
  assert.throws(await kit(t, (m) => ({ ...m, portrays: 'real' })), /needs "consent": true/);
  assert.throws(await kit(t, (m) => ({ ...m, consent: true })), /only for a real person or animal/);
  assert.equal((await kit(t, (m) => ({ ...m, portrays: 'real', consent: true })))().items[0].consent, true);
  const noGender = { ...manifest() }; delete noGender.gender;
  assert.equal((await kit(t, () => noGender))().items[0].gender, undefined);
});

test('a pull request changes only its author\'s own avatars', () => {
  const ids = { sara: [42] };
  assert.deepEqual(ownerProblems('Sara', 'CONTRIBUTOR', ['avatars/sara/cat/avatar.json', 'avatars.json'], 42, ids), []);
  assert.deepEqual(ownerProblems('sara', 'NONE', ['avatars/girru/mohamed/avatar.json'], 42, ids), ['avatars/girru/mohamed/avatar.json']);
  assert.deepEqual(ownerProblems('sara', 'NONE', ['scripts/avatars.mjs', '.github/workflows/index.yml', 'README.md'], 42, ids).length, 3);
  assert.deepEqual(ownerProblems('sara', 'NONE', ['avatars/sara/cat/avatar.json'], 7, ids), ['avatars/sara/cat/avatar.json']);
  assert.deepEqual(ownerProblems('sara', 'NONE', ['avatars/sara/cat/avatar.json'], 42, { sara: [42, 7] }), ['avatars/sara/cat/avatar.json']);
  assert.deepEqual(ownerProblems('girru', 'NONE', ['avatars/girru/x/avatar.json'], 1, {}), ['avatars/girru/x/avatar.json']);
  assert.deepEqual(ownerProblems('mo', 'MEMBER', ['avatars/girru/mohamed/avatar.json', 'scripts/avatars.mjs']), []);
});

test('avatars.json is in step with the folders and index.json never lists an avatar', async () => {
  const index = JSON.parse(await fs.readFile(path.join(source, 'index.json'), 'utf8'));
  const avatars = JSON.parse(await fs.readFile(path.join(source, 'avatars.json'), 'utf8'));
  assert.ok(index.items.every((x) => x.kind !== 'avatar'));
  assert.deepEqual(avatars, buildAvatars(source));
});

async function body3d(t, change = (m) => m, extra = async () => {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'girru-avatars-3d-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const dir = path.join(root, 'avatars', 'sara', 'test-kit');
  await fs.mkdir(dir, { recursive: true });
  const m = { ...manifest(), type: '3d', body: { engine: 'genvr', id: 'robot' }, expressions: [{ id: 'smile' }] };
  delete m.canvas; delete m.crops;
  await fs.writeFile(path.join(dir, 'avatar.json'), JSON.stringify(change(m)));
  await fs.writeFile(path.join(dir, 'cover.png'), PNG);
  await fs.writeFile(path.join(dir, 'LICENSE.md'), 'Own art.\n');
  await fs.writeFile(path.join(dir, 'README.md'), 'A GenVR body.\n');
  await extra(dir);
  return () => buildAvatars(root);
}

test('a 3D avatar names one of our GenVR bodies and holds no layers', async (t) => {
  const { items } = (await body3d(t))();
  assert.equal(items.length, 1);
  assert.deepEqual(items[0].body, { engine: 'genvr', id: 'robot' });
  assert.deepEqual(items[0].package.files.map((f) => f.path), ['LICENSE.md', 'README.md', 'avatar.json', 'cover.png']);
  for (const id of ['rpm-male', 'human', 'anime-boy']) {
    assert.throws(await body3d(t, (m) => ({ ...m, body: { engine: 'genvr', id } })), /body\.id must be/);
  }
  assert.throws(await body3d(t, (m) => ({ ...m, body: { engine: 'other', id: 'robot' } })), /body\.engine/);
  assert.throws(await body3d(t, (m) => ({ ...m, body: { engine: 'genvr', id: 'robot', url: 'x' } })), /body must be/);
  assert.throws(await body3d(t, (m) => ({ ...m, canvas: [10, 10], crops: { head: [0, 0, 5, 5] } })), /no canvas or crops/);
  assert.throws(await body3d(t, (m) => m, (d) => fs.mkdir(path.join(d, 'layers'))), /3D avatar has no folders/);
  assert.equal((await body3d(t, (m) => ({ ...m, hidden: true })))().items.length, 0);
});
