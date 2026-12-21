// Build variant for portals that host the files on a CDN (CrazyGames): one classic script, no ES-module/CORS requirements.
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist-cg', target: 'es2020', chunkSizeWarningLimit: 1500, modulePreload: false,
    rollupOptions: { output: { format: 'iife', inlineDynamicImports: true } },
  },
});
