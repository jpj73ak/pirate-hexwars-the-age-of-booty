import { defineConfig } from 'vite';

// The built site goes to ../dist, which server.py serves with --web-dir.
export default defineConfig({
  base: './',
  build: { outDir: '../dist', emptyOutDir: true, target: 'es2022', sourcemap: false },
  server: { port: 5173 },
  test: { include: ['tests/**/*.test.ts'] },
});
