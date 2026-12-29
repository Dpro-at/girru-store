import { fileURLToPath } from 'node:url';
import { registerPlannerRoutes } from './src/routes.js';
import { plannerTools } from './src/tools.js';
export default {
  id: 'content-planner', name: 'Content Planner', version: '0.1.0',
  async register(api) {
    await api.runMigrations([fileURLToPath(new URL('./migrations/001_planner.sql', import.meta.url))]);
    api.registerRoutes(async scope => registerPlannerRoutes(scope, () => scope.db ?? scope.server?.db));
    for (const tool of plannerTools()) api.registerTool(tool);
    api.log('info', 'Content Planner is ready');
  },
};
