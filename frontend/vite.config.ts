import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:5001',
        changeOrigin: true,
      },
      // The docs page is served by the backend too, and /demo is sent on to the practice shop.
      '/demo': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:5001', changeOrigin: false },
      '/docs': { target: process.env.VITE_PROXY_TARGET || 'http://localhost:5001', changeOrigin: false },
      // The sign-in metadata apps look for at the site root (backend routes/oauth.js).
      '/.well-known': {
        target: process.env.VITE_PROXY_TARGET || 'http://localhost:5001',
        changeOrigin: true,
      },
    },
  },
});
