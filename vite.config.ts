import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: process.env.VITE_BASE || './',
  build: {
    outDir: 'dist',
  },
  server: {
    port: 5174,
    strictPort: true,
    watch: {
      ignored: ['**/release/**', '**/dist/**'],
    },
  },
  optimizeDeps: {
    include: [
      '@tiptap/extension-text-style',
      '@tiptap/extension-color',
      '@tiptap/extension-highlight',
      '@tiptap/extension-table',
      '@tiptap/extension-table-row',
      '@tiptap/extension-table-cell',
      '@tiptap/extension-table-header',
      '@tiptap/extension-node-range',
    ],
  },
});
