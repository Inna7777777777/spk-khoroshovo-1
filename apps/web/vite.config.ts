import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  plugins: [react()],
  server: {
    port: 3000,
    proxy: { '/api': process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' },
  },
});
