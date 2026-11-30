import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Relative base so the built index.html works when Electron loads it from disk (file://).
  base: './',
  server: {
    host: '0.0.0.0',
    port: 5173,
    // If 5173 is taken (another dev server, a leftover process) Vite picks the next free port and prints it.
    strictPort: false,
    // Allow the sandbox preview host and any LAN host during development.
    allowedHosts: true,
  },
  build: { outDir: 'dist', sourcemap: true, target: 'chrome120' },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
