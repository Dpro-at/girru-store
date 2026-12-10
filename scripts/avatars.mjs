// Avatars (AVATAR-STORE-01): character kits for Girru's agents, one folder per owner, then one per avatar:
//   avatars/<owner>/<id>/            <owner> is the owner's GitHub account in lower case ("girru" = the project's own)
//   avatars/<id>/avatar.json         the manifest
//   avatars/<id>/cover.webp|png      the card picture
//   avatars/<id>/layers/             the layer kit (transparent PNG/WebP, one canvas)
//   avatars/<id>/layers/expressions/ the expressions and their talking versions
//   avatars/<id>/LICENSE.md          who made it, made with AI or not
//   avatars/<id>/README.md           a short description for reviewers
// A 3D avatar (type "3d") has no layers: it names a body that the GenVR engine draws ("body": { "engine": "genvr", "id": … }).
// They are listed in avatars.json (never index.json: Girru versions before avatars refuse an unknown kind).
// Every file is listed with its size and SHA-256; Girru checks both before it writes anything.
// The same rules as Girru's avatar library: a kit that passes here can be used there. Node 20+, no packages.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const ID = /^(?=[a-z0-9-]{1,64}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CONTROL = /[\u0000-\u001f\u007f‪-‮⁦-⁩]/;
export const AVATAR_TYPES = ['2d-layers', '3d'];
/** GenVR bodies a 3D avatar may name: our own bodies only (no third-party characters). */
export const GENVR_BODIES = ['robot', 'classic', 'simple', 'starter', 'human', 'anime-boy', 'warrior'];
const GENDERS = ['girl', 'boy', 'none'];
export const FIGURES = ['person', 'animal', 'robot', 'creature', 'other'];
export const PORTRAYS = ['fictional', 'real'];
const FRAMINGS = ['full-body', 'half-body', 'head'];
const STYLES = ['painted-3d', 'anime', 'flat-2d', 'realistic', 'pixel'];
const LICENSES = ['own-art', 'CC0-1.0', 'CC-BY-4.0'];
export const EXPRESSIONS = ['smile', 'happy', 'laugh', 'thinking', 'surprised', 'shy', 'sad', 'worried', 'angry', 'wink'];
const VIEWS = ['head', 'half', 'full'];
const FIELDS = ['schema', 'id', 'kind', 'type', 'name', 'summary', 'version', 'updated', 'maker', 'license', 'madeWithAI', 'gender', 'framing', 'style', 'canvas', 'crops', 'layers', 'expressions', 'body', 'owner', 'figure', 'portrays', 'consent', 'hidden'];
// Girru's limits (agent-avatar.ts): 128 layers, 2.5 MB a layer, 24 MB a set; the cover at most 1 MB.
export const MAX_LAYERS = 128, MAX_LAYER_BYTES = Math.floor(2.5 * 1024 * 1024), MAX_SET_BYTES = 24 * 1024 * 1024, MAX_COVER_BYTES = 1024 * 1024;
const LAYER_FILE = /^layers\/(?:expressions\/)?[a-z0-9][a-z0-9_]{0,63}\.(?:png|webp)$/;
const OTHER_FILES = ['avatar.json', 'cover.webp', 'cover.png', 'LICENSE.md', 'README.md'];

const sha = (b) => createHash('sha256').update(b).digest('hex');
function fail(where, why) { throw new Error(`${where}: ${why}`); }
const image = (b) => b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
  : b.length >= 12 && b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null;
const text = (v, max, where, name) => { if (typeof v !== 'string' || !v.trim() || v.length > max || CONTROL.test(v)) fail(where, `${name} must be text of at most ${max} characters`); return v; };
/** A label: English text, or { en, ar, … } with English required. */
const label = (v, max, where, name) => {
  if (typeof v === 'string') return { en: text(v, max, where, name) };
  if (!v || typeof v !== 'object' || Array.isArray(v)) fail(where, `${name} must be text or { "en": … }`);
  const out = {};
  for (const [k, x] of Object.entries(v)) { if (!/^[a-z]{2}(?:-[A-Z]{2})?$/.test(k)) fail(where, `${name}.${k} is not a language code`); out[k] = text(x, max, where, `${name}.${k}`); }
  if (!out.en) fail(where, `${name} needs English ("en")`);
  return out;
};

