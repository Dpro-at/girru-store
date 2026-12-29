/** The page talks to these; every rule is in planner.js. */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createPlanner, PlannerError } from './planner.js';
import { readChunk } from './media.js';
export const postStudioFile = () => path.join(os.homedir(), 'Library', 'Application Support', 'Post Studio', 'State.json');
export function registerPlannerRoutes(scope, db) {
  const answer = fn => async (request, reply) => {
    if (typeof request.authUserId !== 'string' || !request.authUserId) return reply.code(401).send({ error: 'Sign in first.', code: 'authentication_required' });
    try { return await fn(createPlanner(db(), request.authUserId, 'owner'), request.body ?? {}, request); }
    catch (e) { if (e instanceof PlannerError) return reply.code(e.status).send({ error: e.message, code: e.code }); throw e; }
  };
  const post = (name, fn) => scope.post(name, answer(fn));
  scope.get('/state', answer(p => ({ platforms: p.platforms(), accounts: p.accounts(), settings: p.settings(), notes: p.notes(), needs: p.needsYou().count, importReady: fs.existsSync(postStudioFile()) })));
  post('/calendar', (p, b) => p.calendar(b));
  post('/needs', p => p.needsYou());
  post('/save-post', (p, b) => p.savePost(b));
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
  post('/save-note', (p, b) => p.saveNote(b));
  post('/remove-note', (p, b) => p.removeNote(b.id, b.removed !== false));
  post('/save-settings', (p, b) => ({ settings: p.saveSettings(b) }));
  post('/free-times', (p, b) => p.freeSlots(b));
  post('/posters', (p, b) => ({ posters: p.posters(b.ids) }));
  post('/save-poster', (p, b) => p.setPoster(b.id, b.data));
  post('/media', (p, b) => readChunk(p.mediaItem(b.id, b.index ?? 0), b.part));
  // Only this one file of the older planner is read; the page never names a file here.
  post('/import', p => p.importPostStudio(postStudioFile()));
}
