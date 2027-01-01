/** Pictures and films are linked, not copied. Only real picture and film files outside hidden folders are read. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const MIME = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
export const CHUNK = 1024 * 1024, MAX_FILE = 4 * 1024 ** 3;
let home = '';
/** The planner's own folder is the only place inside Girru's data that may be read. */
export function ownFolder(dir) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); home = fs.realpathSync(dir); return home; }
export class PlannerError extends Error { constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; } }
function looksRight(head, type) {
  const ascii = head.toString('latin1');
  if (type === 'image/png') return ascii.startsWith('\x89PNG');
  if (type === 'image/jpeg') return head[0] === 0xff && head[1] === 0xd8;
  if (type === 'image/gif') return ascii.startsWith('GIF8');
  if (type === 'image/webp') return ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
  if (type === 'video/webm') return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  return ascii.slice(4, 8) === 'ftyp' || ['moov', 'mdat', 'wide', 'free'].includes(ascii.slice(4, 8));
}
function openFile(file) {
  if (typeof file !== 'string' || file.length > 4096 || !path.isAbsolute(file) || file.includes('\0')) throw new PlannerError('invalid_file', 'Give the full path of a picture or film.');
  let real; try { real = fs.realpathSync(file); } catch { throw new PlannerError('file_missing', 'The file is not there any more.', 404); }
  const type = MIME[path.extname(real).toLowerCase()];
  if (!type) throw new PlannerError('invalid_file', 'Only pictures and films can be added.');
  const inside = home && real.startsWith(home + path.sep) ? real.slice(home.length + 1) : real;
  if (inside.split(path.sep).some(x => x.startsWith('.') && x.length > 1)) throw new PlannerError('invalid_file', 'Files in hidden folders cannot be added.');
  const fd = fs.openSync(real, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size < 16 || st.size > MAX_FILE) throw new PlannerError('invalid_file', 'This file cannot be used.');
    const head = Buffer.alloc(16); fs.readSync(fd, head, 0, 16, 0);
    if (!looksRight(head, type)) throw new PlannerError('invalid_file', 'The file is not a real picture or film.');
    return { fd, real, type, st };
  } catch (e) { fs.closeSync(fd); throw e; }
}
/** Name, size and a fingerprint of the whole file: a changed file needs a new yes. */
export function describeFile(file) {
  const { fd, real, type, st } = openFile(file);
  try {
    const hash = createHash('sha256'), buf = Buffer.alloc(CHUNK); let at = 0, n;
    while ((n = fs.readSync(fd, buf, 0, CHUNK, at)) > 0) { hash.update(buf.subarray(0, n)); at += n; }
    return { path: real, name: path.basename(real), type, size: st.size, sha256: hash.digest('hex') };
  } finally { fs.closeSync(fd); }
}
const seen = new Map();
/** The fingerprint for a quick look only: an unchanged size and date reuse the last one. A yes always reads the whole file. */
export function quickKey(file) {
  const { fd, real, st } = openFile(file); fs.closeSync(fd); const k = `${real}:${st.size}:${st.mtimeMs}`;
  if (!seen.has(k)) { if (seen.size > 200) seen.clear(); seen.set(k, describeFile(real).sha256); }
  return seen.get(k);
}
/** One piece of a linked file for the page. The page puts the pieces together to play the film. */
export function readChunk(item, index) {
  if (!Number.isInteger(index) || index < 0) throw new PlannerError('invalid_input', 'Unknown part of the file.');
  const { fd, type, st } = openFile(item.path);
  try {
    if (st.size !== item.size) throw new PlannerError('file_changed', 'The file changed after it was added. Add it again.', 409);
    const buf = Buffer.alloc(Math.max(0, Math.min(CHUNK, st.size - index * CHUNK)));
    if (buf.length) fs.readSync(fd, buf, 0, buf.length, index * CHUNK);
    return { type, size: st.size, chunks: Math.ceil(st.size / CHUNK), index, data: buf.toString('base64') };
  } finally { fs.closeSync(fd); }
}