function readFiles(where, dir, layered = true) {
  const files = [];
  const walk = (rel) => {
    for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
      const r = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(path.join(dir, r));
      if (st.isSymbolicLink()) fail(where, `${r} is a link`);
      if (st.isDirectory()) { if (!layered) fail(where, `${r}/: a 3D avatar has no folders`); if (r !== 'layers' && r !== 'layers/expressions') fail(where, `${r}/: only layers/ and layers/expressions/ are folders`); walk(r); continue; }
      if (!OTHER_FILES.includes(r) && !LAYER_FILE.test(r)) fail(where, `${r}: an avatar holds avatar.json, cover.webp|png, LICENSE.md, README.md and layers/*.png|webp (lower-case names)`);
      const bytes = fs.readFileSync(path.join(dir, r));
      if (r.startsWith('layers/')) {
        if (bytes.length > MAX_LAYER_BYTES) fail(where, `${r} is over 2.5 MB`);
        if (image(bytes) !== path.extname(r).slice(1)) fail(where, `${r} is not the image its name says`);
      }
      if (r.startsWith('cover.')) { if (bytes.length > MAX_COVER_BYTES) fail(where, `${r} is over 1 MB`); if (image(bytes) !== path.extname(r).slice(1)) fail(where, `${r} is not the image its name says`); }
      files.push({ path: r, sha256: sha(bytes), size: bytes.length });
    }
  };
  walk('');
  return files;
}

