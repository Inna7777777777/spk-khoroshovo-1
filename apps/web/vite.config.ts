import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const root = dirname(fileURLToPath(import.meta.url));
const githubPagesOrigin = 'https://inna7777777777.github.io/spk-khoroshovo-1';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  const rawBase = process.env.VITE_BASE_PATH ?? env.VITE_BASE_PATH ?? (mode === 'production' ? './' : '/');
  const dataSource = process.env.VITE_DATA_SOURCE ?? env.VITE_DATA_SOURCE ?? (mode === 'production' ? 'static' : 'api');
  const base = rawBase === '.' || rawBase === './' ? './' : rawBase.endsWith('/') ? rawBase : rawBase + '/';
  const siteUrl = (process.env.VITE_SITE_URL ?? env.VITE_SITE_URL ?? githubPagesOrigin).replace(/\/+$/, '');
  return {
    root, base, publicDir: resolve(root, 'public'),
    define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify(dataSource) },
    plugins: [
      react(),
      {
        name: 'spk-site-origin',
        transformIndexHtml(html) {
          return html.replaceAll(githubPagesOrigin, siteUrl);
        },
        async writeBundle() {
          for (const fileName of ['robots.txt', 'sitemap.xml']) {
            const filePath = resolve(root, 'dist', fileName);
            try {
              const source = await readFile(filePath, 'utf8');
              await writeFile(filePath, source.replaceAll(githubPagesOrigin, siteUrl), 'utf8');
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
            }
          }
        },
      },
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
