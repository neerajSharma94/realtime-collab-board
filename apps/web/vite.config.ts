import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig } from 'vite';
import { STATIC_ROUTES } from './src/demo/ids';

const api = process.env.CORKLOOM_API ?? 'http://localhost:8300';
const proxy = {
  '/api': { target: api, changeOrigin: false },
  '/ws': { target: api.replace(/^http/, 'ws'), ws: true },
};

/**
 * `VITE_DEMO=1` builds the static GitHub Pages demo: served under the repo's
 * base path, with an in-browser backend (src/demo) instead of the API.
 */
const demo = process.env.VITE_DEMO === '1';

/** Demo build: copy index.html to the seeded routes so GitHub Pages answers deep links with a 200. */
function staticRoutes(): Plugin {
  return {
    name: 'corkloom-demo-static-routes',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) return;
      const html = readFileSync(join(dir, 'index.html'), 'utf8');
      for (const route of STATIC_ROUTES) {
        const file = join(dir, `${route}.html`);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html);
      }
    },
  };
}

export default defineConfig({
  base: demo ? '/realtime-collab-board/' : '/',
  plugins: [react(), tailwindcss(), ...(demo ? [staticRoutes()] : [])],
  server: {
    port: 3300,
    strictPort: true,
    proxy: demo ? undefined : proxy,
  },
  preview: {
    port: demo ? 3301 : 3300,
    strictPort: true,
    proxy: demo ? undefined : proxy,
  },
  build: {
    outDir: demo ? 'dist-demo' : 'dist',
    sourcemap: !demo,
    chunkSizeWarningLimit: 900,
  },
});
