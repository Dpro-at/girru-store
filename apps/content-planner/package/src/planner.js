/** The planner itself: every rule lives here, so the page and the agents' tools cannot disagree. */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { PLATFORMS, FORMATS } from './platforms.js';
import { describeFile, PlannerError } from './media.js';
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
const STRATEGY = { about: 4000, topics: 2000, language: 100, tone: 500, daily: 20, times: 300, hashtags: 1000, rules: 4000, lesson: 4000 };

export function createPlanner(db, userId, actor = 'owner') {
  if (typeof userId !== 'string' || !userId) fail('forbidden', 'Sign in first.', 401);
  const all = (sql, ...p) => db.prepare(sql).all(...p), one = (sql, ...p) => db.prepare(sql).get(...p), run = (sql, ...p) => db.prepare(sql).run(...p);
  const defaultZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const log = (post, action, detail = '') => run(`INSERT INTO ${T}events (id,user_id,post_id,revision,actor,action,detail,at) VALUES (?,?,?,?,?,?,?,?)`, randomUUID(), userId, post.id, post.revision, actor, action, String(detail).slice(0, 2000), now());

  // --- platforms
  const platformOut = r => ({ id: r.id, name: r.name, url: r.url, composeUrl: r.compose_url || r.url, allowsProgram: r.allows_program, ruleNote: r.rule_note, ruleSource: r.rule_source, formats: parse(r.formats, {}), steps: r.steps, checkedAt: r.checked_at, byHand: true });
  function platforms() {
    let rows = all(`SELECT * FROM ${T}platforms WHERE user_id=? ORDER BY position,name`, userId);
    if (!rows.length) {
      PLATFORMS.forEach((p, i) => run(`INSERT OR IGNORE INTO ${T}platforms (id,user_id,name,url,compose_url,allows_program,rule_note,rule_source,formats,checked_at,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, p.id, userId, p.name, p.url, p.composeUrl, p.allowsProgram, p.ruleNote, p.ruleSource, JSON.stringify(p.formats), p.checkedAt, i, now()));
      rows = all(`SELECT * FROM ${T}platforms WHERE user_id=? ORDER BY position,name`, userId);
    }
    return rows.map(platformOut);
  }
  const platform = id => platforms().find(p => p.id === id) ?? fail('not_found', 'This platform is not in the list.', 404);
  function savePlatform(input) {
    only(input, ['id', 'name', 'url', 'composeUrl', 'allowsProgram', 'ruleNote', 'ruleSource', 'formats', 'steps']);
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
    let id = old?.id;
    if (!id) { id = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'platform'; const base = id; for (let n = 2; list.some(p => p.id === id); n++) id = `${base}-${n}`; }
    const touched = input.allowsProgram !== undefined || input.ruleSource !== undefined || input.formats !== undefined;
    run(`INSERT INTO ${T}platforms (id,user_id,name,url,compose_url,allows_program,rule_note,rule_source,formats,steps,checked_at,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,id) DO UPDATE SET name=excluded.name,url=excluded.url,compose_url=excluded.compose_url,allows_program=excluded.allows_program,rule_note=excluded.rule_note,rule_source=excluded.rule_source,formats=excluded.formats,steps=excluded.steps,checked_at=excluded.checked_at,updated_at=excluded.updated_at`,
      id, userId, name, url, web(input.composeUrl ?? old?.composeUrl ?? url, 'posting page') || url, allows, text(input.ruleNote ?? old?.ruleNote ?? '', 'note', 2000), source, JSON.stringify(formats), text(input.steps ?? old?.steps ?? '', 'steps', 8000), touched ? now().slice(0, 10) : old?.checkedAt ?? null, old ? list.findIndex(p => p.id === id) : list.length, now());
    return platform(id);
  }

  // --- accounts
  const accountOut = r => ({ id: r.id, platform: r.platform_id, type: r.type, name: r.name, handle: r.handle, url: r.url, checkedAt: r.checked_at, strategy: parse(r.strategy, {}) });
  const accounts = () => all(`SELECT * FROM ${T}accounts WHERE user_id=? AND removed_at IS NULL ORDER BY position,name`, userId).map(accountOut);
  const account = id => { const r = one(`SELECT * FROM ${T}accounts WHERE user_id=? AND id=? AND removed_at IS NULL`, userId, String(id)); return r ? accountOut(r) : fail('not_found', 'This account is not in the planner.', 404); };
  function strategyOf(input, old = {}) {
    only(input, Object.keys(STRATEGY)); const out = { ...old };
    for (const [k, v] of Object.entries(input)) out[k] = text(String(v), k, STRATEGY[k]);
    return out;
  }
  function saveAccount(input) {
    only(input, ['id', 'platform', 'type', 'name', 'handle', 'url', 'checked', 'strategy']);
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
    if (moved) for (const post of rows(`AND account_id=? AND status='approved'`, id)) withdraw(post, 'The account changed.');
    return account(id);
  }
  function removeAccount(id, removed = true) {
    const r = one(`SELECT id FROM ${T}accounts WHERE user_id=? AND id=?`, userId, String(id)); if (!r) fail('not_found', 'This account is not in the planner.', 404);
    run(`UPDATE ${T}accounts SET removed_at=? WHERE user_id=? AND id=?`, removed ? now() : null, userId, r.id); return { ok: true };
  }

  // --- posts
  const rows = (where, ...p) => all(`SELECT * FROM ${T}posts WHERE user_id=? AND removed_at IS NULL ${where}`, userId, ...p);
  const raw = id => one(`SELECT * FROM ${T}posts WHERE user_id=? AND id=? AND removed_at IS NULL`, userId, String(id)) ?? fail('not_found', 'This post is not there any more.', 404);
  const postOut = r => ({ id: r.id, account: r.account_id, title: r.title, body: r.body, format: r.format, media: parse(r.media, []).map(({ name, type, size, path }) => ({ name, type, size, path })), day: r.day, time: r.time, zone: r.zone, status: r.status, revision: r.revision, approvedAt: r.approved_at, link: r.link, publishedAt: r.published_at, problem: r.problem, note: r.note, source: r.source, hasPoster: !!r.poster });
  const post = id => postOut(raw(id));
  const withdraw = (r, why) => { run(`UPDATE ${T}posts SET status='needs_review',approved_revision=NULL,approved_at=NULL,updated_at=? WHERE user_id=? AND id=?`, now(), userId, r.id); log(r, 'approval_withdrawn', why); };
  /** The same film or text on the same account. Told quietly; the owner decides. */
  function twins(r) {
    return rows(`AND id<>? AND account_id=?`, r.id, r.account_id).filter(x => (r.media_key && x.media_key === r.media_key) || (same(r.body).length > 20 && same(x.body) === same(r.body))).slice(0, 5).map(x => ({ id: x.id, title: x.title, day: x.day, time: x.time, status: x.status }));
  }
  function calendar(q = {}) {
    only(q, ['from', 'to', 'account', 'status', 'format', 'search', 'unplanned', 'limit']);
    const w = [], p = [];
    if (q.unplanned) w.push('AND day IS NULL'); else { if (q.from) { w.push('AND day>=?'); p.push(day(q.from)); } if (q.to) { w.push('AND day<=?'); p.push(day(q.to)); } }
    if (q.account) { w.push('AND account_id=?'); p.push(String(q.account)); }
    if (q.status) { if (!STATUSES.includes(q.status)) fail('invalid_input', 'Unknown state.'); w.push('AND status=?'); p.push(q.status); }
    if (q.format) { w.push('AND format=?'); p.push(String(q.format)); }
    if (q.search) { const s = '%' + text(q.search, 'search', 200).replace(/[\\%_]/g, '\\$&') + '%'; w.push(`AND (title LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')`); p.push(s, s); }
    const limit = Math.min(1000, Math.max(1, Number(q.limit) || 500));
    const found = rows(`${w.join(' ')} ORDER BY day IS NULL,day,time,created_at LIMIT ${limit + 1}`, ...p);
    return { posts: found.slice(0, limit).map(postOut), more: found.length > limit };
  }
  function savePost(input) {
    only(input, ['id', 'account', 'title', 'body', 'format', 'files', 'day', 'time', 'zone', 'note', 'source', 'revision']);
    const old = input.id ? raw(input.id) : null;
    if (old && input.revision !== undefined && input.revision !== old.revision) fail('changed', 'Somebody changed this post in the meantime. Open it again.', 409);
    if (old?.status === 'published') { if (Object.keys(input).some(k => !['id', 'note', 'source', 'revision'].includes(k))) fail('published', 'This post is out. Duplicate it to write a new one.', 409); }
    const a = account(input.account ?? old?.account_id), media = input.files === undefined ? parse(old?.media ?? '[]', []) : (Array.isArray(input.files) && input.files.length <= 10 ? input.files : fail('invalid_input', 'Add up to 10 files.')).map(describeFile);
    const video = media[0]?.type.startsWith('video/');
    const format = input.format ?? (input.files === undefined ? old?.format : null) ?? (media.length > 1 ? 'carousel' : video ? 'short-video' : media.length ? 'image' : 'text'); if (!FORMATS.includes(format)) fail('invalid_input', 'Unknown format.');
    const n = {
      account_id: a.id, title: text(input.title ?? old?.title ?? '', 'title', 300), body: text(input.body ?? old?.body ?? '', 'text', 65000), format, media: JSON.stringify(media), media_key: media.map(m => m.sha256).join(','),
      day: input.day === undefined ? old?.day ?? null : input.day === null || input.day === '' ? null : day(input.day), time: input.time === undefined ? old?.time ?? null : input.time === null || input.time === '' ? null : time(input.time),
      zone: input.zone === undefined ? old?.zone ?? settings().zone : zone(input.zone), note: text(input.note ?? old?.note ?? '', 'note', 8000), source: text(input.source ?? old?.source ?? '', 'source', 2000),
    };
    if (!n.title.trim() && !n.body.trim() && !media.length) fail('invalid_input', 'Write a text or add a film.');
    // Only what goes out counts: a note or a source never takes the yes back.
    const goes = ['account_id', 'title', 'body', 'format', 'media_key', 'day', 'time', 'zone'], changed = !old || goes.some(k => (old[k] ?? null) !== (n[k] ?? null));
    if (old?.status === 'scheduled' && changed) fail('scheduled', 'It is already scheduled on the platform. Change it there first, then set it back here.', 409);
    const id = old?.id ?? randomUUID(), revision = (old?.revision ?? 0) + (changed ? 1 : 0), status = !old ? 'draft' : changed && ['approved', 'problem'].includes(old.status) ? 'needs_review' : old.status;
    const poster = old && old.media_key === n.media_key ? old.poster : null, keep = changed ? null : old.approved_revision;
    if (old) run(`UPDATE ${T}posts SET account_id=?,title=?,body=?,format=?,media=?,media_key=?,day=?,time=?,zone=?,note=?,source=?,revision=?,status=?,approved_revision=?,approved_at=?,problem=?,poster=?,updated_at=? WHERE user_id=? AND id=?`, n.account_id, n.title, n.body, n.format, n.media, n.media_key, n.day, n.time, n.zone, n.note, n.source, revision, status, keep, keep ? old.approved_at : null, changed ? '' : old.problem, poster, now(), userId, id);
    else run(`INSERT INTO ${T}posts (id,user_id,account_id,title,body,format,media,media_key,day,time,zone,note,source,revision,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, userId, n.account_id, n.title, n.body, n.format, n.media, n.media_key, n.day, n.time, n.zone, n.note, n.source, revision, status, now(), now());
    const r = raw(id); if (changed) log(r, old ? 'changed' : 'created', old?.status === 'approved' ? 'The yes was taken back.' : '');
    return { post: postOut(r), twins: twins(r) };
  }
  function removePost(id, removed = true) {
    const r = one(`SELECT * FROM ${T}posts WHERE user_id=? AND id=?`, userId, String(id)) ?? fail('not_found', 'This post is not there any more.', 404);
    run(`UPDATE ${T}posts SET removed_at=?,updated_at=? WHERE user_id=? AND id=?`, removed ? now() : null, now(), userId, r.id); log(r, removed ? 'removed' : 'restored');
    return { ok: true };
  }
  function askReview(id) { const r = raw(id); if (!['draft', 'needs_review', 'problem'].includes(r.status)) fail('wrong_state', 'This post does not need a review now.', 409); run(`UPDATE ${T}posts SET status='needs_review',problem='',updated_at=? WHERE user_id=? AND id=?`, now(), userId, r.id); log(r, 'review_asked'); return post(id); }
  /** The owner's yes for exactly this text, film, account and time. */
  function approve(id, revision) {
    const r = raw(id);
    if (revision !== r.revision) fail('changed', 'The post changed after you looked at it. Look again.', 409);
    if (!['draft', 'needs_review', 'problem'].includes(r.status)) fail('wrong_state', 'This post is already approved.', 409);
    account(r.account_id);
    if (!r.day || !r.time) fail('no_time', 'Choose a day and a time first.', 409);
    for (const m of parse(r.media, [])) if (describeFile(m.path).sha256 !== m.sha256) fail('file_changed', 'The film changed after it was added. Add it again.', 409);
    run(`UPDATE ${T}posts SET status='approved',approved_revision=?,approved_at=?,problem='',updated_at=? WHERE user_id=? AND id=?`, r.revision, now(), now(), userId, r.id); log(r, 'approved'); return post(id);
  }
  function takeBack(id) { const r = raw(id); if (!['approved', 'scheduled', 'problem'].includes(r.status)) fail('wrong_state', 'There is no yes to take back.', 409); withdraw(r, r.status === 'scheduled' ? 'It was scheduled on the platform. Check there too.' : ''); return post(id); }
  /** Everything a person needs to post it by hand. Refused before the yes. */
  function handoff(id) {
    const r = raw(id); if (!['approved', 'scheduled', 'problem'].includes(r.status) || r.approved_revision !== r.revision) fail('not_approved', 'Approve this post first.', 409);
    const a = account(r.account_id), p = platform(a.platform), f = p.formats[r.format] ?? {};
    return { post: postOut(r), account: a, platform: { id: p.id, name: p.name, allowsProgram: p.allowsProgram, ruleNote: p.ruleNote, steps: p.steps }, openUrl: p.composeUrl, canScheduleThere: f.schedule ?? 'unknown', limits: f.limits ?? '', files: parse(r.media, []).map(m => { try { return { name: m.name, path: m.path, ready: describeFile(m.path).sha256 === m.sha256 }; } catch { return { name: m.name, path: m.path, ready: false }; } }), byHand: true, checkFirst: `Post only as ${a.name} ${a.handle}`.trim(), twins: twins(r) };
  }
  /** What really happened on the platform. "Published" needs the real link. */
  function result(input) {
    only(input, ['id', 'result', 'link', 'detail']); const r = raw(input.id), a = account(r.account_id), p = platform(a.platform);
    if (!['scheduled', 'published', 'problem', 'unsure'].includes(input.result)) fail('invalid_input', 'Say scheduled, published, problem or unsure.');
    // A post copied from the older planner may already be out: the owner adds its link. Agents cannot.
    const older = actor === 'owner' && r.status === 'problem' && !!r.import_key && r.revision === 1 && input.result === 'published';
    if (!older && r.approved_revision !== r.revision) fail('not_approved', 'Approve this post first.', 409);
    if (r.status === 'published') fail('wrong_state', 'This post is already published.', 409);
    const detail = text(input.detail ?? '', 'detail', 1000);
    let link = r.link;
    if (input.link || input.result === 'published') {
      link = web(input.link ?? '', 'link', { empty: false });
      const allowed = [host(p.url), ...(HOSTS[p.id] ?? [])], h = host(link);
      if (!allowed.some(x => h === x || h.endsWith('.' + x)) || new URL(link).pathname.length < 2) fail('wrong_link', `This is not a link to a post on ${p.name}.`);
      const used = one(`SELECT title FROM ${T}posts WHERE user_id=? AND link=? AND id<>? AND removed_at IS NULL`, userId, link, r.id); if (used) fail('link_used', `This link already belongs to “${used.title}”.`, 409);
    }
    const status = input.result === 'unsure' ? 'problem' : input.result, problem = input.result === 'unsure' ? 'Not sure if it went out. Look at the account first.' : input.result === 'problem' ? detail || 'It did not go out.' : '';
    run(`UPDATE ${T}posts SET status=?,link=?,published_at=?,problem=?,updated_at=? WHERE user_id=? AND id=?`, status, link, input.result === 'published' ? now() : null, problem, now(), userId, r.id);
    log(r, input.result, link ? `${link} ${detail}`.trim() : detail); return post(r.id);
  }
  const history = id => { raw(id); return all(`SELECT revision,actor,action,detail,at FROM ${T}events WHERE user_id=? AND post_id=? ORDER BY at DESC LIMIT 100`, userId, String(id)); };
  function needsYou() {
    const today = localDay(settings().zone), soon = localDay(settings().zone, 7);
    const order = 'ORDER BY day,time LIMIT 100';
    const problem = rows(`AND status='problem' ${order}`), hand = rows(`AND status='approved' AND day<=? ${order}`, today), look = rows(`AND status='needs_review' AND day<=? ${order}`, soon), check = rows(`AND status='scheduled' AND day<? ${order}`, today);
    const later = one(`SELECT COUNT(*) AS n FROM ${T}posts WHERE user_id=? AND removed_at IS NULL AND status='needs_review' AND (day IS NULL OR day>?)`, userId, soon).n;
    const items = [...problem.map(r => ['problem', r]), ...check.map(r => ['check', r]), ...hand.map(r => ['hand', r]), ...look.map(r => ['review', r])].map(([why, r]) => ({ why, post: postOut(r) }));
    return { items, count: items.length, later };
  }
  /** The account's usual times that have no post yet. */
  function freeSlots(input) {
    only(input, ['account', 'from', 'days']); const a = account(input.account), from = day(input.from ?? localDay(settings().zone)), days = Math.min(92, Math.max(1, Number(input.days) || 14));
    const times = [...new Set((String(a.strategy.times ?? '').match(/([01]?\d|2[0-3]):[0-5]\d/g) ?? []).map(t => t.padStart(5, '0')))].sort(); if (!times.length) return { account: a.id, slots: [], hint: 'Write the usual times of this account first.' };
    const at = i => new Date(Date.parse(from + 'T00:00:00Z') + i * 864e5).toISOString().slice(0, 10);
    const taken = new Set(rows('AND account_id=? AND day>=? AND day<=?', a.id, from, at(days - 1)).map(r => `${r.day} ${r.time}`)), slots = [];
    for (let i = 0; i < days; i++) for (const t of times) if (!taken.has(`${at(i)} ${t}`)) slots.push({ day: at(i), time: t });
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
  const settings = () => ({ zone: defaultZone, view: 'day', ...parse(one(`SELECT value FROM ${T}settings WHERE user_id=?`, userId)?.value ?? '{}', {}) });
  function saveSettings(input) {
    only(input, ['zone', 'view']); const next = { ...settings(), ...input }; zone(next.zone); if (!['day', 'week', 'month'].includes(next.view)) fail('invalid_input', 'Unknown view.');
    run(`INSERT INTO ${T}settings (user_id,value) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET value=excluded.value`, userId, JSON.stringify(next)); return next;
  }
  function setPoster(id, data) { const r = raw(id); if (typeof data !== 'string' || data.length > 90000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(data)) fail('invalid_input', 'Not a picture.'); if (!r.media_key) fail('invalid_input', 'This post has no film.'); run(`UPDATE ${T}posts SET poster=? WHERE user_id=? AND media_key=?`, data, userId, r.media_key); return { ok: true }; }
  const posters = ids => { if (!Array.isArray(ids) || ids.length > 60) fail('invalid_input', 'Too many pictures.'); return Object.fromEntries(ids.map(id => [id, one(`SELECT poster FROM ${T}posts WHERE user_id=? AND id=?`, userId, String(id))?.poster ?? null])); };
  const mediaItem = (id, index = 0) => parse(raw(id).media, [])[index] ?? fail('not_found', 'This post has no such file.', 404);

  /** Copies the posts of the older Post Studio file. Reads only; a second run adds only what is new. */
  function importPostStudio(file) {
    let st; try { st = fs.statSync(file); } catch { fail('not_found', 'No Post Studio data on this computer.', 404); }
    if (!st.isFile() || st.size > 50e6) fail('invalid_input', 'This file cannot be read.');
    const data = parse(fs.readFileSync(file, 'utf8'), null); if (!isObject(data) || !Array.isArray(data.posts)) fail('invalid_input', 'This is not a Post Studio file.');
    const folder = file.replace(/[^/\\]+$/, 'Attachments/'), names = { YouTube: 'youtube', X: 'x', Instagram: 'instagram', Facebook: 'facebook', LinkedIn: 'linkedin', TikTok: 'tiktok' };
    platforms(); let added = 0, known = 0, skipped = 0, noFile = 0; const ids = new Map();
    const accountFor = (p, name) => {
      const key = `post-studio:${p}:${name}`; if (ids.has(key)) return ids.get(key);
      let id = one(`SELECT id FROM ${T}accounts WHERE user_id=? AND import_key=?`, userId, key)?.id;
      if (!id) { id = randomUUID(); run(`INSERT INTO ${T}accounts (id,user_id,platform_id,type,name,handle,import_key,position,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`, id, userId, p, p === 'youtube' ? 'channel' : 'profile', name, name, key, ids.size, now()); }
      ids.set(key, id); return id;
    };
    const seen = new Map(), describe = f => { if (!seen.has(f)) { try { seen.set(f, describeFile(f)); } catch { seen.set(f, null); } } return seen.get(f); };
    const z = settings().zone, state = { 'Needs review': 'needs_review', Ready: 'needs_review' };
    for (const p of data.posts) {
      if (!isObject(p) || !names[p.platform] || typeof p.id !== 'string' || typeof p.account !== 'string') { skipped++; continue; }
      const key = `post-studio:${p.id.slice(0, 300)}`; if (one(`SELECT id FROM ${T}posts WHERE user_id=? AND import_key=?`, userId, key)) { known++; continue; }
      const name = typeof p.asset === 'string' && p.asset ? p.asset.replace(/^.*[/\\]/, '') : '', m = name ? describe(folder + name) : null; if (name && !m) noFile++;
      const link = /https:\/\/(?:(?:www\.)?youtube\.com\/(?:shorts\/|watch\?v=)|youtu\.be\/|x\.com\/[^/\s]+\/status\/)[\w-]+/.exec(String(p.notes ?? ''))?.[0] ?? null, out = p.status === 'Published' && link;
      const id = randomUUID(), t = now(); let d = null, h = null; try { d = p.date ? day(p.date) : null; } catch { d = null; } try { h = p.time ? time(p.time) : null; } catch { h = null; }
      run(`INSERT INTO ${T}posts (id,user_id,account_id,title,body,format,media,media_key,day,time,zone,status,problem,link,published_at,note,source,import_key,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, userId, accountFor(names[p.platform], p.account.slice(0, 120)), String(p.title ?? '').slice(0, 300), String(p.body ?? '').slice(0, 65000), m ? (m.type.startsWith('video/') ? 'short-video' : 'image') : p.format === 'Link' ? 'link' : 'text', JSON.stringify(m ? [m] : []), m?.sha256 ?? '', d, h, z,
        out ? 'published' : p.status === 'Published' ? 'problem' : state[p.status] ?? 'draft', p.status === 'Published' && !out ? 'It was marked as published, but the link is missing.' : name && !m ? 'The film was not found.' : '', link, out ? t : null, String(p.notes ?? '').slice(0, 8000), String(p.source ?? '').slice(0, 2000), key, t, t);
      added++;
    }
    for (const [list, body, src] of [[data.notes, n => n.note, () => ''], [data.trends, n => `${n.tag ?? ''} ${n.angle ?? ''}`.trim(), n => n.url ?? '']]) for (const n of Array.isArray(list) ? list : []) {
      const b = body(n), key = `post-studio:${n?.id}`; if (typeof b !== 'string' || !b || one(`SELECT id FROM ${T}notes WHERE user_id=? AND import_key=?`, userId, key)) continue;
      const a = [...ids].find(([k]) => k.endsWith(':' + n.account))?.[1] ?? null; run(`INSERT INTO ${T}notes (id,user_id,account_id,body,source,import_key,created_at) VALUES (?,?,?,?,?,?,?)`, randomUUID(), userId, a, b.slice(0, 8000), String(src(n)).slice(0, 2000), key, now());
    }
    return { added, known, skipped, noFile };
  }
  return { platforms, savePlatform, accounts, account, saveAccount, removeAccount, calendar, post, savePost, removePost, askReview, approve, takeBack, handoff, result, history, needsYou, freeSlots, notes, saveNote, removeNote, settings, saveSettings, setPoster, posters, mediaItem, importPostStudio };
}
