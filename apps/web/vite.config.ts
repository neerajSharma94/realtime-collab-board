import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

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

export default defineConfig({
  base: demo ? '/realtime-collab-board/' : '/',
  plugins: [react(), tailwindcss()],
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
