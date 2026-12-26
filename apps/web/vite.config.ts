import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const root = dirname(fileURLToPath(import.meta.url));
const fallbackSiteUrl = 'https://153-51-190-90.sslip.io';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  const rawBase = process.env.VITE_BASE_PATH ?? env.VITE_BASE_PATH ?? (mode === 'production' ? '/' : '/');
  const dataSource = process.env.VITE_DATA_SOURCE ?? env.VITE_DATA_SOURCE ?? (mode === 'production' ? 'api' : 'api');
  const base = rawBase === '.' || rawBase === './' ? './' : rawBase.endsWith('/') ? rawBase : rawBase + '/';
  const siteUrl = (process.env.PUBLIC_SITE_URL?.trim() || env.PUBLIC_SITE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() || env.APP_ORIGIN?.trim() || fallbackSiteUrl).replace(/\\/+$/, '');
  const parsedSite = new URL(siteUrl);
  if (parsedSite.protocol !== 'https:' && parsedSite.hostname !== 'localhost') {
    throw new Error('PUBLIC_SITE_URL must use HTTPS outside local development');
  }
  const siteOrigin = parsedSite.origin;
  const siteBase = parsedSite.pathname.replace(/\\/+$/, '');
  const indexing = (process.env.SEO_INDEXING ?? env.SEO_INDEXING ?? 'false').toLowerCase() === 'true';
  const robotsMeta = indexing ? 'index, follow, max-image-preview:large' : 'noindex, nofollow';

  return {
    root, base, publicDir: resolve(root, 'public'),
    define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify(dataSource) },
    plugins: [
      react(),
      {
        name: 'spk-safe-seo',
        transformIndexHtml(html) {
          const canonical = siteOrigin + siteBase + '/';
          return html
            .replaceAll('__PUBLIC_SITE_URL__', siteOrigin + siteBase)
            .replace(/(<meta name="robots" content=")[^"]*(")/, '$1' + robotsMeta + '$2')
            .replace(/(<link rel="canonical" href=")[^"]*(")/, '$1' + canonical + '$2')
            .replace(/(<meta property="og:url" content=")[^"]*(")/, '$1' + canonical + '$2')
            .replace(/(<meta property="og:image" content=")[^"]*(")/, '$1' + siteOrigin + siteBase + '/og-cover.svg$2')
            .replace(/(<meta name="twitter:image" content=")[^"]*(")/, '$1' + siteOrigin + siteBase + '/og-cover.svg$2');
        },
        async writeBundle() {
          const robots = indexing
            ? ['User-agent: *','Allow: /','Disallow: /api/','Disallow: /cabinet','Disallow: /app','Disallow: /login','Disallow: /register','Disallow: /chat','Disallow: /forum','Disallow: /accounting','Disallow: /meetings','Disallow: /voting','Disallow: /profile','Disallow: /private','Disallow: /auth','Disallow: /admin','Sitemap: ' + siteOrigin + siteBase + '/sitemap.xml',''].join('\\n')
            : 'User-agent: *\\nDisallow: /\\n';
          await writeFile(resolve(root, 'dist', 'robots.txt'), robots, 'utf8');
          const sitemap = indexing
            ? '<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\\n' +
              ['/', '/neighborhood', '/documents', '/privacy'].map(path =>
                '  <url><loc>' + siteOrigin + siteBase + (path === '/' ? '/' : path) + '</loc></url>'
              ).join('\\n') + '\\n</urlset>\\n'
            : '<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\\n';
          await writeFile(resolve(root, 'dist', 'sitemap.xml'), sitemap, 'utf8');
        },
      },
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
