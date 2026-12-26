import { writeFile } from 'node:fs/promises';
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
  const fallbackSiteUrl = dataSource === 'api' ? 'https://localhost' : githubPagesOrigin;
  const configuredSiteUrl = process.env.APP_ORIGIN?.trim() || env.APP_ORIGIN?.trim() ||
    process.env.VITE_SITE_URL?.trim() || env.VITE_SITE_URL?.trim() || fallbackSiteUrl;
  const siteUrl = configuredSiteUrl.replace(/\\/+$/, '');
  const parsedSite = new URL(siteUrl);
  const siteOrigin = parsedSite.origin;
  const siteBase = siteUrl.slice(siteOrigin.length);
  const temporary = parsedSite.hostname === 'sslip.io' ||
    parsedSite.hostname.endsWith('.sslip.io') ||
    parsedSite.hostname === 'localhost' || parsedSite.hostname === '127.0.0.1';

  return {
    root,
    base,
    publicDir: resolve(root, 'public'),
    define: { 'import.meta.env.VITE_DATA_SOURCE': JSON.stringify(dataSource) },
    plugins: [
      react(),
      {
        name: 'spk-site-origin',
        transformIndexHtml(html) {
          const robots = temporary ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';
          return html
            .replaceAll(githubPagesOrigin, siteUrl)
            .replace(/(<meta name="robots" content=")[^"]*(")/, '$1' + robots + '$2');
        },
        async writeBundle() {
          const robots = temporary
            ? 'User-agent: *\nDisallow: /\n'
            : [
                'User-agent: *',
                'Disallow: /',
                'Allow: /$',
                'Allow: /neighborhood$',
                'Allow: /documents$',
                'Allow: /privacy$',
                'Allow: /assets/',
                'Allow: /images/',
                'Allow: /favicon.svg',
                'Allow: /manifest.webmanifest',
                'Allow: /og-cover.svg',
                'Disallow: /api/',
                'Disallow: /cabinet/',
                'Disallow: /admin/',
                'Disallow: /login',
                'Disallow: /register',
                'Disallow: /chat/',
                'Disallow: /forum/',
                'Disallow: /accounting/',
                'Disallow: /meetings/',
                'Disallow: /voting/',
                'Disallow: /profile/',
                'Disallow: /private/',
                'Disallow: /auth/',
                'Clean-param: utm_source&utm_medium&utm_campaign&utm_term&utm_content&utm_id&yclid&gclid&fbclid&section&refresh /',
                'Sitemap: ' + siteOrigin + siteBase + '/sitemap.xml',
                '',
              ].join('\n');
          await writeFile(resolve(root, 'dist', 'robots.txt'), robots, 'utf8');

          const sitemap = temporary
            ? '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\n'
            : '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
              ['/', '/neighborhood', '/documents', '/privacy']
                .map(path => '  <url><loc>' + siteOrigin + siteBase + (path === '/' ? '/' : path) + '</loc></url>')
                .join('\n') + '\n</urlset>\n';
          await writeFile(resolve(root, 'dist', 'sitemap.xml'), sitemap, 'utf8');
        },
      },
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
