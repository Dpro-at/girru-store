#!/usr/bin/env node
// Builds index.json from the item folders (apps/, mcp/, skills/, specialties/), setups.json
// from setups/ (one manifest.json per item), avatars.json from avatars/ (scripts/avatars.mjs)
// and providers.json from providers/ (scripts/providers.mjs). The rules match what Girru accepts (its parseStoreIndex),
// so an item that passes here shows in the Store. `--check` fails if one of the files is out of date.
// Node 20+, no packages.
import fs from 'node:fs';
import {readCatalogMedia} from './catalog-media.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { buildAvatars } from './avatars.mjs';
import { buildProviders } from './providers.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const KINDS = { apps: 'app', mcp: 'mcp', skills: 'skill', specialties: 'specialty', setups: 'setup' };
const CATEGORIES = ['marketing', 'sales', 'developer', 'worlds', 'trading', 'productivity', 'more'];
// What it costs and who takes the money. Billing through Girru ("billedBy": "girru") opens later.
const PRICING = ['free', 'free_plan', 'usage', 'paid']; // free plan, pay as you go, or paid: billed by the item's maker
const BILLED_BY = ['provider'];
const FIELDS = ['id', 'kind', 'name', 'summary', 'description', 'icon', 'maker', 'version', 'updated', 'category', 'permissions', 'worksWith', 'languages', 'pricing', 'runtime', 'hidden', 'iconImage', 'images', 'setup'];
const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/; // no "--": app table prefixes never overlap
const ICON = /^[a-z][a-z-]{0,39}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
// A package: the files Girru downloads for an app (apps/<id>/package/). Plain text and images only.
const PACKAGE_EXT = /\.(js|mjs|json|sql|md|css|svg|png|txt)$/; // lower case only, so the SQL check sees every .sql file
const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
const MAX_FILES = 300, MAX_BYTES = 5 * 1024 * 1024;
const sha = (b) => createHash('sha256').update(b).digest('hex');
function readPackage(where, dir) {
  if (!fs.existsSync(dir)) return null;
  const files = [];
  let total = 0;
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(path.join(dir, r));
      if (st.isSymbolicLink()) fail(where, `package/${r} is a link`);
      if (!SEGMENT.test(name)) fail(where, `package/${r}: names are letters, digits, . _ - only`);
      if (st.isDirectory()) { walk(r); continue; }
      if (!PACKAGE_EXT.test(name) && !['runtime-packages.npm','app-host.npm'].includes(r)) fail(where, `package/${r}: only .js .mjs .json .sql .md .css .svg .png .txt files`);
      const bytes = fs.readFileSync(path.join(dir, r));
      total += bytes.length;
      files.push({ path: r, sha256: sha(bytes), size: bytes.length });
    }
  };
  walk('');
  if (!files.some((f) => f.path === 'agentplayer.plugin.json')) fail(where, 'package/agentplayer.plugin.json is missing');
  // Deny by default, the same rule Girru applies when it installs: a migration only makes
  // the app's own tables and indexes (app_<id>__...), never touches anything else.
  const prefix = `app_${path.basename(path.dirname(dir)).replace(/-/g, '_')}__`;
  for (const f of files.filter((x) => x.path.endsWith('.sql'))) {
    for (const st of statements(fs.readFileSync(path.join(dir, f.path), 'utf8'), where)) {
      const t = CREATE_TABLE.exec(st), x = t ? null : CREATE_INDEX.exec(st);
      if (!t && !x) fail(where, `package/${f.path}: only CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS are allowed (${st.slice(0, 40)}…)`);
      const names = t ? [nameOf(t, 1)] : [nameOf(x, 1), nameOf(x, 5)];
      for (const n of names) if (!n.startsWith(prefix)) fail(where, `package/${f.path} uses ${n}: names must start with ${prefix}`);
    }
  }
  if (files.length > MAX_FILES || total > MAX_BYTES) fail(where, `a package holds at most ${MAX_FILES} files and 5 MB`);
  return { files, sha256: sha(JSON.stringify(files)) };
}
function statements(sql, where) {
  const out = []; let cur = '', quote = null;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (quote) { cur += c; if (c === quote) quote = null; continue; }
    if (c === '-' && sql[i + 1] === '-') { while (i < sql.length && sql[i] !== '\n') i++; cur += ' '; continue; }
    if (c === '/' && sql[i + 1] === '*') { const end = sql.indexOf('*/', i + 2); i = end < 0 ? sql.length : end + 1; cur += ' '; continue; }
    if (c === "'" || c === '"' || c === '`' || c === '[') { quote = c === '[' ? ']' : c; cur += c; continue; }
    if (c === ';') { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += c;
  }
  if (quote) fail(where, 'a migration has an unclosed quote');
  if (cur.trim()) out.push(cur.trim());
  return out;
}
const NAME = String.raw`(?:"([A-Za-z_][A-Za-z0-9_]*)"|\x60([A-Za-z_][A-Za-z0-9_]*)\x60|\[([A-Za-z_][A-Za-z0-9_]*)\]|([A-Za-z_][A-Za-z0-9_]*))`;
const CREATE_TABLE = new RegExp(String.raw`^CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+${NAME}\s*\(`, 'i');
const CREATE_INDEX = new RegExp(String.raw`^CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+${NAME}\s+ON\s+${NAME}\s*\(`, 'i');
const nameOf = (m, at) => (m[at] ?? m[at + 1] ?? m[at + 2] ?? m[at + 3]).toLowerCase();
const CONTROL = /[\u0000-\u001f\u007f‪-‮⁦-⁩]/;

