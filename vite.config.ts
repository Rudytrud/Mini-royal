import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  base: '/',
  build: {
    target: 'es2022',
    assetsInlineLimit: 8192,
    rollupOptions: {
      input: {
        tournament: resolve('tournament.html'),
        main: resolve('index.html'),
        play: resolve('play.html'),
        broadcast: resolve('broadcast.html'),
      },
    },
  },
});
