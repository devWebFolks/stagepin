import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The extension is built and published together with the dashboard, so this is the newest one.
const extension = JSON.parse(readFileSync(new URL('../extension/package.json', import.meta.url), 'utf8')) as { version: string };

// DASHBOARD_BASE is the path GitHub Pages serves the dashboard from, e.g. /stagepin/.
export default defineConfig({
  base: process.env.DASHBOARD_BASE ?? '/',
  plugins: [react(), tailwindcss()],
  define: { __EXTENSION_VERSION__: JSON.stringify(extension.version) },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
});