// A runtime: an app whose program is too large for a package (the Code editor). One archive per
// platform, each a release asset of this repository with its size and SHA-256. The same rules as
// Girru's parseRuntime: Girru drops a runtime that breaks one.
const PLATFORMS = ['darwin-arm64', 'darwin-x64', 'win32-x64', 'linux-x64'];
const SEMVER = /^\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,40})?$/;
// Release assets of this repository or of nabu-code (the Code editor, public), as Girru accepts.
const RELEASE_URL = /^https:\/\/github\.com\/(?:Dpro-at\/girru-store|9mtm\/nabu-code)\/releases\/download\/[A-Za-z0-9_.+-]+\/[A-Za-z0-9_.+-]+\.tar\.gz$/;
const GENVR_RELEASE_URL = /^https:\/\/github\.com\/Dpro-at\/genvr-world-sdk\/releases\/download\/v([0-9]+\.[0-9]+\.[0-9]+(?:-[A-Za-z0-9.-]+)?)\/3d-world-sdk-\1\.tgz$/;
function readRuntime(where, r, version) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) fail(where, 'runtime must be an object');
  for (const k of Object.keys(r)) if (!['version', 'protocolVersion', 'archives'].includes(k)) fail(where, `runtime has an unknown field "${k}"`);
  if (typeof r.version !== 'string' || !SEMVER.test(r.version) || r.version !== version) fail(where, 'runtime.version must be like 1.0.0 and equal the manifest version');
  if (r.protocolVersion !== 1) fail(where, 'runtime.protocolVersion must be 1');
  if (!r.archives || typeof r.archives !== 'object' || Array.isArray(r.archives) || !Object.keys(r.archives).length) fail(where, 'runtime.archives must list at least one platform');
  const archives = {};
  for (const [p, a] of Object.entries(r.archives)) {
    if (!PLATFORMS.includes(p)) fail(where, `runtime.archives.${p}: platforms are ${PLATFORMS.join(', ')}`);
    if (!a || typeof a !== 'object' || Object.keys(a).sort().join(',') !== 'sha256,size,url') fail(where, `runtime.archives.${p} needs url, sha256 and size only`);
    if (typeof a.url !== 'string' || a.url.length > 500 || (!RELEASE_URL.test(a.url) && !GENVR_RELEASE_URL.test(a.url))) fail(where, `runtime.archives.${p}.url must be a reviewed Store/Code runtime archive or a matching GenVR SDK release`);
    if (typeof a.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(a.sha256)) fail(where, `runtime.archives.${p}.sha256 must be 64 lower-case hex`);
    if (!Number.isSafeInteger(a.size) || a.size < 1 || a.size > 4 * 1024 ** 3) fail(where, `runtime.archives.${p}.size must be 1 byte to 4 GB`);
    archives[p] = { url: a.url, sha256: a.sha256, size: a.size };
  }
  return { version: r.version, protocolVersion: 1, archives };
}

