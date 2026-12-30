/** One quiet card when the time of an approved post has come. It never posts; a click opens the post. */
import { createPlanner } from './planner.js';
export async function remindDue(db, home, notify) {
  let sent = 0;
  for (const { user_id: userId } of db.prepare("SELECT DISTINCT user_id FROM app_content_planner__posts WHERE status='approved' AND removed_at IS NULL AND reminded_at IS NULL").all()) {
    const planner = createPlanner(db, userId, 'planner', home);
    for (const { post, account, platform } of planner.due()) {
      const title = `${post.time} · ${post.title || post.body.slice(0, 60) || platform}`.slice(0, 120);
      await notify({ userId, kind: 'info', title, body: `${account.name} on ${platform}. You approved it; you post it by hand. Text and file are ready.`.slice(0, 300), groupKey: `planner-${post.id}`.slice(0, 64), payload: { open: { place: 'content-planner', id: post.id } } });
      planner.reminded(post.id); sent++;
    }
  }
  return sent;
}
