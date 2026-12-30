/**
 * What happened, told once: one side card and one message from the main agent in the owner's chat with it.
 * Posts that wait, work in progress, posted, needs the owner, and the time of an approved post.
 * It never approves and never posts; a click opens the message, the yes is given on the post itself.
 */
import fs from 'node:fs';
import { createPlanner } from './planner.js';
const T = 'app_content_planner__', MINUTE = 60_000, RECENT = 2 * 864e5, SETTLE = 2 * MINUTE, WORKING = 10 * MINUTE;
const working = new Map(), cards = new Map();
/** An agent says how far it is with a batch; the next look tells the owner. */
export function setProgress(userId, done, total, now = Date.now()) { working.set(userId, { done, total, at: now }); }
const names = list => list.slice(0, 3).map(p => p.title || p.body.slice(0, 60)).filter(Boolean).join(', ').slice(0, 280);

export async function tellNews(db, home, notes, now = Date.now()) {
  let said = 0;
  const since = new Date(now - RECENT).toISOString();
  for (const { user_id: userId } of db.prepare(`SELECT DISTINCT user_id FROM ${T}accounts`).all()) {
    const planner = createPlanner(db, userId, 'planner', home), accounts = new Map(planner.accounts().map(a => [a.id, a]));
    const known = (kind, item) => !!db.prepare(`SELECT 1 FROM ${T}told WHERE user_id=? AND kind=? AND item=?`).get(userId, kind, item);
    const mark = (kind, item) => db.prepare(`INSERT OR IGNORE INTO ${T}told (user_id,kind,item,at) VALUES (?,?,?,?)`).run(userId, kind, item, new Date(now).toISOString());
    const events = db.prepare(`SELECT e.post_id AS id,e.action,e.revision,e.at,p.status,p.revision AS now_revision FROM ${T}events e JOIN ${T}posts p ON p.id=e.post_id AND p.user_id=e.user_id WHERE e.user_id=? AND e.actor LIKE 'agent%' AND e.at>=? AND p.removed_at IS NULL AND e.action IN ('review_asked','published','problem','unsure','stopped','signed_out') ORDER BY e.at`).all(userId, since);
    /** `items`: [kind of memory, id]. The message goes first, so the card can open it. */
    const say = async (code, posts, card, { key, count = posts.length, total, items = [], detail = '' } = {}) => {
      const about = posts.slice(0, 60).map(p => `${p.id} "${(p.title || p.body).replace(/\s+/g, ' ').slice(0, 60)}"`).join('; ').slice(0, 1700);
      let chat = null;
      if (notes.chatNews && code !== 'working') { const told = await notes.chatNews({ userId, code, posts: posts.slice(0, 60).map(p => p.id), count, ...(total ? { total } : {}), ...(key ? { key } : {}), detail: `Content Planner news: ${code}. ${detail}${about ? ` Posts: ${about}.` : ''} Change them with the planner tools when the owner asks; only the owner approves.` });
        // The owner wrote "stop" there, or a reply runs: kept, and told later.
        if (told.quiet) return null;
        chat = told.conversationId; }
      const open = chat ? { place: 'chat', id: chat } : { place: 'content-planner', ...(posts[0] ? { id: posts[0].id } : {}) };
      const made = await notes.card({ userId, kind: 'info', ...card, title: card.title.slice(0, 120), payload: { ...(card.payload ?? {}), open } });
      for (const [kind, item] of items) mark(kind, item);
      said++; return made?.id ?? true;
    };
    // Waits for the owner: one card and one message for all of them, once the agent has stopped adding.
    const asked = new Map(events.filter(e => e.action === 'review_asked' && e.status === 'needs_review' && e.revision === e.now_revision).map(e => [e.id, e]));
    const w = working.get(userId), busy = !!w && w.done < w.total && now - w.at < WORKING;
    if (busy) {
      if (w.told !== w.done) {
        if (await say('working', [], { kind: 'progress', title: `${w.done} of ${w.total} posts are ready`, body: 'Content Planner', groupKey: 'planner-posts', payload: { progress: { value: Math.round(w.done / w.total * 100) } } }, { key: 'posts', count: w.done, total: w.total })) w.told = w.done;
      }
    } else {
      const fresh = [...asked.values()].filter(e => !known('ready', `${e.id}:${e.revision}`)), newest = Math.max(0, ...[...asked.values()].map(e => Date.parse(e.at)));
      if (fresh.length && now - newest >= SETTLE) {
        const posts = [...asked.keys()].map(id => planner.post(id)).sort((a, b) => `${a.day ?? '9'} ${a.time ?? ''}`.localeCompare(`${b.day ?? '9'} ${b.time ?? ''}`));
        const card = await say('ready', posts, { title: posts.length === 1 ? 'A post waits for you' : `${posts.length} posts wait for you`, body: names(posts), groupKey: 'planner-posts' }, { key: 'posts', items: fresh.map(e => ['ready', `${e.id}:${e.revision}`]) });
        if (typeof card === 'string') cards.set(userId, card); working.delete(userId);
      } else if (w && !fresh.length && w.told !== undefined) working.delete(userId);
      // Nothing waits any more: the card has nothing to say.
      if (!asked.size && cards.has(userId)) { const id = cards.get(userId); cards.delete(userId); await notes.updateCard?.(userId, id, { withdraw: true }).catch(() => {}); }
    }
    const last = new Map(events.map(e => [e.id, e]));
    const posted = [...last.values()].filter(e => e.action === 'published' && e.status === 'published' && !known('posted', e.id));
    if (posted.length) { const posts = posted.map(e => planner.post(e.id)); await say('posted', posts, { title: posts.length === 1 ? 'Posted' : `${posts.length} posts are out`, body: names(posts), groupKey: 'planner-posted' }, { items: posted.map(e => ['posted', e.id]) }); }
    // Needs the owner: signed out (once for the account), stopped or unsure, or the file of a post for today or tomorrow is gone.
    const items = [], needs = new Map(), need = (kind, item, post, why) => { if (known(kind, item)) return; items.push([kind, item]); if (!needs.has(post.id)) needs.set(post.id, { post, why }); };
    for (const e of last.values()) {
      const post = planner.post(e.id), a = accounts.get(post.account);
      if (e.action === 'signed_out' && a?.signedOut) need('signin', `${a.id}:${e.at}`, post, `${a.name} is signed out`);
      else if (['problem', 'unsure', 'stopped'].includes(e.action) && e.status === 'problem') need('problem', `${e.id}:${e.at}`, post, post.problem);
    }
    const soon = new Date(now + 864e5).toISOString().slice(0, 10), today = new Date(now - 864e5).toISOString().slice(0, 10);
    for (const post of planner.calendar({ status: 'approved', from: today, to: soon, limit: 200 }).posts) if (!accounts.get(post.account)?.paused && post.media.some(m => !m.tidied && !fs.existsSync(m.path))) need('file', `${post.id}:${post.revision}`, post, 'its file is not there any more');
    if (needs.size) { const l = [...needs.values()]; await say('needs', l.map(x => x.post), { title: 'Content Planner needs you', body: l.slice(0, 3).map(x => `${x.post.title || x.post.body.slice(0, 40)}: ${x.why}`).join(' · ').slice(0, 300), groupKey: 'planner-needs' }, { items, detail: l.slice(0, 10).map(x => `${x.post.id}: ${x.why}`).join('; ').slice(0, 600) }); }
    // The time of approved posts has come.
    const due = planner.due();
    if (due.length) {
      const [{ post, account, platform }] = due;
      const told = await say('due', due.map(d => d.post), due.length === 1 ? { title: `${post.time} · ${post.title || post.body.slice(0, 60) || platform}`, body: `${account.name} on ${platform}. You approved it; you post it by hand. Text and file are ready.`.slice(0, 300), groupKey: `planner-${post.id}`.slice(0, 64) }
        : { title: `Time to post: ${due.length} posts`, body: names(due.map(d => d.post)), groupKey: 'planner-due' });
      if (told) for (const d of due) planner.reminded(d.post.id);
    }
  }
  return said;
}