// A setup (SETUPS-01): a ready company. It only points at items of this store (specialties,
// skills, apps) and describes agents and regular tasks in plain words; it carries no code.
// The same rules as Girru's parseSetup: Girru refuses a setup that breaks one.
// Girru's repeating tasks run daily or weekly (card schedules); a setup asks for nothing else.
const REPEAT = ['daily', 'weekly'];
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const KEY = /^[a-z][a-z0-9-]{0,31}$/;
const listed = (folder, id) => ID.test(id) && fs.existsSync(path.join(ROOT, folder, id, 'manifest.json')) && JSON.parse(fs.readFileSync(path.join(ROOT, folder, id, 'manifest.json'), 'utf8')).hidden !== true;
const only = (o, keys, where, name) => { if (!o || typeof o !== 'object' || Array.isArray(o)) fail(where, `${name} must be an object`); for (const k of Object.keys(o)) if (!keys.includes(k)) fail(where, `${name} has an unknown field "${k}"`); };
function readSetup(where, dir, s) {
  only(s, ['team', 'apps', 'work', 'needs', 'about'], where, 'setup');
  if (!Array.isArray(s.team) || s.team.length < 1 || s.team.length > 8) fail(where, 'setup.team lists 1 to 8 agents');
  const ids = new Set();
  const team = s.team.map((a, i) => {
    const w = `setup.team[${i}]`;
    only(a, ['id', 'name', 'role', 'specialty', 'skills', 'job', 'portrait'], where, w);
    if (typeof a.id !== 'string' || !KEY.test(a.id) || ids.has(a.id)) fail(where, `${w}.id must be a unique short key (a-z, 0-9, -)`);
    ids.add(a.id);
    if (typeof a.specialty !== 'string' || !listed('specialties', a.specialty)) fail(where, `${w}.specialty must be a specialty of this store`);
    if (!Array.isArray(a.skills) || a.skills.length > 8 || a.skills.some((k) => typeof k !== 'string' || !listed('skills', k))) fail(where, `${w}.skills must be at most 8 skills of this store`);
    const portrait = a.portrait === undefined ? null : readCatalogMedia(ROOT, 'setups', dir, { images: [{ src: a.portrait, alt: `${a.name}, ${a.role}` }] }).images[0];
    return { id: a.id, name: str(a.name, 40, where, `${w}.name`), role: str(a.role, 60, where, `${w}.role`), specialty: a.specialty, skills: [...new Set(a.skills)], job: str(a.job, 160, where, `${w}.job`), ...(portrait ? { portrait } : {}) };
  });
  if (!Array.isArray(s.apps) || s.apps.length > 6 || s.apps.some((x) => typeof x !== 'string' || !listed('apps', x))) fail(where, 'setup.apps must be at most 6 apps of this store');
  if (!Array.isArray(s.work) || s.work.length > 10) fail(where, 'setup.work lists at most 10 tasks');
  const keys = new Set();
  const work = s.work.map((t, i) => {
    const w = `setup.work[${i}]`;
    only(t, ['id', 'title', 'by', 'when', 'ask'], where, w);
    if (typeof t.id !== 'string' || !KEY.test(t.id) || keys.has(t.id)) fail(where, `${w}.id must be a unique short key`);
    keys.add(t.id);
    if (!ids.has(t.by)) fail(where, `${w}.by must be one of the team`);
    only(t.when, ['repeat', 'day', 'time'], where, `${w}.when`);
    const { repeat, day, time } = t.when;
    if (!REPEAT.includes(repeat) || typeof time !== 'string' || !TIME.test(time)) fail(where, `${w}.when needs repeat (${REPEAT.join(', ')}) and time HH:MM`);
    if (repeat === 'weekly' ? !DAYS.includes(day) : day !== undefined) fail(where, `${w}.when.day: a weekday for weekly, none for daily`);
    return { id: t.id, title: str(t.title, 80, where, `${w}.title`), by: t.by, when: { repeat, ...(day !== undefined ? { day } : {}), time }, ask: str(t.ask, 1000, where, `${w}.ask`) };
  });
  return { team, apps: [...new Set(s.apps)], work, needs: strs(s.needs ?? [], 6, 200, where, 'setup.needs'), about: str(s.about, 1000, where, 'setup.about') };
}

