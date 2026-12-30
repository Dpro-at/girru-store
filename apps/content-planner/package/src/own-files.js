/**
 * The planner's own copies: films sent from the Film Studio or dropped in a browser window.
 * Everything else is only linked. Tidying up touches nothing outside this folder.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { describeFile, ownFolder, PlannerError, CHUNK, MAX_FILE } from './media.js';
/** Girru's data folder: the variable, else two levels above the installed app. */
const dataFolder = () => (process.env.AGENT_PLAYER_DATA_DIR ?? '').trim() || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const plannerHome = () => ownFolder(path.join(dataFolder(), 'content-planner'));
const fail = (code, message, status) => { throw new PlannerError(code, message, status); };
const MAX_BACKUP = 60 * 1024 * 1024, open = new Map();
export const userFolder = (home, userId) => path.join(home, createHash('sha256').update(userId).digest('hex').slice(0, 16));
export const isOwn = (home, userId, file) => typeof file === 'string' && path.dirname(file) === userFolder(home, userId);
const forget = id => { const u = open.get(id); if (u) { open.delete(id); fs.rmSync(u.file, { force: true }); } };
const mine = (userId, id, kind) => { const u = open.get(String(id)); return u && u.userId === userId && (!kind || u.kind === kind) ? u : fail('not_found', 'Start again: this file is not here any more.', 404); };

/** A file arrives in pieces, in order. Only one that ends as a real film or picture is kept. */
export function startUpload(home, userId, { kind, name, size }) {
  if (!['film', 'backup'].includes(kind) || typeof name !== 'string' || !name || name.length > 300 || !Number.isInteger(size) || size < 16) fail('invalid_input', 'This file cannot be used.');
  if (size > (kind === 'film' ? MAX_FILE : MAX_BACKUP)) fail('too_large', 'This file is too large.');
  for (const [id, u] of open) if (Date.now() - u.at > 36e5) forget(id);
  if ([...open.values()].filter(u => u.userId === userId).length >= 4) fail('busy', 'Other files are still arriving. Wait a moment.', 409);
  const dir = userFolder(home, userId); fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { const s = fs.statfsSync(dir); if (s.bavail * s.bsize < size + 200e6) fail('no_space', 'There is not enough free space for a copy of this file.', 409); } catch (e) { if (e instanceof PlannerError) throw e; }
  const id = randomUUID(), file = path.join(dir, `${id}.part`); fs.writeFileSync(file, '', { flag: 'wx', mode: 0o600 });
  open.set(id, { userId, kind, name, size, file, next: 0, got: 0, at: Date.now() });
  return { id, chunk: CHUNK };
}
export function addPart(userId, { id, index, data }) {
  const u = mine(userId, id);
  if (index !== u.next || typeof data !== 'string' || data.length > CHUNK * 1.4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) fail('invalid_input', 'A piece of the file is missing. Start again.');
  const bytes = Buffer.from(data, 'base64'); if (!bytes.length || u.got + bytes.length > u.size) { forget(id); fail('invalid_input', 'The file is larger than it said.'); }
  fs.appendFileSync(u.file, bytes); u.next++; u.got += bytes.length; u.at = Date.now();
  return { got: u.got };
}
const cleanName = n => (path.basename(n.replace(/\\/g, '/')).normalize('NFC').replace(/[^\p{L}\p{N}._ -]+/gu, '-').replace(/^[. -]+/, '').slice(-100) || 'film');
export function endFilm(home, userId, id) {
  const u = mine(userId, id, 'film'); if (u.got !== u.size) { forget(id); fail('invalid_input', 'The file did not arrive whole. Try again.'); }
  const dir = userFolder(home, userId), first = path.join(dir, `${id}-${cleanName(u.name)}`);
  fs.renameSync(u.file, first); open.delete(id);
  try {
    const m = describeFile(first), last = path.join(path.dirname(m.path), `${m.sha256.slice(0, 16)}-${cleanName(u.name)}`);
    if (fs.existsSync(last)) fs.rmSync(first); else fs.renameSync(first, last);
    return { path: last, name: path.basename(last), size: m.size, type: m.type };
  } catch (e) { fs.rmSync(first, { force: true }); throw e; }
}
export function readBackup(userId, id) {
  const u = mine(userId, id, 'backup'); if (u.got !== u.size) { forget(id); fail('invalid_input', 'The file did not arrive whole. Try again.'); }
  let data = null; try { data = JSON.parse(fs.readFileSync(u.file, 'utf8')); } catch { data = null; }
  if (!data || data.format !== 'girru-content-planner' || data.version !== 1 || !['platforms', 'accounts', 'posts', 'notes'].every(k => Array.isArray(data[k]) && data[k].length <= 100000 && data[k].every(x => x && typeof x === 'object' && !Array.isArray(x)))) { forget(id); fail('invalid_input', 'This is not a backup of the planner.'); }
  return data;
}
export const dropUpload = (userId, id) => { mine(userId, id); forget(String(id)); return { ok: true }; };
/** Deletes one of the planner's own copies and nothing else. */
export function deleteOwn(home, userId, file) {
  if (!isOwn(home, userId, file)) fail('forbidden', 'This is not a copy of the planner.', 403);
  let st; try { st = fs.lstatSync(file); } catch { return 0; }
  if (!st.isFile()) fail('forbidden', 'This is not a copy of the planner.', 403);
  fs.rmSync(file); return st.size;
}
