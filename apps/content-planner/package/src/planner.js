/** The planner itself: every rule lives here, so the page and the agents' tools cannot disagree. */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PLATFORMS, FORMATS } from './platforms.js';
import { describeFile, quickKey, PlannerError } from './media.js';
import { isOwn, deleteOwn } from './own-files.js';
import { lookAtLink, canCheck } from './link-check.js';
import { backupTools } from './backup.js';
export { PlannerError } from './media.js';
const T = 'app_content_planner__';
export const STATUSES = Object.freeze(['draft', 'needs_review', 'approved', 'scheduled', 'published', 'problem']);
const TYPES = ['profile', 'page', 'group', 'channel'], WORKS = ['yes', 'no', 'unknown'];
const now = () => new Date().toISOString();
const fail = (code, message, status) => { throw new PlannerError(code, message, status); };
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
const only = (v, keys) => { if (!isObject(v)) fail('invalid_input', 'Nothing to save.'); const bad = Object.keys(v).find(k => !keys.includes(k)); if (bad) fail('invalid_input', `Unknown field: ${String(bad).slice(0, 40)}`); };
const text = (v, name, max, { empty = true } = {}) => { if (typeof v !== 'string' || v.length > max || v.includes('\0') || (!empty && !v.trim())) fail('invalid_input', `Check the ${name}.`); return v; };
const web = (v, name, { empty = true } = {}) => { if (v === '' && empty) return ''; let u; try { u = new URL(text(v, name, 2000)); } catch { fail('invalid_input', `The ${name} is not a web address.`); } if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) fail('invalid_input', `The ${name} is not a web address.`); return u.href; };
const isDay = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && new Date(v + 'T00:00:00Z').toISOString().slice(0, 10) === v;
const day = v => { let ok = false; try { ok = isDay(v); } catch { ok = false; } if (!ok) fail('invalid_input', 'Check the day (YYYY-MM-DD).'); return v; };
const time = v => { if (typeof v !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) fail('invalid_input', 'Check the time (HH:MM).'); return v; };
const zone = v => { try { new Intl.DateTimeFormat('en', { timeZone: text(v, 'time zone', 64, { empty: false }) }); return v; } catch { fail('invalid_input', 'Unknown time zone.'); } };
const parse = (v, d) => { try { return JSON.parse(v); } catch { return d; } };
const same = v => v.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const host = u => { try { return new URL(u).hostname.replace(/^(www|m|mobile)\./, ''); } catch { return ''; } };
/** Today (or some days later) in a time zone, as YYYY-MM-DD. */
const localDay = (timeZone, plus = 0) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + plus * 864e5));
const HOSTS = { youtube: ['youtube.com', 'youtu.be'], x: ['x.com', 'twitter.com'] };
const STRATEGY = { about: 4000, topics: 2000, language: 100, tone: 500, daily: 60, times: 300, hashtags: 1000, rules: 4000, lesson: 4000 };