function fail(where, why) { throw new Error(`${where}: ${why}`); }
const str = (v, max, where, name, need = true) => {
  if (typeof v !== 'string' || (need && !v.trim()) || v.length > max || CONTROL.test(v)) fail(where, `${name} must be text of at most ${max} characters`);
  return v;
};
const strs = (v, max, each, where, name) => {
  if (!Array.isArray(v) || v.length > max) fail(where, `${name} must be a list of at most ${max}`);
  return v.map((x) => str(x, each, where, name));
};

function readItem(folder, dir) {
  const where = `${folder}/${dir}/manifest.json`;
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(ROOT, folder, dir, 'manifest.json'), 'utf8')); } catch { fail(where, 'missing or not JSON'); }
  for (const k of Object.keys(m)) if (!FIELDS.includes(k)) fail(where, `unknown field "${k}"`);
  if(m.hidden!==undefined&&typeof m.hidden!=='boolean')fail(where,'hidden must be a boolean');
  if (m.id !== dir || !ID.test(m.id)) fail(where, 'id must equal the folder name (a-z, 0-9, -)');
  if (m.kind !== KINDS[folder]) fail(where, `kind must be "${KINDS[folder]}" in ${folder}/`);
  if (!CATEGORIES.includes(m.category)) fail(where, `category must be one of ${CATEGORIES.join(', ')}`);
  if (m.icon !== null && (typeof m.icon !== 'string' || !ICON.test(m.icon))) fail(where, 'icon must be a Girru icon name or null');
  if (m.version !== null && (typeof m.version !== 'string' || m.version.length > 80)) fail(where, 'version must be text or null');
  if (m.updated !== null && (typeof m.updated !== 'string' || !DATE.test(m.updated))) fail(where, 'updated must be YYYY-MM-DD or null');
  const pr = m.pricing;
  if (!pr || typeof pr !== 'object' || Array.isArray(pr) || !PRICING.includes(pr.model) || Object.keys(pr).some((k) => k !== 'model' && k !== 'billedBy')) fail(where, `pricing must be { "model": ${PRICING.map((x) => `"${x}"`).join(' | ')} } with "billedBy" when it costs money`);
  if (pr.model === 'free' ? pr.billedBy !== undefined : !BILLED_BY.includes(pr.billedBy)) fail(where, pr.billedBy === 'girru' ? 'billing through Girru is not open yet' : pr.model === 'free' ? 'a free item has no billedBy' : 'an item that costs money needs "billedBy": "provider" (its maker bills the owner\'s own account)');
  const pkg = folder === 'apps' ? readPackage(where, path.join(ROOT, folder, dir, 'package')) : null;
  if (pkg && (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version))) fail(where, 'an app with a package needs a version like 1.0.0');
  if (pkg) {
    const plugin = JSON.parse(fs.readFileSync(path.join(ROOT, folder, dir, 'package', 'agentplayer.plugin.json'), 'utf8'));
    if (plugin.id !== m.id || plugin.version !== m.version) fail(where, 'package/agentplayer.plugin.json must have the same id and version');
  }
  if (m.runtime !== undefined && folder !== 'apps') fail(where, 'only apps have a runtime');
  // Browser no longer ships a native runtime (it is drawn inside Girru), so no app pairs a package with one.
  if (m.runtime !== undefined && pkg) fail(where, 'an app has either a package or a native runtime, not both');
  const runtime = m.runtime !== undefined ? readRuntime(where, m.runtime, m.version) : null;
  if (m.setup !== undefined && folder !== 'setups') fail(where, 'only setups have a setup block');
  if (folder === 'setups' && (typeof m.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.version))) fail(where, 'a setup needs a version like 1.0.0');
  const setup = folder === 'setups' ? readSetup(where, dir, m.setup) : null;
  const item = {
    id: m.id, kind: m.kind, source: 'girru',
    name: str(m.name, 150, where, 'name'), summary: str(m.summary, 200, where, 'summary'), description: str(m.description, 3000, where, 'description'),
    icon: m.icon, maker: str(m.maker, 150, where, 'maker'), verified: true, version: m.version, updated: m.updated, category: m.category,
    permissions: strs(m.permissions, 60, 200, where, 'permissions'), worksWith: strs(m.worksWith, 20, 120, where, 'worksWith'), languages: strs(m.languages, 20, 60, where, 'languages'),
    pricing: { model: m.pricing.model, ...(m.pricing.billedBy ? { billedBy: m.pricing.billedBy } : {}) },
    ...(pkg ? { package: pkg } : {}),
    ...(runtime ? { runtime } : {}),
    ...readCatalogMedia(ROOT,folder,dir,m),
    ...(setup ? { setup } : {}),
  };
  return m.hidden===true?null:item;
}

