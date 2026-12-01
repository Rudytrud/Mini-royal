import { defineConfig } from 'vite';
import { resolve } from 'path';
import { readdirSync } from 'fs';
const previews = Object.fromEntries(readdirSync('previews').filter(f => f.endsWith('.html')).map(f => [f.replace('.html',''), resolve('previews', f)]));
export default defineConfig({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  base: './', build: { target: 'es2022', assetsInlineLimit: 120000, rollupOptions: { input: { main: resolve('index.html'), broadcast: resolve('broadcast.html') } } },
});
