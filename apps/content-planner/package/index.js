import { fileURLToPath } from 'node:url';
import { registerPlannerRoutes } from './src/routes.js';
import { plannerTools } from './src/tools.js';
import { plannerHome } from './src/own-files.js';
import { remindDue } from './src/reminders.js';
export default {
  id: 'content-planner', name: 'Content Planner', version: '0.1.0',
  async register(api) {
    await api.runMigrations([fileURLToPath(new URL('./migrations/001_planner.sql', import.meta.url))]);
    const home = plannerHome();
    api.registerRoutes(async scope => registerPlannerRoutes(scope, () => scope.db ?? scope.server?.db, home));
    for (const tool of plannerTools(home, () => api.db)) api.registerTool(tool);
    api.registerCronJob('* * * * *', () => remindDue(api.db, home, card => api.notifications.card(card)), 'due-posts');
    api.log('info', 'Content Planner is ready');
  },
};
