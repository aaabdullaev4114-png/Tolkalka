import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    port: 5173,
    // In dev the game server runs on :3001; forward WebSocket traffic to it.
    proxy: { '/ws': { target: 'ws://localhost:3001', ws: true } },
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    chunkSizeWarningLimit: 1200,
  },
  plugins: [
    {
      // Yandex SDK only exists on Yandex hosting. In dev serve an empty script to avoid console errors.
      name: 'stub-yandex-sdk-in-dev',
      configureServer(server) {
        server.middlewares.use('/sdk.js', (req, res) => {
          res.setHeader('Content-Type', 'application/javascript');
          res.end('/* dev: no Yandex SDK */');
        });
      },
    },
  ],
});