/** The post the owner has open in a chat card: "this" in their next message. Kept in memory only. */
const ON_SCREEN = new Map(), LOOKS_FOR = 30 * 60_000;
export function createPlanner(db, userId, actor = 'owner', home = '') {
  if (typeof userId !== 'string' || !userId) fail('forbidden', 'Sign in first.', 401);
  const all = (sql, ...p) => db.prepare(sql).all(...p), one = (sql, ...p) => db.prepare(sql).get(...p), run = (sql, ...p) => db.prepare(sql).run(...p);
  const defaultZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const log = (post, action, detail = '') => run(`INSERT INTO ${T}events (id,user_id,post_id,revision,actor,action,detail,at) VALUES (?,?,?,?,?,?,?,?)`, randomUUID(), userId, post.id, post.revision, actor, action, String(detail).slice(0, 2000), now());

  // --- platforms
  const platformOut = r => ({ id: r.id, name: r.name, url: r.url, composeUrl: r.compose_url || r.url, allowsProgram: r.allows_program, ruleNote: r.rule_note, ruleSource: r.rule_source, formats: parse(r.formats, {}), steps: r.steps, checkedAt: r.checked_at, byHand: true });
  const gonePlatforms = () => all(`SELECT id,name FROM ${T}platforms WHERE user_id=? AND removed_at IS NOT NULL ORDER BY name`, userId);
  function platforms() {
    let rows = all(`SELECT * FROM ${T}platforms WHERE user_id=? AND removed_at IS NULL ORDER BY position,name`, userId);
    if (!rows.length && !one(`SELECT id FROM ${T}platforms WHERE user_id=? LIMIT 1`, userId)) {
      PLATFORMS.forEach((p, i) => run(`INSERT OR IGNORE INTO ${T}platforms (id,user_id,name,url,compose_url,allows_program,rule_note,rule_source,formats,checked_at,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, p.id, userId, p.name, p.url, p.composeUrl, p.allowsProgram, p.ruleNote, p.ruleSource, JSON.stringify(p.formats), p.checkedAt, i, now()));
      rows = all(`SELECT * FROM ${T}platforms WHERE user_id=? ORDER BY position,name`, userId);
    }
    return rows.map(platformOut);
  }
  const platform = id => platforms().find(p => p.id === id) ?? fail('not_found', 'This platform is not in the list.', 404);
  function savePlatform(input) {
    only(input, ['id', 'name', 'url', 'composeUrl', 'allowsProgram', 'ruleNote', 'ruleSource', 'formats', 'steps', 'recheck']);
    const list = platforms(), old = input.id ? platform(input.id) : null;
    const name = text(input.name ?? old?.name ?? '', 'name', 80, { empty: false }).trim(), url = web(input.url ?? old?.url ?? '', 'web address', { empty: false });
    const allows = input.allowsProgram ?? old?.allowsProgram ?? 'unknown'; if (!WORKS.includes(allows)) fail('invalid_input', 'Use yes, no or unknown.');
    const source = web(input.ruleSource ?? old?.ruleSource ?? '', 'source');
    // "Yes" must be backed by the platform's own page.
    if (allows === 'yes' && !source) fail('source_needed', 'Add the page of the platform that allows this.');
    const formats = { ...(old?.formats ?? {}) };
    if (input.formats !== undefined) {
      if (!isObject(input.formats)) fail('invalid_input', 'Check the formats.');
      for (const [k, v] of Object.entries(input.formats)) {
        if (!FORMATS.includes(k)) fail('invalid_input', 'Unknown format.');
        only(v, ['works', 'schedule', 'limits', 'source', 'checked']);
        const next = { works: 'unknown', schedule: 'unknown', limits: '', source: '', ...formats[k], ...v };
        if (!WORKS.includes(next.works) || !WORKS.includes(next.schedule)) fail('invalid_input', 'Use yes, no or unknown.');
        next.limits = text(next.limits, 'limits', 500); next.source = web(next.source ?? '', 'source');
        if ((next.works === 'yes' || next.schedule === 'yes') && !next.source) fail('source_needed', 'Add the page where you found this.');
        next.checked = next.source ? now().slice(0, 10) : null; formats[k] = next;
      }
    }
    for (const k of FORMATS) formats[k] ??= { works: 'unknown', schedule: 'unknown', limits: '', source: '', checked: null };
    // Looked at every page again and nothing changed: only the dates move, and only where a source stands.
    if (input.recheck === true) for (const f of Object.values(formats)) if (f.source) f.checked = now().slice(0, 10);
    let id = old?.id;
    if (!id) { const taken = new Set(all(`SELECT id FROM ${T}platforms WHERE user_id=?`, userId).map(p => p.id)); id = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'platform'; const base = id; for (let n = 2; taken.has(id); n++) id = `${base}-${n}`; }
    const touched = input.allowsProgram !== undefined || input.ruleSource !== undefined || input.formats !== undefined || input.recheck === true;
    run(`INSERT INTO ${T}platforms (id,user_id,name,url,compose_url,allows_program,rule_note,rule_source,formats,steps,checked_at,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,id) DO UPDATE SET name=excluded.name,url=excluded.url,compose_url=excluded.compose_url,allows_program=excluded.allows_program,rule_note=excluded.rule_note,rule_source=excluded.rule_source,formats=excluded.formats,steps=excluded.steps,checked_at=excluded.checked_at,updated_at=excluded.updated_at`,
      id, userId, name, url, web(input.composeUrl ?? old?.composeUrl ?? url, 'posting page') || url, allows, text(input.ruleNote ?? old?.ruleNote ?? '', 'note', 2000), source, JSON.stringify(formats), text(input.steps ?? old?.steps ?? '', 'steps', 8000), touched ? now().slice(0, 10) : old?.checkedAt ?? null, old ? list.findIndex(p => p.id === id) : list.length, now());
    return platform(id);
  }
  function removePlatform(id, removed = true) {
    const r = one(`SELECT id FROM ${T}platforms WHERE user_id=? AND id=?`, userId, String(id)) ?? fail('not_found', 'This platform is not in the list.', 404);
    if (removed && accounts().some(a => a.platform === r.id)) fail('in_use', 'Remove its accounts first.', 409);
    run(`UPDATE ${T}platforms SET removed_at=?,updated_at=? WHERE user_id=? AND id=?`, removed ? now() : null, now(), userId, r.id); return { ok: true };
  }

  // --- accounts
  const accountOut = r => ({ id: r.id, platform: r.platform_id, type: r.type, name: r.name, handle: r.handle, url: r.url, checkedAt: r.checked_at, signedInAs: r.signed_in_as, signedOut: !!r.signed_out_at, paused: !!r.paused_at, strategy: parse(r.strategy, {}) });
  const accounts = () => all(`SELECT * FROM ${T}accounts WHERE user_id=? AND removed_at IS NULL ORDER BY position,name`, userId).map(accountOut);
  const account = id => { const r = one(`SELECT * FROM ${T}accounts WHERE user_id=? AND id=? AND removed_at IS NULL`, userId, String(id)); return r ? accountOut(r) : fail('not_found', 'This account is not in the planner.', 404); };
  function strategyOf(input, old = {}) {
    only(input, Object.keys(STRATEGY)); const out = { ...old };
    for (const [k, v] of Object.entries(input)) out[k] = text(String(v), k, STRATEGY[k]);
    return out;
  }
  function saveAccount(input) {
    only(input, ['id', 'platform', 'type', 'name', 'handle', 'url', 'checked', 'strategy', 'paused', 'signedInAs']);
    // Only a person can say "this is me".
    if (actor !== 'owner' && (input.checked !== undefined || input.signedInAs !== undefined)) fail('owner_only', 'Only the owner confirms who is signed in.', 403);
    const old = input.id ? account(input.id) : null, p = platform(input.platform ?? old?.platform);
    const type = input.type ?? old?.type ?? 'profile'; if (!TYPES.includes(type)) fail('invalid_input', 'Choose profile, page, group or channel.');
    const name = text(input.name ?? old?.name ?? '', 'name', 120, { empty: false }).trim(), handle = text(input.handle ?? old?.handle ?? '', 'handle', 200).trim(), url = web(input.url ?? old?.url ?? '', 'link');
    if (!handle && !url) fail('invalid_input', 'Add the handle, ID or link of the account.');
    const moved = old && (old.handle !== handle || old.url !== url || old.platform !== p.id || old.type !== type);
    const twin = accounts().find(a => a.id !== old?.id && a.platform === p.id && a.type === type && ((handle && same(a.handle) === same(handle)) || (url && a.url === url)));
    if (twin) fail('exists', `${twin.name} is already in the planner.`, 409);
    // Another address is another account: the sign-in has to be looked at again.
    const checked = input.checked === true ? now() : moved || input.checked === false ? null : old?.checkedAt ?? null, id = old?.id ?? randomUUID();
    run(`INSERT INTO ${T}accounts (id,user_id,platform_id,type,name,handle,url,checked_at,strategy,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET platform_id=excluded.platform_id,type=excluded.type,name=excluded.name,handle=excluded.handle,url=excluded.url,checked_at=excluded.checked_at,strategy=excluded.strategy,updated_at=excluded.updated_at`,
      id, userId, p.id, type, name, handle, url, checked, JSON.stringify(input.strategy === undefined ? old?.strategy ?? {} : strategyOf(input.strategy, old?.strategy)), accounts().length, now());
    if (input.paused !== undefined) run(`UPDATE ${T}accounts SET paused_at=? WHERE user_id=? AND id=?`, input.paused === true ? now() : null, userId, id);
    if (checked !== (old?.checkedAt ?? null) || input.signedInAs !== undefined) run(`UPDATE ${T}accounts SET signed_in_as=?${checked ? ',signed_out_at=NULL' : ''} WHERE user_id=? AND id=?`, checked ? text(input.signedInAs ?? old?.signedInAs ?? '', 'name', 200).trim() : '', userId, id);
    if (moved) for (const post of rows(`AND account_id=? AND status='approved'`, id)) { run(`UPDATE ${T}posts SET revision=revision+1 WHERE user_id=? AND id=?`, userId, post.id); withdraw(raw(post.id), 'The account changed.'); }
    return account(id);
  }
  /** The platform asked who is there: nothing was sent and the posts wait. */
  function signedOut(id) { const a = account(id); run(`UPDATE ${T}accounts SET signed_out_at=?,checked_at=NULL,updated_at=? WHERE user_id=? AND id=?`, now(), now(), userId, a.id); return account(id); }
  function removeAccount(id, removed = true) {
    const r = one(`SELECT id FROM ${T}accounts WHERE user_id=? AND id=?`, userId, String(id)); if (!r) fail('not_found', 'This account is not in the planner.', 404);
    run(`UPDATE ${T}accounts SET removed_at=? WHERE user_id=? AND id=?`, removed ? now() : null, userId, r.id); return { ok: true };
  }

  // --- posts
  const rows = (where, ...p) => all(`SELECT * FROM ${T}posts WHERE user_id=? AND removed_at IS NULL ${where}`, userId, ...p);
  const raw = id => one(`SELECT * FROM ${T}posts WHERE user_id=? AND id=? AND removed_at IS NULL`, userId, String(id)) ?? fail('not_found', 'This post is not there any more.', 404);
  const postOut = r => ({ id: r.id, account: r.account_id, title: r.title, body: r.body, format: r.format, media: parse(r.media, []).map(m => ({ name: m.name, type: m.type, size: m.size, path: m.path, seconds: m.seconds ?? null, own: isOwn(home, userId, m.path), tidied: m.tidied === true, ...(m.sha256 ? { sha256: m.sha256 } : {}) })), day: r.day, time: r.time, zone: r.zone, status: r.status, revision: r.revision, approvedAt: r.approved_at, link: r.link, publishedAt: r.published_at, problem: r.problem, problemKind: r.problem_kind, linkCheck: r.link_check, linkCheckedAt: r.link_checked_at, tidiedAt: r.tidied_at, topic: r.topic, note: r.note, source: r.source, hasPoster: !!r.poster });
  const post = id => postOut(raw(id));
  const withdraw = (r, why) => { run(`UPDATE ${T}posts SET status='needs_review',approved_revision=NULL,approved_at=NULL,updated_at=? WHERE user_id=? AND id=?`, now(), userId, r.id); log(r, 'approval_withdrawn', why); };
  /** The same film or text on the same account. Told quietly; the owner decides. */
  function twins(r) {
    return rows(`AND id<>? AND account_id=?`, r.id, r.account_id).filter(x => (r.media_key && x.media_key === r.media_key) || (same(r.body).length > 20 && same(x.body) === same(r.body))).slice(0, 5).map(x => ({ id: x.id, title: x.title || x.body.trim().split('\n')[0].slice(0, 80), day: x.day, time: x.time, status: x.status }));
  }
  /** Live, while somebody writes: the same questions as `twins`, before anything is saved. */
  function twinsOf(input) {
    only(input, ['id', 'account', 'body', 'files']); const a = account(input.account), old = input.id ? raw(input.id) : null;
    let mediaKey = old?.media_key ?? ''; if (input.files !== undefined) { if (!Array.isArray(input.files) || input.files.length > 10) fail('invalid_input', 'Add up to 10 files.'); mediaKey = input.files.map(quickKey).join(','); }
    return { twins: twins({ id: old?.id ?? '', account_id: a.id, media_key: mediaKey, body: text(input.body ?? old?.body ?? '', 'text', 65000) }) };
  }
  const listOf = (v, name, allowed) => { const l = Array.isArray(v) ? v : [v]; if (l.length > 60 || l.some(x => typeof x !== 'string' || (allowed && !allowed.includes(x)))) fail('invalid_input', `Unknown ${name}.`); return l; };
  const marks = l => l.map(() => '?').join(',');
  /** `platform`, `account`, `status` and `format` take one value or several. */
  function calendar(q = {}) {
    only(q, ['from', 'to', 'account', 'platform', 'status', 'format', 'search', 'unplanned', 'limit', 'counts']);
    const w = [], p = [], add = (sql, ...v) => { w.push(sql); p.push(...v); };
    if (q.unplanned) add('AND day IS NULL'); else { if (q.from) add('AND day>=?', day(q.from)); if (q.to) add('AND day<=?', day(q.to)); }
    const pick = (v, name, column, allowed) => { if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) return; const l = listOf(v, name, allowed); add(`AND ${column} IN (${marks(l)})`, ...l); };
    pick(q.status, 'state', 'status', STATUSES); pick(q.format, 'format', 'format', FORMATS);
    if (q.platform !== undefined && q.platform.length) { const l = listOf(q.platform, 'platform'); add(`AND account_id IN (SELECT id FROM ${T}accounts WHERE user_id=? AND platform_id IN (${marks(l)}))`, userId, ...l); }
    if (q.search) { const s = '%' + text(q.search, 'search', 200).replace(/[\\%_]/g, '\\$&') + '%'; add(`AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')`, s, s); }
    // The quiet numbers beside the accounts: what this view and filter hold, whichever account is chosen.
    const counts = q.counts === true ? Object.fromEntries(all(`SELECT account_id AS id,COUNT(*) AS n FROM ${T}posts WHERE user_id=? AND removed_at IS NULL ${w.join(' ')} GROUP BY account_id`, userId, ...p).map(x => [x.id, x.n])) : undefined;
    pick(q.account, 'account', 'account_id');
    const limit = Math.min(1000, Math.max(1, Number(q.limit) || 500));
    const found = rows(`${w.join(' ')} ORDER BY day IS NULL,day,time,created_at LIMIT ${limit + 1}`, ...p);
    return { posts: found.slice(0, limit).map(postOut), more: found.length > limit, ...(counts ? { counts } : {}) };
  }
  function savePost(input) {
    only(input, ['id', 'account', 'title', 'body', 'format', 'files', 'day', 'time', 'zone', 'topic', 'note', 'source', 'revision']);
    const old = input.id ? raw(input.id) : null;
    if (old && input.revision !== undefined && input.revision !== old.revision) fail('changed', 'Somebody changed this post in the meantime. Open it again.', 409);
    if (old?.status === 'published') { if (Object.keys(input).some(k => !['id', 'topic', 'note', 'source', 'revision'].includes(k))) fail('published', 'This post is out. Duplicate it to write a new one.', 409); }
    const a = account(input.account ?? old?.account_id), media = input.files === undefined ? parse(old?.media ?? '[]', []) : (Array.isArray(input.files) && input.files.length <= 10 ? input.files : fail('invalid_input', 'Add up to 10 files.')).map(describeFile);
    const video = media[0]?.type.startsWith('video/');
    const format = input.format ?? (input.files === undefined ? old?.format : null) ?? (media.length > 1 ? 'carousel' : video ? 'short-video' : media.length ? 'image' : 'text'); if (!FORMATS.includes(format)) fail('invalid_input', 'Unknown format.');
    const n = {
      account_id: a.id, title: text(input.title ?? old?.title ?? '', 'title', 300), body: text(input.body ?? old?.body ?? '', 'text', 65000), format, media: JSON.stringify(media), media_key: media.map(m => m.sha256).join(','),
      day: input.day === undefined ? old?.day ?? null : input.day === null || input.day === '' ? null : day(input.day), time: input.time === undefined ? old?.time ?? null : input.time === null || input.time === '' ? null : time(input.time),
      zone: input.zone === undefined ? old?.zone ?? settings().zone : zone(input.zone), topic: text(input.topic ?? old?.topic ?? '', 'topic', 200).trim(), note: text(input.note ?? old?.note ?? '', 'note', 8000), source: text(input.source ?? old?.source ?? '', 'source', 2000),
    };
    if (!n.title.trim() && !n.body.trim() && !media.length) fail('invalid_input', 'Write a text or add a film.');
    // Only what goes out counts: a note or a source never takes the yes back.
    const goes = ['account_id', 'title', 'body', 'format', 'media_key', 'day', 'time', 'zone'], changed = !old || goes.some(k => (old[k] ?? null) !== (n[k] ?? null));
    if (old && changed && unsure(old)) fail('look_first', LOOK, 409);
    if (old?.status === 'scheduled' && changed) fail('scheduled', 'It is already scheduled on the platform. Change it there first, then set it back here.', 409);
    const id = old?.id ?? randomUUID(), revision = (old?.revision ?? 0) + (changed ? 1 : 0), status = !old ? 'draft' : changed && ['approved', 'problem'].includes(old.status) ? 'needs_review' : old.status;
    const poster = old && old.media_key === n.media_key ? old.poster : null, keep = changed ? null : old.approved_revision;
    if (old) run(`UPDATE ${T}posts SET account_id=?,title=?,body=?,format=?,media=?,media_key=?,day=?,time=?,zone=?,topic=?,note=?,source=?,revision=?,status=?,approved_revision=?,approved_at=?,problem=?,problem_kind=?,poster=?,reminded_at=?,updated_at=? WHERE user_id=? AND id=?`, n.account_id, n.title, n.body, n.format, n.media, n.media_key, n.day, n.time, n.zone, n.topic, n.note, n.source, revision, status, keep, keep ? old.approved_at : null, changed ? '' : old.problem, changed ? '' : old.problem_kind, poster, changed ? null : old.reminded_at, now(), userId, id);
    else run(`INSERT INTO ${T}posts (id,user_id,account_id,title,body,format,media,media_key,day,time,zone,topic,note,source,revision,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, userId, n.account_id, n.title, n.body, n.format, n.media, n.media_key, n.day, n.time, n.zone, n.topic, n.note, n.source, revision, status, now(), now());
    const r = raw(id); if (changed) log(r, old ? 'changed' : 'created', [old?.status === 'approved' ? 'The yes was taken back.' : '', old?.day && old.time && (old.day !== r.day || old.time !== r.time) ? `Time before: ${old.day} ${old.time}` : ''].filter(Boolean).join(' '));
    return { post: postOut(r), twins: twins(r) };
  }
  function removePost(id, removed = true) {
    const r = one(`SELECT * FROM ${T}posts WHERE user_id=? AND id=?`, userId, String(id)) ?? fail('not_found', 'This post is not there any more.', 404);
    run(`UPDATE ${T}posts SET removed_at=?,updated_at=? WHERE user_id=? AND id=?`, removed ? now() : null, now(), userId, r.id); log(r, removed ? 'removed' : 'restored');
    return { ok: true };
  }
  function askReview(id) { const r = raw(id); if (unsure(r) && actor !== 'owner') fail('owner_only', LOOK, 403); if (!['draft', 'needs_review', 'problem'].includes(r.status)) fail('wrong_state', 'This post does not need a review now.', 409); run(`UPDATE ${T}posts SET status='needs_review',problem='',problem_kind='',updated_at=? WHERE user_id=? AND id=?`, now(), userId, r.id); log(r, 'review_asked'); return post(id); }
  /** The owner's yes for exactly this text, film, account and time. */
  function approve(id, revision) {
    const r = raw(id);
    if (revision !== r.revision) fail('changed', 'The post changed after you looked at it. Look again.', 409);
    if (!['draft', 'needs_review', 'problem'].includes(r.status)) fail('wrong_state', 'This post is already approved.', 409);
    if (unsure(r)) fail('look_first', LOOK, 409);
    account(r.account_id);
    if (!r.day || !r.time) fail('no_time', 'Choose a day and a time first.', 409);
    for (const m of parse(r.media, [])) if (describeFile(m.path).sha256 !== m.sha256) fail('file_changed', 'The film changed after it was added. Add it again.', 409);
    run(`UPDATE ${T}posts SET status='approved',approved_revision=?,approved_at=?,problem='',problem_kind='',sent_to='',reminded_at=NULL,updated_at=? WHERE user_id=? AND id=?`, r.revision, now(), now(), userId, r.id); log(r, 'approved'); return post(id);
  }
/** A post that may be out already: somebody looks at the platform before anything goes there again. */
  const LOOK = 'It may be on the platform already. The owner looks there first.', unsure = r => r.status === 'problem' && r.problem_kind === 'unsure';
  /** Where it really went, kept when the account gets another address later. */
  const target = r => { const a = account(r.account_id), was = parse(r.sent_to || 'null', null); return was ? { ...a, ...was } : a; };
  const sentTo = a => JSON.stringify({ platform: a.platform, type: a.type, name: a.name, handle: a.handle, url: a.url });
  /** Taking the yes back here removes nothing over there, so a scheduled post has to be looked at first. */
  function takeBack(id) {
    const r = raw(id); if (!['approved', 'scheduled', 'problem'].includes(r.status)) fail('wrong_state', 'There is no yes to take back.', 409);
    if (r.status === 'scheduled' || unsure(r)) { run(`UPDATE ${T}posts SET status='problem',problem=?,problem_kind='unsure',updated_at=? WHERE user_id=? AND id=?`, 'It was scheduled on the platform. Take it out there first.', now(), userId, r.id); log(r, 'approval_withdrawn', 'It was scheduled on the platform. Check there too.'); }
    else withdraw(r, '');
    return post(id);
  }
  /** The owner moved it on the platform's own page; the planner writes the new time down. */
  function reschedule(input) {
    only(input, ['id', 'day', 'time']); const r = raw(input.id), d = day(input.day), h = time(input.time); if (r.status !== 'scheduled') fail('wrong_state', 'This post is not scheduled on the platform.', 409);
    run(`UPDATE ${T}posts SET day=?,time=?,revision=revision+1,approved_revision=revision+1,updated_at=? WHERE user_id=? AND id=?`, d, h, now(), userId, r.id); log(raw(r.id), 'moved', `Changed on the platform by the owner: ${d} ${h}`); return post(r.id);
  }
  /** Everything a person needs to post it by hand. Refused before the yes. */
  function handoff(id) {
    const r = raw(id); if (!['approved', 'scheduled', 'problem'].includes(r.status) || r.approved_revision !== r.revision) fail('not_approved', 'Approve this post first.', 409);
    if (r.status === 'scheduled') fail('already_scheduled', 'It is already scheduled on the platform.', 409); if (unsure(r)) fail('look_first', LOOK, 409);
    const a = account(r.account_id), p = platform(a.platform); if (a.paused) fail('paused', `${a.name} is paused. Switch it on first.`, 409);
    if (!a.checkedAt) fail('not_checked', `The owner confirms first who is signed in for ${a.name}.`, 409);
    const f = p.formats[r.format] ?? {};
    return { post: postOut(r), revision: r.revision, account: a, platform: { id: p.id, name: p.name, allowsProgram: p.allowsProgram, ruleNote: p.ruleNote, steps: p.steps }, openUrl: p.composeUrl, canCheckLink: canCheck(p.id), canScheduleThere: a.type === 'group' && f.schedule === 'yes' ? 'unknown' : f.schedule ?? 'unknown', limits: f.limits ?? '', files: parse(r.media, []).map(m => { try { return { name: m.name, path: m.path, ready: describeFile(m.path).sha256 === m.sha256 }; } catch { return { name: m.name, path: m.path, ready: false }; } }), byHand: true, checkFirst: `Post only as ${a.name} ${a.handle}`.trim(), twins: twins(r) };
  }
  /** What really happened on the platform. "Published" needs the real link. */
  function result(input) {
    only(input, ['id', 'result', 'link', 'detail', 'revision']); const r = raw(input.id), a = target(r), p = platform(a.platform);
    if (!['scheduled', 'published', 'problem', 'unsure', 'stopped', 'signed_out'].includes(input.result)) fail('invalid_input', 'Say scheduled, published, problem, unsure, stopped or signed_out.');
    if (input.result === 'signed_out') { signedOut(a.id); log(r, 'signed_out', 'The platform asked who is there. Nothing was sent.'); return post(r.id); }
    if (input.revision !== r.revision) fail('changed', 'The post changed after it was handed over. Look again.', 409);
    if (actor !== 'owner' && unsure(r) && !['published', 'unsure'].includes(input.result)) fail('owner_only', LOOK, 403);
    if (actor !== 'owner' && input.result === 'scheduled' && !String(input.detail ?? '').trim()) fail('invalid_input', 'Say in detail where you saw it in the platform’s own queue, with day and time. If you did not see it, say unsure.');
    if (!older(r, input.result) && r.approved_revision !== r.revision) fail('not_approved', 'Approve this post first.', 409);
    if (r.status === 'published') fail('wrong_state', 'This post is already published.', 409);
    const detail = text(input.detail ?? '', 'detail', 1000);
    let link = r.link;
    if (input.link || input.result === 'published') {
      link = postLink(r, p, input.link);
    }
    const said = { unsure: 'Not sure if it went out. Look at the account first.', stopped: detail || 'The platform stopped it. Finish it there.', problem: detail || 'It did not go out.' }, problem = said[input.result] ?? '', status = problem ? 'problem' : input.result;
    run(`UPDATE ${T}posts SET status=?,link=?,published_at=?,link_check='',link_checked_at=NULL,problem=?,problem_kind=?,sent_to=?,updated_at=? WHERE user_id=? AND id=?`, status, link, input.result === 'published' ? now() : null, problem, problem ? input.result : '', ['scheduled', 'published', 'unsure'].includes(input.result) ? sentTo(a) : r.sent_to, now(), userId, r.id);
    log(r, input.result, [`${a.name} ${a.handle}`.trim(), r.day && `${r.day} ${r.time} ${r.zone}`, link, detail].filter(Boolean).join(' · ')); return post(r.id);
  }
  // A post copied from the older planner or a backup may already be out: the owner adds its link. Agents cannot.
  const older = (r, what) => actor === 'owner' && r.status === 'problem' && !!r.import_key && r.revision === 1 && what === 'published';
  function postLink(r, p, value) {
    const link = web(value ?? '', 'link', { empty: false }), allowed = [host(p.url), ...(HOSTS[p.id] ?? [])], h = host(link);
    if (!allowed.some(x => h === x || h.endsWith('.' + x)) || new URL(link).pathname.length < 2) fail('wrong_link', `This is not a link to a post on ${p.name}.`);
    const used = one(`SELECT title FROM ${T}posts WHERE user_id=? AND link=? AND id<>? AND removed_at IS NULL`, userId, link, r.id); if (used) fail('link_used', `This link already belongs to “${used.title}”.`, 409);
    return link;
  }
  /** The owner's "I posted it": look at the link, or take the owner's word after they looked. */
  async function checkLink(input, get) {
    only(input, ['id', 'link', 'seen', 'revision']); let r = raw(input.id); const a = target(r), p = platform(a.platform), out = r.status === 'published';
    if (!out && input.revision !== r.revision) fail('changed', 'The post changed after it was handed over. Look again.', 409);
    if (!out && !older(r, 'published') && r.approved_revision !== r.revision) fail('not_approved', 'Approve this post first.', 409);
    const link = postLink(r, p, input.link || r.link), look = input.seen === true ? { state: 'seen' } : await lookAtLink(p.id, a, r, link, get);
    if (!['match', 'seen'].includes(look.state)) return { ...look, link, platform: p.name };
    const revision = r.revision; r = raw(r.id); if (r.revision !== revision) fail('changed', 'The post changed after you looked at it. Look again.', 409);
    if (!out) result({ id: r.id, result: 'published', link, revision });
    run(`UPDATE ${T}posts SET link=?,link_check=?,link_checked_at=?,updated_at=? WHERE user_id=? AND id=?`, link, look.state === 'match' ? 'platform' : 'you', now(), now(), userId, r.id); log(r, 'link_checked', look.state === 'match' ? `${p.name} answered` : 'The owner looked');
    return { ...look, link, platform: p.name, post: post(r.id) };
  }
  const history = id => { raw(id); return all(`SELECT revision,actor,action,detail,at FROM ${T}events WHERE user_id=? AND post_id=? ORDER BY at DESC LIMIT 100`, userId, String(id)); };
  function needsYou() {
    const today = localDay(settings().zone), soon = localDay(settings().zone, 7), list = accounts(), paused = new Set(list.filter(a => a.paused).map(a => a.id)), out = new Set(list.filter(a => a.signedOut && !a.paused).map(a => a.id));
    const order = 'ORDER BY day,time LIMIT 100', seen = l => l.filter(r => !paused.has(r.account_id));
    const problem = seen(rows(`AND status='problem' ${order}`)), hand = seen(rows(`AND status='approved' AND day<=? ${order}`, today)), look = seen(rows(`AND status='needs_review' AND day<=? ${order}`, soon)), check = seen(rows(`AND status='scheduled' AND day<? ${order}`, today)), link = seen(rows(`AND status='published' AND link_check='' ${order}`));
    // An account that lost its sign-in asks once, not once for every post.
    const signin = [...out].map(id => ({ why: 'signin', account: id, post: (r => r ? postOut(r) : null)(rows(`AND account_id=? AND status='approved' ORDER BY day,time LIMIT 1`, id)[0]) }));
    const later = one(`SELECT COUNT(*) AS n FROM ${T}posts WHERE user_id=? AND removed_at IS NULL AND status='needs_review' AND (day IS NULL OR day>?)`, userId, soon).n;
    const items = [...signin, ...[...problem.map(r => ['problem', r]), ...check.map(r => ['check', r]), ...hand.filter(r => !out.has(r.account_id)).map(r => ['hand', r]), ...link.map(r => ['link', r]), ...look.map(r => ['review', r])].map(([why, r]) => ({ why, account: r.account_id, post: postOut(r) }))];
    return { items, count: items.length, later };
  }
  /** The account's usual times that have no post yet. */
  function freeSlots(input) {
    only(input, ['account', 'from', 'days']); const a = account(input.account), from = day(input.from ?? localDay(settings().zone)), days = Math.min(92, Math.max(1, Number(input.days) || 14));
    const times = [...new Set((String(a.strategy.times ?? '').match(/([01]?\d|2[0-3]):[0-5]\d/g) ?? []).map(t => t.padStart(5, '0')))].sort(); if (!times.length) return { account: a.id, slots: [], hint: 'Write the usual times of this account first.' };
    if (a.paused) return { account: a.id, slots: [], hint: 'This account is paused.' };
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: settings().zone, hour: '2-digit', minute: '2-digit' }).format(new Date()), today = localDay(settings().zone), gone = (d, h) => d < today || (d === today && h <= clock);
    const at = i => new Date(Date.parse(from + 'T00:00:00Z') + i * 864e5).toISOString().slice(0, 10);
    const taken = new Set(rows('AND account_id=? AND day>=? AND day<=?', a.id, from, at(days - 1)).map(r => `${r.day} ${r.time}`)), slots = [];
    for (let i = 0; i < days; i++) for (const t of times) if (!taken.has(`${at(i)} ${t}`) && !gone(at(i), t)) slots.push({ day: at(i), time: t });
    return { account: a.id, zone: settings().zone, slots: slots.slice(0, 300) };
  }

  // --- notes and settings
  const notes = () => all(`SELECT id,account_id AS account,body,source,created_at AS createdAt FROM ${T}notes WHERE user_id=? AND removed_at IS NULL ORDER BY created_at DESC LIMIT 500`, userId);
  function saveNote(input) {
    only(input, ['id', 'account', 'body', 'source']); const body = text(input.body, 'note', 8000, { empty: false }), a = input.account ? account(input.account).id : null, source = text(input.source ?? '', 'source', 2000), id = input.id ?? randomUUID();
    if (input.id) { if (!run(`UPDATE ${T}notes SET body=?,account_id=?,source=? WHERE user_id=? AND id=?`, body, a, source, userId, id).changes) fail('not_found', 'This note is not there any more.', 404); }
    else run(`INSERT INTO ${T}notes (id,user_id,account_id,body,source,created_at) VALUES (?,?,?,?,?,?)`, id, userId, a, body, source, now());
    return { id };
  }
  function removeNote(id, removed = true) { if (!run(`UPDATE ${T}notes SET removed_at=? WHERE user_id=? AND id=?`, removed ? now() : null, userId, String(id)).changes) fail('not_found', 'This note is not there any more.', 404); return { ok: true }; }
  const settings = () => ({ zone: defaultZone, view: 'day', last: 'day', tidy: 0, openIn: 'girru', ...parse(one(`SELECT value FROM ${T}settings WHERE user_id=?`, userId)?.value ?? '{}', {}) });
  function saveSettings(input) {
    only(input, ['zone', 'view', 'last', 'tidy', 'openIn']); const next = { ...settings(), ...input }; zone(next.zone); if (!['day', 'week', 'month', 'last'].includes(next.view) || !['day', 'week', 'month'].includes(next.last)) fail('invalid_input', 'Unknown view.'); if (!['girru', 'system'].includes(next.openIn)) fail('invalid_input', 'Unknown browser.'); days(next.tidy, true);
    run(`INSERT INTO ${T}settings (user_id,value) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET value=excluded.value`, userId, JSON.stringify(next)); return next;
  }
  // --- tidying up: only the planner's own copies, only after every post that uses one is out, checked and old enough
  const days = (n, zero = false) => Number.isInteger(n) && n >= (zero ? 0 : 1) && n <= 3650 ? n : fail('invalid_input', 'Choose between 1 day and 10 years.');
  function tidyLook(after) {
    const before = new Date(Date.now() - days(after) * 864e5).toISOString(), files = new Map();
    for (const r of all(`SELECT * FROM ${T}posts WHERE user_id=? AND media<>'[]'`, userId)) for (const m of parse(r.media, [])) {
      if (m.tidied || !isOwn(home, userId, m.path)) continue;
      const f = files.get(m.path) ?? { path: m.path, name: m.name, size: m.size, posts: [], free: true }; files.set(m.path, f); f.posts.push(r.id);
      // A draft, a waiting post, a link nobody checked or a removed post that may come back: the copy stays.
      if (r.removed_at || r.status !== 'published' || !r.link_check || !r.published_at || r.published_at > before) f.free = false;
    }
    const free = [...files.values()].filter(f => f.free); return { count: free.length, bytes: free.reduce((n, f) => n + f.size, 0), files: free.map(({ name, size, path, posts }) => ({ name, size, path, posts })) };
  }
  function tidy() {
    const after = settings().tidy; if (!after) return { count: 0, bytes: 0 }; let count = 0, bytes = 0;
    for (const f of tidyLook(after).files) {
      try { bytes += deleteOwn(home, userId, f.path); } catch { continue; } count++;
      for (const id of f.posts) { const r = one(`SELECT * FROM ${T}posts WHERE user_id=? AND id=?`, userId, id); run(`UPDATE ${T}posts SET media=?,tidied_at=?,updated_at=? WHERE user_id=? AND id=?`, JSON.stringify(parse(r.media, []).map(m => m.path === f.path ? { ...m, tidied: true } : m)), now(), now(), userId, id); log(r, 'tidied', f.name); }
    }
    return { count, bytes };
  }
  // --- backup
  const soft = fn => v => { try { return fn(v); } catch { return null; } };
  const together = fn => db.transaction ? db.transaction(fn)() : fn();
  const check = {
    web: v => typeof v === 'string' && v ? soft(x => web(x, 'link'))(v) ?? '' : '', day: v => v ? soft(day)(v) : null, time: v => v ? soft(time)(v) : null, zone: v => soft(zone)(v) ?? settings().zone, format: v => FORMATS.includes(v) ? v : 'text', type: v => TYPES.includes(v) ? v : 'profile',
    strategy: v => JSON.stringify(soft(x => strategyOf(parse(x, {})))(v) ?? {}),
    // Facts about a platform come back with their page; a "yes" without one becomes unknown.
    formats: v => { const f = parse(v, {}); return JSON.stringify(Object.fromEntries(FORMATS.map(k => { const x = isObject(f?.[k]) ? f[k] : {}, source = check.web(x.source), ok = y => WORKS.includes(y) && (y !== 'yes' || source) ? y : 'unknown'; return [k, { works: ok(x.works), schedule: ok(x.schedule), limits: typeof x.limits === 'string' ? x.limits.slice(0, 500) : '', source, checked: source && typeof x.checked === 'string' ? x.checked.slice(0, 10) : null }]; }))); },
    media: v => { const l = parse(v, []); return (Array.isArray(l) ? l : []).slice(0, 10).filter(m => isObject(m) && ['name', 'type', 'path'].every(k => typeof m[k] === 'string' && m[k].length < 4097) && /^(image|video)\//.test(m.type) && Number.isSafeInteger(m.size) && /^[a-f0-9]{64}$/.test(m.sha256 ?? '')).map(m => ({ name: m.name, type: m.type, size: m.size, path: m.path, sha256: m.sha256, ...(m.tidied === true ? { tidied: true } : {}) })); },
  };
  const { backup, restore, restoreLook } = backupTools({ all, one, run, userId, now, fail, settings, saveSettings, log, check, together });
  function setPoster(id, data, seconds) { const r = raw(id); if (typeof data !== 'string' || data.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) fail('invalid_input', 'Not a picture.'); if (!r.media_key) fail('invalid_input', 'This post has no film.'); const media = parse(r.media, []); if (media[0] && Number.isFinite(seconds) && seconds > 0 && seconds < 864000) media[0].seconds = Math.round(seconds); run(`UPDATE ${T}posts SET poster=? WHERE user_id=? AND media_key=?`, data, userId, r.media_key); if (media[0]?.seconds) for (const x of all(`SELECT id,media FROM ${T}posts WHERE user_id=? AND media_key=?`, userId, r.media_key)) { const m = parse(x.media, []); m[0].seconds = media[0].seconds; run(`UPDATE ${T}posts SET media=? WHERE user_id=? AND id=?`, JSON.stringify(m), userId, x.id); } return { ok: true }; }
  const posters = ids => { if (!Array.isArray(ids) || ids.length > 60) fail('invalid_input', 'Too many pictures.'); return Object.fromEntries(ids.map(id => [id, one(`SELECT poster FROM ${T}posts WHERE user_id=? AND id=?`, userId, String(id))?.poster ?? null])); };
  const mediaItem = (id, index = 0) => parse(raw(id).media, [])[index] ?? fail('not_found', 'This post has no such file.', 404);

  /** Copies the posts of the older Post Studio file. Reads only; a second run adds only what is new. */
  function readPostStudio(file) {
    let st; try { st = fs.statSync(file); } catch { fail('not_found', 'No Post Studio data on this computer.', 404); }
    if (!st.isFile() || st.size > 50e6) fail('invalid_input', 'This file cannot be read.');
    const data = parse(fs.readFileSync(file, 'utf8'), null); if (!isObject(data) || !Array.isArray(data.posts)) fail('invalid_input', 'This is not a Post Studio file.');
    return data;
  }
  /** Only a look: how much would come in. Nothing is written. */
  function importLook(file) {
    const data = readPostStudio(file), known = (table, key) => !!one(`SELECT id FROM ${T}${table} WHERE user_id=? AND import_key=?`, userId, key), list = (v, body) => (Array.isArray(v) ? v : []).filter(n => typeof n?.id === 'string' && body(n) && !known('notes', `post-studio:${n.id}`)).length;
    const posts = data.posts.filter(p => typeof p?.id === 'string'), fresh = posts.filter(p => !known('posts', `post-studio:${p.id.slice(0, 300)}`)).length;
    return { posts: fresh, known: posts.length - fresh, notes: list(data.notes, n => typeof n.note === 'string' && n.note), ideas: list(data.trends, n => n.tag || n.angle), zone: settings().zone };
  }
  function importPostStudio(file, chosen) {
    const data = readPostStudio(file), z = chosen === undefined ? settings().zone : zone(chosen);
    const folder = file.replace(/[^/\\]+$/, 'Attachments/'), names = { YouTube: 'youtube', X: 'x', Instagram: 'instagram', Facebook: 'facebook', LinkedIn: 'linkedin', TikTok: 'tiktok' };
    platforms(); let added = 0, known = 0, skipped = 0, noFile = 0; const ids = new Map();
    const accountFor = (p, name) => {
      const key = `post-studio:${p}:${name}`; if (ids.has(key)) return ids.get(key);
      let id = one(`SELECT id FROM ${T}accounts WHERE user_id=? AND import_key=?`, userId, key)?.id;
      if (!id) { id = randomUUID(); run(`INSERT INTO ${T}accounts (id,user_id,platform_id,type,name,handle,import_key,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, id, userId, p, p === 'youtube' ? 'channel' : 'profile', name, name, key, ids.size, now()); }
      ids.set(key, id); return id;
    };
    const seen = new Map(), describe = f => { if (!seen.has(f)) { try { seen.set(f, describeFile(f)); } catch { seen.set(f, null); } } return seen.get(f); };
    const state = { 'Needs review': 'needs_review', Ready: 'needs_review' };
    for (const p of data.posts) {
      if (!isObject(p) || !names[p.platform] || typeof p.id !== 'string' || typeof p.account !== 'string') { skipped++; continue; }
      const key = `post-studio:${p.id.slice(0, 300)}`; if (one(`SELECT id FROM ${T}posts WHERE user_id=? AND import_key=?`, userId, key)) { known++; continue; }
      const name = typeof p.asset === 'string' && p.asset ? p.asset.replace(/^.*[/\\]/, '') : '', m = name ? describe(folder + name) : null; if (name && !m) noFile++;
      const link = /https:\/\/(?:(?:www\.)?youtube\.com\/(?:shorts\/|watch\?v=)|youtu\.be\/|x\.com\/[^/\s]+\/status\/)[\w-]+/.exec(String(p.notes ?? ''))?.[0] ?? null, out = p.status === 'Published' && link;
      const id = randomUUID(), t = now(); let d = null, h = null; try { d = p.date ? day(p.date) : null; } catch { d = null; } try { h = p.time ? time(p.time) : null; } catch { h = null; }
      run(`INSERT INTO ${T}posts (id,user_id,account_id,title,body,format,media,media_key,day,time,zone,status,problem,problem_kind,link,published_at,topic,note,source,import_key,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, userId, accountFor(names[p.platform], p.account.slice(0, 120)), String(p.title ?? '').slice(0, 300), String(p.body ?? '').slice(0, 65000), m ? (m.type.startsWith('video/') ? 'short-video' : 'image') : p.format === 'Link' ? 'link' : 'text', JSON.stringify(m ? [m] : []), m?.sha256 ?? '', d, h, z,
        out ? 'published' : p.status === 'Published' ? 'problem' : state[p.status] ?? 'draft', p.status === 'Published' && !out ? 'It was marked as published, but the link is missing.' : name && !m ? 'The film was not found.' : '', p.status === 'Published' && !out ? 'unsure' : '', link, out ? t : null, String(p.pillar ?? '').slice(0, 200), String(p.notes ?? '').slice(0, 8000), String(p.source ?? '').slice(0, 2000), key, t, t);
      added++;
    }
    for (const [list, body, src] of [[data.notes, n => n.note, () => ''], [data.trends, n => `${n.tag ?? ''} ${n.angle ?? ''}`.trim(), n => n.url ?? '']]) for (const n of Array.isArray(list) ? list : []) {
      const b = body(n), key = `post-studio:${n?.id}`; if (typeof b !== 'string' || !b || one(`SELECT id FROM ${T}notes WHERE user_id=? AND import_key=?`, userId, key)) continue;
      const a = [...ids].find(([k]) => k.endsWith(':' + n.account))?.[1] ?? null; run(`INSERT INTO ${T}notes (id,user_id,account_id,body,source,import_key,created_at) VALUES (?,?,?,?,?,?,?)`, randomUUID(), userId, a, b.slice(0, 8000), String(src(n)).slice(0, 2000), key, now());
    }
    return { added, known, skipped, noFile };
  }
  /** Approved posts whose time has come. Each is told once. */
  function due() {
    const list = accounts().filter(a => !a.paused && !a.signedOut), out = [];
    for (const r of rows(`AND status='approved' AND reminded_at IS NULL AND day IS NOT NULL AND day>=?`, new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10))) {
      const a = list.find(x => x.id === r.account_id); if (!a || !r.time) continue;
      const here = new Intl.DateTimeFormat('sv-SE', { timeZone: r.zone, dateStyle: 'short', timeStyle: 'short' }).format(new Date());
      if (`${r.day} ${r.time}` <= here) out.push({ post: postOut(r), account: a, platform: platform(a.platform).name });
    }
    return out;
  }
  const look = id => { ON_SCREEN.set(userId, { id: raw(id).id, at: Date.now() }); return { ok: true }; };
  const onScreen = () => { const s = ON_SCREEN.get(userId); if (!s || Date.now() - s.at > LOOKS_FOR) return null; const r = one(`SELECT id,title,revision FROM ${T}posts WHERE user_id=? AND id=? AND removed_at IS NULL`, userId, s.id); return r ? { ...r } : null; };
  const reminded = id => run(`UPDATE ${T}posts SET reminded_at=? WHERE user_id=? AND id=?`, now(), userId, String(id));
  return { look, onScreen, platforms, savePlatform, removePlatform, gonePlatforms, signedOut, twinsOf, reschedule, checkLink, tidyLook, tidy, backup, restore, restoreLook, importLook, due, reminded, accounts, account, saveAccount, removeAccount, calendar, post, savePost, removePost, askReview, approve, takeBack, handoff, result, history, needsYou, freeSlots, notes, saveNote, removeNote, settings, saveSettings, setPoster, posters, mediaItem, importPostStudio };
}
