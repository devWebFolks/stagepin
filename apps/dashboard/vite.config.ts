import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// DASHBOARD_BASE is the path GitHub Pages serves the dashboard from, e.g. /stagepin/.
export default defineConfig({
  base: process.env.DASHBOARD_BASE ?? '/',
  plugins: [react()],
});
