import { defineConfig } from 'vite';

export default defineConfig({
  base: '/molecule-viewer/',
  server: {
    port: 8791,
    strictPort: true,
  },
});
