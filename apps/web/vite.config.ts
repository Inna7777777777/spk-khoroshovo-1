import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

const root = dirname(fileURLToPath(import.meta.url));

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, '');
  const rawBase = process.env.VITE_BASE_PATH ?? env.VITE_BASE_PATH ?? (mode === 'production' ? '/' : '/');
  const dataSource = process.env.VITE_DATA_SOURCE ?? env.VITE_DATA_SOURCE ?? (mode === 'production' ? 'api' : 'api');
  const base = rawBase === '.' || rawBase === './' ? './' : rawBase.endsWith('/') ? rawBase : rawBase + '/';
  const siteUrl = (process.env.PUBLIC_ORIGIN?.trim() || env.PUBLIC_ORIGIN?.trim() ||
    process.env.PUBLIC_SITE_URL?.trim() || env.PUBLIC_SITE_URL?.trim() ||
    process.env.APP_ORIGIN?.trim() || env.APP_ORIGIN?.trim() || 'http://localhost:3000').replace(/\/+$/, '');
  const parsedSite = new URL(siteUrl);
  if (parsedSite.protocol !== 'https:' && parsedSite.hostname !== 'localhost') {
    throw new Error('PUBLIC_SITE_URL must use HTTPS outside local development');
  }
  const siteOrigin = parsedSite.origin;
  const siteBase = parsedSite.pathname.replace(/\/+$/, '');
  const indexingRequested = (process.env.VITE_ALLOW_INDEX ?? env.VITE_ALLOW_INDEX ?? 'false').toLowerCase() === 'true';
  const temporaryHost = parsedSite.hostname === 'sslip.io' || parsedSite.hostname.endsWith('.sslip.io') || ['localhost', '127.0.0.1', '0.0.0.0', '::1'].includes(parsedSite.hostname);
  const canonicalProductionOrigin = siteOrigin === 'https://spkhoroshovo1.ru' && siteBase === '';
  const indexing = indexingRequested && canonicalProductionOrigin && !temporaryHost;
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
            .replace(/(<meta property="og:image" content=")[^"]*(")/, '$1' + siteOrigin + siteBase + '/og-cover.png$2')
            .replace(/(<meta name="twitter:image" content=")[^"]*(")/, '$1' + siteOrigin + siteBase + '/og-cover.png$2');
        },
        async writeBundle() {
          const robots = indexing
            ? ['User-agent: *','Allow: /','Disallow: /api/','Disallow: /cabinet','Disallow: /app','Disallow: /login','Disallow: /register','Disallow: /chat','Disallow: /forum','Disallow: /accounting','Disallow: /meetings','Disallow: /voting','Disallow: /profile','Disallow: /private','Disallow: /auth','Disallow: /mfa','Disallow: /admin','Sitemap: ' + siteOrigin + siteBase + '/sitemap.xml',''].join('\n')
            : 'User-agent: *\nDisallow: /\n';
          await writeFile(resolve(root, 'dist', 'robots.txt'), robots, 'utf8');
          let publicDocuments: Array<Record<string, unknown>> = [];
          try {
            const snapshot = JSON.parse(await readFile(resolve(root, 'public/data/landing.json'), 'utf8')) as { documents?: unknown };
            const rawDocuments = Array.isArray(snapshot.documents) ? snapshot.documents : [];
            publicDocuments = rawDocuments.filter((item): item is Record<string, unknown> =>
              Boolean(item && typeof item === 'object' && !Array.isArray(item) &&
                (item as Record<string, unknown>).isPublic === true &&
                (item as Record<string, unknown>).published !== false &&
                (item as Record<string, unknown>).status !== 'DRAFT'));
          } catch { publicDocuments = []; }
          const documentUrls = publicDocuments.map(document => {
            const raw = typeof document.path === 'string' ? document.path.trim() : '';
            if (!raw || raw.startsWith('//') || /[?#]/.test(raw) ||
                /(?:token|secret|password|signature|credential|api[_-]?key)/i.test(raw)) return null;
            try {
              const baseUrl = siteOrigin + (siteBase ? siteBase + '/' : '/');
              let url: URL;
              if (raw.startsWith('https://')) url = new URL(raw);
              else if (raw.startsWith('/')) url = new URL(siteBase + raw, siteOrigin);
              else url = new URL(raw, baseUrl);
              const privateSegment = url.pathname.split('/').some(segment =>
                ['api','cabinet','private','profile','auth'].includes(segment.toLowerCase()));
              if (url.protocol !== 'https:' || url.origin !== siteOrigin || url.username || url.password || privateSegment) return null;
              return url.toString();
            } catch { return null; }
          }).filter((url): url is string => Boolean(url));
          // URL fragments (for example /#about) are in-page anchors, not distinct sitemap documents.
          const baseUrls = ['/', '/neighborhood', '/documents', '/privacy'].map(path =>
            siteOrigin + siteBase + (path === '/' ? '/' : path));
          const xmlEscape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const sitemapLines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            ...[...new Set([...baseUrls, ...documentUrls])].map(url => '  <url><loc>' + xmlEscape(url) + '</loc></url>'),
            '</urlset>',
            ''
          ];
          const emptySitemapLines = [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>',
            ''
          ];
          const sitemap = (indexing ? sitemapLines : emptySitemapLines).join(String.fromCharCode(10));
          await writeFile(resolve(root, 'dist', 'sitemap.xml'), sitemap, 'utf8');
        },
      },
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
