/** The whole plan as one file, and back. A restore adds what is missing: it never overwrites, approves or sends. */
import { randomUUID } from 'node:crypto';
const T = 'app_content_planner__', PART = 1024 * 1024, ready = new Map();
const POST = ['id', 'account_id', 'title', 'body', 'format', 'media', 'media_key', 'day', 'time', 'zone', 'status', 'link', 'published_at', 'problem', 'problem_kind', 'topic', 'note', 'source', 'import_key', 'created_at'];
const ACCOUNT = ['id', 'platform_id', 'type', 'name', 'handle', 'url', 'strategy', 'paused_at', 'import_key', 'position'];
const PLATFORM = ['id', 'name', 'url', 'compose_url', 'allows_program', 'rule_note', 'rule_source', 'formats', 'steps', 'checked_at', 'position'];
const NOTE = ['id', 'account_id', 'body', 'source', 'import_key', 'created_at'];
export function backupTools({ all, one, run, userId, now, fail, settings, saveSettings, log, check, together }) {
  const take = (table, keys) => all(`SELECT ${keys.join(',')} FROM ${T}${table} WHERE user_id=? AND removed_at IS NULL`, userId);
  /** Pieces of one frozen copy, so a change in between cannot tear the file. */
  function backup({ id, part = 0 } = {}) {
    let b = ready.get(userId);
    if (id === undefined) { const text = Buffer.from(JSON.stringify({ format: 'girru-content-planner', version: 1, savedAt: now(), settings: settings(), platforms: take('platforms', PLATFORM), accounts: take('accounts', ACCOUNT), posts: take('posts', POST), notes: take('notes', NOTE) })); b = { id: randomUUID(), text }; ready.set(userId, b); setTimeout(() => { if (ready.get(userId) === b) ready.delete(userId); }, 6e5).unref?.(); }
    const parts = b ? Math.ceil(b.text.length / PART) : 0;
    if (!b || (id !== undefined && id !== b.id) || !Number.isInteger(part) || part < 0 || part >= parts) fail('not_found', 'Start the backup again.', 404);
    return { id: b.id, part, parts, name: `girru-content-planner-${now().slice(0, 10)}.json`, data: b.text.subarray(part * PART, (part + 1) * PART).toString('base64') };
  }
  const here = (table, id) => typeof id === 'string' ? one(`SELECT id,user_id,removed_at FROM ${T}${table} WHERE id=?`, id) : undefined;
  const missing = (table, list) => list.filter(x => { const h = here(table, x.id); return !h || h.user_id !== userId || h.removed_at; }).length;
  const look = data => ({ savedAt: typeof data.savedAt === 'string' ? data.savedAt.slice(0, 40) : '', posts: missing('posts', data.posts), accounts: missing('accounts', data.accounts), notes: missing('notes', data.notes), same: data.posts.length - missing('posts', data.posts) });
  function restore(data) {
    const out = look(data), ids = new Map(), t = now(), s = (v, max) => typeof v === 'string' && !v.includes('\0') ? v.slice(0, max) : '';
    /** A row already here stays as it is; a removed one comes back; a new one is written. */
    const place = (table, x, write) => { const h = here(table, x.id); if (h?.user_id === userId) { if (h.removed_at) run(`UPDATE ${T}${table} SET removed_at=NULL WHERE user_id=? AND id=?`, userId, h.id); return h.id; } const id = !h && typeof x.id === 'string' && /^[\w-]{8,64}$/.test(x.id) ? x.id : randomUUID(); write(id); return id; };
    const freeKey = (table, k) => typeof k === 'string' && k.length < 500 && !one(`SELECT id FROM ${T}${table} WHERE user_id=? AND import_key=?`, userId, k) ? k : null;
    together(() => {
      const known = new Set(all(`SELECT id FROM ${T}platforms WHERE user_id=?`, userId).map(p => p.id));
      for (const p of data.platforms) { if (known.has(p.id) || !/^[a-z0-9-]{1,48}$/.test(p.id ?? '')) continue; const url = check.web(p.url); if (!url) continue; known.add(p.id);
        run(`INSERT INTO ${T}platforms (id,user_id,name,url,compose_url,allows_program,rule_note,rule_source,formats,steps,checked_at,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, p.id, userId, s(p.name, 80) || p.id, url, check.web(p.compose_url) || url, 'unknown', s(p.rule_note, 2000), check.web(p.rule_source), check.formats(p.formats), s(p.steps, 8000), null, known.size, t); }
      for (const a of data.accounts) { if (!known.has(a.platform_id)) continue; ids.set(a.id, place('accounts', a, id => run(`INSERT INTO ${T}accounts (id,user_id,platform_id,type,name,handle,url,strategy,paused_at,import_key,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, id, userId, a.platform_id, check.type(a.type), s(a.name, 120) || '?', s(a.handle, 200), check.web(a.url), check.strategy(a.strategy), a.paused_at ? t : null, freeKey('accounts', a.import_key), Number(a.position) || 0, t))); }
      for (const p of data.posts) { const account = ids.get(p.account_id); if (!account) continue;
        // A yes belongs to the moment it was given. What was on a platform has to be looked at again.
        const link = check.web(p.link), status = p.status === 'published' && link ? 'published' : ['scheduled', 'published', 'problem'].includes(p.status) ? 'problem' : ['needs_review', 'approved'].includes(p.status) ? 'needs_review' : 'draft', m = check.media(p.media);
        place('posts', p, id => { run(`INSERT INTO ${T}posts (id,user_id,account_id,title,body,format,media,media_key,day,time,zone,status,problem,problem_kind,link,published_at,topic,note,source,import_key,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, userId, account, s(p.title, 300), s(p.body, 65000), check.format(p.format), JSON.stringify(m), m.map(x => x.sha256).join(','), check.day(p.day), check.time(p.time), check.zone(p.zone), status, status === 'problem' ? 'This came back from a backup. Look at the account first.' : '', status === 'problem' ? 'unsure' : '', link || null, status === 'published' ? s(p.published_at, 40) || t : null, s(p.topic, 200), s(p.note, 8000), s(p.source, 2000), freeKey('posts', p.import_key) ?? `backup:${id}`, s(p.created_at, 40) || t, t); log({ id, revision: 1 }, 'restored', 'From a backup.'); }); }
      for (const n of data.notes) if (s(n.body, 8000)) place('notes', n, id => run(`INSERT INTO ${T}notes (id,user_id,account_id,body,source,import_key,created_at) VALUES (?,?,?,?,?,?,?)`, id, userId, ids.get(n.account_id) ?? null, s(n.body, 8000), s(n.source, 2000), freeKey('notes', n.import_key), s(n.created_at, 40) || t));
    });
    try { if (data.settings?.zone) saveSettings({ zone: data.settings.zone }); } catch { /* the zone stays */ }
    return out;
  }
  return { backup, restoreLook: look, restore };
}
