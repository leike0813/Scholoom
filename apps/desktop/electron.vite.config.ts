import react from '@vitejs/plugin-react';
import { defineConfig } from 'electron-vite';
import { defaultClientConditions } from 'vite';
import { kernelBootstrap } from './kernel-bootstrap';

export default defineConfig({
  main: {
    build: {
      externalizeDeps: { exclude: ['@scholoom/protocol'] },
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
    },
  },
  preload: {
    build: {
      externalizeDeps: false,
      rollupOptions: { output: { format: 'cjs', entryFileNames: 'index.cjs' } },
    },
  },
  renderer: {
    publicDir: 'public',
    worker: { format: 'es' },
    plugins: [react(), kernelBootstrap()],
    server: { host: '127.0.0.1', cors: false },
    resolve: { conditions: ['worker', ...defaultClientConditions] },
  },
});
