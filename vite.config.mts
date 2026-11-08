import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Vite dev server. In production the static build ("dist") is served by Fastify.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: __dirname,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:9898',
      '/iptv.m3u': 'http://localhost:9898',
      '/epg.xml': 'http://localhost:9898',
      '/healthz': 'http://localhost:9898',
    },
  },
});