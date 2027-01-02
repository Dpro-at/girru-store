import { fileURLToPath } from 'node:url';
import { registerPlannerRoutes } from './src/routes.js';
import { plannerTools } from './src/tools.js';
import { plannerHome } from './src/own-files.js';
import { tellNews } from './src/news.js';
export default {
  id: 'content-planner', name: 'Content Planner', version: '0.1.3',
  async register(api) {
    await api.runMigrations([fileURLToPath(new URL('./migrations/001_planner.sql', import.meta.url)), fileURLToPath(new URL('./migrations/002_told.sql', import.meta.url)), fileURLToPath(new URL('./migrations/003_browser.sql', import.meta.url))]);
    const home = plannerHome();
    api.registerRoutes(async scope => registerPlannerRoutes(scope, () => scope.db ?? scope.server?.db, home));
    for (const tool of plannerTools(home, () => api.db)) api.registerTool(tool);
    // One look at a time; an older Girru without chat news still shows the cards.
    let looking = false;
    api.registerCronJob('* * * * *', async () => { if (looking) return; looking = true; try { await tellNews(api.db, home, api.notifications); } finally { looking = false; } }, 'due-posts');
    api.log('info', 'Content Planner is ready');
  },
};