/** One avatar folder, checked; its Store item with the file list, or null when hidden. */
export function readAvatar(root, owner, id) {
  const dir = path.join(root, 'avatars', owner, id), where = `avatars/${owner}/${id}`;
  if (!ID.test(owner)) fail(`avatars/${owner}`, 'the owner folder is the GitHub account in lower case (a-z, 0-9 and -)');
  if (!ID.test(id)) fail(where, 'the folder name is a-z, 0-9 and -');
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(dir, 'avatar.json'), 'utf8')); } catch { fail(where, 'avatar.json is missing or not JSON'); }
  for (const k of Object.keys(m)) if (!FIELDS.includes(k)) fail(where, `avatar.json has an unknown field "${k}"`);
  if (m.schema !== 1) fail(where, 'schema must be 1');
  if (m.id !== id) fail(where, 'id must equal the folder name');
  if (m.kind !== 'avatar') fail(where, 'kind must be "avatar"');
  if (!AVATAR_TYPES.includes(m.type)) fail(where, `type must be ${AVATAR_TYPES.join(', ')}`);
  const is3d = m.type === '3d';
  let body;
  if (is3d) {
    if (!m.body || typeof m.body !== 'object' || Array.isArray(m.body) || Object.keys(m.body).some((k) => k !== 'engine' && k !== 'id')) fail(where, 'body must be { "engine": "genvr", "id": … }');
    if (m.body.engine !== 'genvr') fail(where, 'body.engine must be "genvr"');
    if (!GENVR_BODIES.includes(m.body.id)) fail(where, `body.id must be ${GENVR_BODIES.join(', ')}`);
    if (m.canvas !== undefined || m.crops !== undefined) fail(where, 'a 3D avatar has no canvas or crops');
    body = { engine: 'genvr', id: m.body.id };
  } else if (m.body !== undefined) fail(where, 'only a 3D avatar names a body');
  if (m.hidden !== undefined && typeof m.hidden !== 'boolean') fail(where, 'hidden must be true or false');
  if (typeof m.version !== 'string' || !SEMVER.test(m.version)) fail(where, 'version must be like 1.0.0');
  if (typeof m.updated !== 'string' || !DATE.test(m.updated)) fail(where, 'updated must be YYYY-MM-DD');
  if (!LICENSES.includes(m.license)) fail(where, `license must be ${LICENSES.join(', ')}`);
  if (typeof m.madeWithAI !== 'boolean') fail(where, 'madeWithAI must be true or false');
  if (!m.owner || typeof m.owner !== 'object' || Array.isArray(m.owner) || Object.keys(m.owner).some((k) => !['id', 'name', 'githubId'].includes(k))) fail(where, 'owner must be { "id": …, "name": …, "githubId": … }');
  if (m.owner.id !== owner) fail(where, `owner.id must equal the owner folder "${owner}"`);
  const ownerName = text(m.owner.name, 80, where, 'owner.name');
  // Only the project's own folder may carry the project's name.
  if (owner !== 'girru' && /girru/i.test(ownerName)) fail(where, 'owner.name may not use the name Girru');
  // Logins can change hands; the numeric GitHub account id cannot. The project's folder is kept by its team.
  if (owner !== 'girru' && !(Number.isSafeInteger(m.owner.githubId) && m.owner.githubId > 0)) fail(where, 'owner.githubId must be your numeric GitHub account id');
  if (!FIGURES.includes(m.figure)) fail(where, `figure must be ${FIGURES.join(', ')}`);
  if (!PORTRAYS.includes(m.portrays)) fail(where, `portrays must be ${PORTRAYS.join(', ')}`);
  if (m.portrays === 'real' && m.consent !== true) fail(where, 'a real person or animal needs "consent": true and the consent written in LICENSE.md');
  if (m.portrays !== 'real' && m.consent !== undefined) fail(where, 'consent is only for a real person or animal');
  if (m.gender !== undefined && !GENDERS.includes(m.gender)) fail(where, `gender must be ${GENDERS.join(', ')}`);
  if (!FRAMINGS.includes(m.framing)) fail(where, `framing must be ${FRAMINGS.join(', ')}`);
  if (!STYLES.includes(m.style)) fail(where, `style must be ${STYLES.join(', ')}`);
  let canvas, crops;
  if (m.canvas !== undefined || m.crops !== undefined) {
    if (!Array.isArray(m.canvas) || m.canvas.length !== 2 || !m.canvas.every((n) => Number.isInteger(n) && n > 0 && n <= 8192)) fail(where, 'canvas must be [width, height] in pixels');
    const [W, H] = m.canvas;
    if (!m.crops || typeof m.crops !== 'object' || Array.isArray(m.crops)) fail(where, 'crops must be { head|half|full: [x, y, w, h] }');
    crops = {};
    for (const [view, b] of Object.entries(m.crops)) {
      if (!VIEWS.includes(view)) fail(where, `crops.${view}: views are ${VIEWS.join(', ')}`);
      if (!Array.isArray(b) || b.length !== 4 || !b.every((n) => Number.isInteger(n) && n >= 0) || b[2] <= 0 || b[3] <= 0 || b[0] + b[2] > W || b[1] + b[3] > H) fail(where, `crops.${view} must be [x, y, w, h] inside the canvas`);
      crops[view] = b;
    }
    canvas = [W, H];
  }
  if (!Array.isArray(m.expressions) || m.expressions.length > 40) fail(where, 'expressions must be a list (at most 40)');
  const seen = new Set();
  const expressions = m.expressions.map((e, i) => {
    if (!e || typeof e !== 'object' || !EXPRESSIONS.includes(e.id) || seen.has(e.id)) fail(where, `expressions[${i}].id must be one of ${EXPRESSIONS.join(', ')}, once`);
    seen.add(e.id);
    if (e.talk !== undefined && typeof e.talk !== 'boolean') fail(where, `expressions[${i}].talk must be true or false`);
    return { id: e.id, label: label(e.label ?? e.id, 40, where, `expressions[${i}].label`), talk: e.talk === true };
  });
  const files = readFiles(where, dir, !is3d);
  const has = (p) => files.some((f) => f.path === p);
  for (const need of ['LICENSE.md', 'README.md']) if (!has(need)) fail(where, `${need} is missing`);
  if (!has('cover.webp') && !has('cover.png')) fail(where, 'cover.webp or cover.png is missing');
  const layers = files.filter((f) => f.path.startsWith('layers/'));
  if (!is3d && !layers.length) fail(where, 'layers/ is empty');
  if (layers.length > MAX_LAYERS) fail(where, `at most ${MAX_LAYERS} layers`);
  if (layers.reduce((n, f) => n + f.size, 0) > MAX_SET_BYTES) fail(where, 'the layers are over 24 MB together');
  for (const e of is3d ? [] : expressions) {
    if (!has(`layers/expressions/${e.id}.png`) && !has(`layers/expressions/${e.id}.webp`)) fail(where, `expression "${e.id}" has no layers/expressions/${e.id}.png|webp`);
    if (e.talk && !has(`layers/expressions/${e.id}_talk.png`) && !has(`layers/expressions/${e.id}_talk.webp`)) fail(where, `expression "${e.id}" says talk but has no ${e.id}_talk picture`);
  }
  if (m.hidden === true) return null;
  return {
    schema: 1, id, kind: 'avatar', type: m.type, owner: { id: owner, name: ownerName, ...(m.owner.githubId ? { githubId: m.owner.githubId } : {}) }, path: `avatars/${owner}/${id}`,
    figure: m.figure, portrays: m.portrays, ...(m.portrays === 'real' ? { consent: true } : {}),
    name: label(m.name, 80, where, 'name'), summary: label(m.summary, 200, where, 'summary'),
    version: m.version, updated: m.updated, maker: text(m.maker, 80, where, 'maker'), license: m.license, madeWithAI: m.madeWithAI,
    ...(m.gender ? { gender: m.gender } : {}), framing: m.framing, style: m.style, ...(canvas ? { canvas, crops } : {}), ...(body ? { body } : {}), expressions,
    package: { files, sha256: sha(JSON.stringify(files)) },
  };
}