// Every item folder, checked. Setups are checked here too (they point at the other items).
function readAll() {
  const items = [];
  for (const folder of Object.keys(KINDS)) {
    const base = path.join(ROOT, folder);
    if (!fs.existsSync(base)) continue; // a store copy without this kind yet
    for (const dir of fs.readdirSync(base).sort()) {
      if (dir.startsWith('.')) continue; // .gitkeep
      if (!fs.statSync(path.join(base, dir)).isDirectory()) fail(`${folder}/${dir}`, 'only item folders belong here');
      const item=readItem(folder,dir);if(item)items.push(item);
    }
  }
  const ids = new Set();
  for (const i of items) { if (ids.has(i.id)) fail(i.id, 'the same id is used twice'); ids.add(i.id); }
  return items;
}

/**
 * index.json: every item except setups. Girru versions before Setups refuse an index with a kind they
 * do not know, so setups live in their own file (setups.json) that only newer Girru versions read.
 */
export function buildIndex() {
  const items = readAll().filter((i) => i.kind !== 'setup');
  const ids = new Set(items.map((i) => i.id));
  const byNew = [...items].sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? '') || a.id.localeCompare(b.id));
  return {
    schema: 1,
    featured: ids.has('genvr') ? 'genvr' : null,
    collections: [
      // A collection lists at most 60 items (Girru refuses more): Girru's own apps here; its skills and specialties have their own places.
      { id: 'made-by-girru', title: 'Made by Girru', items: items.filter((i) => i.maker === 'Girru' && i.kind === 'app').slice(0, 60).map((i) => i.id) },
      { id: 'new', title: 'New in the store', items: byNew.slice(0, 12).map((i) => i.id) },
    ],
    items,
  };
}

/** setups.json: the setups, in the same item shape as index.json. */
export function buildSetups() {
  return { schema: 1, items: readAll().filter((i) => i.kind === 'setup') };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const built = buildIndex();
    // Girru's own limits: past them the Store refuses the whole index.
    if (built.items.length > 2000 || built.collections.length > 20 || built.collections.some((c) => c.items.length > 60)) throw new Error('index.json is over Girru\'s limits (2000 items, 20 collections, 60 items each)');
    const files = { 'index.json': JSON.stringify(built, null, 2) + '\n', 'setups.json': JSON.stringify(buildSetups(), null, 2) + '\n', 'avatars.json': JSON.stringify(buildAvatars(ROOT), null, 2) + '\n', 'providers.json': JSON.stringify(buildProviders(ROOT), null, 2) + '\n' };
    for (const [name, text] of Object.entries(files)) {
      const file = path.join(ROOT, name);
      if (process.argv.includes('--check')) {
        const now = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
        if (now !== text) { console.error(`${name} is out of date: run node scripts/build-index.mjs and commit it`); process.exit(1); }
        console.log(`${name} is up to date`);
      } else { fs.writeFileSync(file, text); const made = JSON.parse(text); console.log(`${name}: ${(made.items ?? made.providers).length} items`); }
    }
  } catch (error) { console.error(error.message); process.exit(1); }
}
