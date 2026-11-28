import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defaultClientConditions, defineConfig } from 'vite';
import { kernelBootstrap } from './kernel-bootstrap';

export default defineConfig({
  worker: { format: 'es' },
  // Markdown 的依赖提供无 DOM 的 worker 导出；开发预打包也必须采用同一条件。
  resolve: { conditions: ['worker', ...defaultClientConditions] },
  optimizeDeps: {
    include: [
      '@scholoom/editor-ui/visual',
      'unified',
      'remark-parse',
      'remark-gfm',
      'remark-math',
      'remark-rehype',
      'rehype-katex',
      'hast-util-to-jsx-runtime',
    ],
  },
  root: fileURLToPath(new URL('./src/renderer', import.meta.url)),
  plugins: [react(), kernelBootstrap()],
  server: { host: '127.0.0.1', cors: false },
});