/** avatars.json: every avatar that is not hidden, newest first. */
/**
 * Who may change what. The project's own people (owner, member, collaborator) may change anything.
 * Anyone else may change only avatars/<their login>/… and the generated avatars.json, and only when the
 * folder belongs to their numeric account id (ownerIds: folder → the id its manifests carry, before and
 * after the change). Every path, old and new, of every changed file is passed in `files`.
 * Returns the paths that break the rule.
 */
export function ownerProblems(author, association, files, authorId, ownerIds = {}) {
  if (['OWNER', 'MEMBER', 'COLLABORATOR'].includes(String(association))) return [];
  const login = String(author ?? '').toLowerCase();
  return files.filter((f) => {
    if (f === 'avatars.json') return false;
    const [top, owner] = f.split('/');
    if (top !== 'avatars' || owner !== login || owner === 'girru') return true;
    const ids = ownerIds[owner] ?? [];
    return ids.length === 0 || ids.some((id) => id !== Number(authorId));
  });
}

export function buildAvatars(root) {
  const base = path.join(root, 'avatars');
  const items = [];
  if (fs.existsSync(base)) for (const owner of fs.readdirSync(base).sort()) {
    if (owner.startsWith('.')) continue;
    if (!fs.statSync(path.join(base, owner)).isDirectory()) fail(`avatars/${owner}`, 'only owner folders belong here (avatars/<owner>/<id>/)');
    for (const dir of fs.readdirSync(path.join(base, owner)).sort()) {
      if (dir.startsWith('.')) continue;
      if (!fs.statSync(path.join(base, owner, dir)).isDirectory()) fail(`avatars/${owner}/${dir}`, 'only avatar folders belong in an owner folder');
      const a = readAvatar(root, owner, dir);
      if (a) items.push(a);
    }
  }
  if (items.length > 5000) fail('avatars', 'at most 5000 avatars');
  items.sort((a, b) => b.updated.localeCompare(a.updated) || a.path.localeCompare(b.path));
  return { schema: 1, items };
}
