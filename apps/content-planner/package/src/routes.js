/** The page talks to these; every rule is in planner.js. */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createPlanner, PlannerError } from './planner.js';
import { readChunk } from './media.js';
import { plannerTools } from './tools.js';
import { startUpload, addPart, endFilm, readBackup, dropUpload } from './own-files.js';
export const postStudioFile = () => path.join(os.homedir(), 'Library', 'Application Support', 'Post Studio', 'State.json');
const tidied = new Map();
export function registerPlannerRoutes(scope, db, home) {
  const answer = fn => async (request, reply) => {
    if (typeof request.authUserId !== 'string' || !request.authUserId) return reply.code(401).send({ error: 'Sign in first.', code: 'authentication_required' });
    try { return await fn(createPlanner(db(), request.authUserId, 'owner', home), request.body ?? {}, request.authUserId); }
    catch (e) { if (e instanceof PlannerError) return reply.code(e.status).send({ error: e.message, code: e.code }); throw e; }
  };
  const post = (name, fn, options = {}) => scope.post(name, options, answer(fn));
  // Once a day, when the owner opens the planner and only if tidying is on.
  const daily = (p, user) => { const d = new Date().toISOString().slice(0, 10); if (tidied.get(user) === d) return; tidied.set(user, d); try { p.tidy(); } catch { /* tomorrow again */ } };
  scope.get('/state', answer((p, _b, user) => (daily(p, user), { platforms: p.platforms(), gonePlatforms: p.gonePlatforms(), accounts: p.accounts(), settings: p.settings(), notes: p.notes(), needs: p.needsYou().count, importReady: fs.existsSync(postStudioFile()) })));
  post('/post', (p, b) => ({ post: p.post(b.id) }));
  post('/look', (p, b) => p.look(b.id));
  post('/twins', (p, b) => p.twinsOf(b));
  post('/check-link', (p, b) => p.checkLink(b));
  post('/reschedule', (p, b) => ({ post: p.reschedule(b) }));
  post('/calendar', (p, b) => p.calendar(b));
  post('/needs', p => p.needsYou());
  post('/save-post', (p, b) => p.savePost(b), { bodyLimit: 1024 * 1024 });
  post('/remove-post', (p, b) => p.removePost(b.id, b.removed !== false));
  post('/ask-review', (p, b) => ({ post: p.askReview(b.id) }));
  post('/approve', (p, b) => ({ post: p.approve(b.id, b.revision) }));
  post('/take-back', (p, b) => ({ post: p.takeBack(b.id) }));
  post('/handoff', (p, b) => p.handoff(b.id));
  post('/result', (p, b) => ({ post: p.result(b) }));
  post('/history', (p, b) => ({ events: p.history(b.id) }));
  post('/save-account', (p, b) => ({ account: p.saveAccount(b) }));
  post('/remove-account', (p, b) => p.removeAccount(b.id, b.removed !== false));
  post('/save-platform', (p, b) => ({ platform: p.savePlatform(b) }));
  post('/remove-platform', (p, b) => p.removePlatform(b.id, b.removed !== false));
  post('/signed-out', (p, b) => ({ account: p.signedOut(b.id) }));
  post('/save-note', (p, b) => p.saveNote(b));
  post('/remove-note', (p, b) => p.removeNote(b.id, b.removed !== false));
  post('/save-settings', (p, b) => ({ settings: p.saveSettings(b) }));
  post('/free-times', (p, b) => p.freeSlots(b));
  post('/posters', (p, b) => ({ posters: p.posters(b.ids) }));
  post('/save-poster', (p, b) => p.setPoster(b.id, b.data, b.seconds));
  post('/media', (p, b) => readChunk(p.mediaItem(b.id, b.index ?? 0), b.part));
  // The planner's own copies arrive in pieces.
  post('/upload-start', (p, b, user) => startUpload(home, user, b));
  post('/upload-part', (p, b, user) => addPart(user, b), { bodyLimit: 2 * 1024 * 1024 });
  post('/upload-film', (p, b, user) => endFilm(home, user, b.id));
  post('/upload-drop', (p, b, user) => dropUpload(user, b.id));
  post('/tidy-look', (p, b) => p.tidyLook(b.days));
  post('/tidy', p => p.tidy());
  post('/backup', (p, b) => p.backup(b));
  post('/restore-look', (p, b, user) => p.restoreLook(readBackup(user, b.id)));
  post('/restore', (p, b, user) => { const r = p.restore(readBackup(user, b.id)); dropUpload(user, b.id); return r; });
  // Coding apps on this computer (Claude Code, Codex) reach the agents' tools here, as an agent and never as the owner.
  const tools = new Map(plannerTools(home, db).map(t => [t.name, t]));
  post('/tool', async (_p, b, user) => {
    const tool = typeof b.tool === 'string' ? tools.get(b.tool) : undefined; if (!tool) throw new PlannerError('not_found', 'The planner has no such tool.', 404);
    const r = await tool.execute(b.args, { userId: user, accessOwnerId: user, agentId: 'coding-app' }), text = r.content[0].text;
    return r.is_error ? { ok: false, code: r.error, message: text.replace(`${r.error}: `, '') } : { ok: true, result: JSON.parse(text) };
  }, { bodyLimit: 1024 * 1024 });
  // Only this one file of the older planner is read; the page never names a file here.
  post('/import-look', p => p.importLook(postStudioFile()));
  post('/import', (p, b) => p.importPostStudio(postStudioFile(), b.zone));
}
