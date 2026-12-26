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
          const origin = new URL(siteUrl).origin;\n          const siteBase = siteUrl.replace(/\\/+$/, '');
          const temporary = /(^|\\.)sslip\\.io$/i.test(new URL(origin).hostname);
          const robots = temporary
            ? 'User-agent: *\\nDisallow: /\\n'
            : [
                'User-agent: *', 'Disallow: /', 'Allow: /
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
, 'Allow: /neighborhood
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
,
                'Allow: /documents
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
, 'Allow: /privacy
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
, 'Allow: /assets/', 'Allow: /images/',
                'Allow: /favicon.svg', 'Allow: /favicon.ico', 'Allow: /apple-touch-icon.png',
                'Allow: /manifest.webmanifest', 'Allow: /og-cover.svg', 'Disallow: /api/',
                'Disallow: /cabinet/', 'Disallow: /admin/', 'Disallow: /login',
                'Disallow: /register', 'Disallow: /chat/', 'Disallow: /forum/',
                'Disallow: /accounting/', 'Disallow: /meetings/', 'Disallow: /voting/',
                'Disallow: /profile/', 'Disallow: /private/', 'Disallow: /auth/',
                'Clean-param: utm_source&utm_medium&utm_campaign&utm_term&utm_content&utm_id&yclid&gclid&fbclid&section&refresh /',
                'Sitemap: ' + siteBase + '/sitemap.xml', '',
              ].join('\\n');
          await writeFile(resolve(root, 'dist', 'robots.txt'), robots, 'utf8');
          const sitemap = temporary
            ? '<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>\\n'
            : '<?xml version="1.0" encoding="UTF-8"?>\\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\\n' +
              ['/', '/neighborhood', '/documents', '/privacy'].map(path => '  <url><loc>' + siteBase + (path === '/' ? '/' : path) + '</loc></url>').join('\\n') +
              '\\n</urlset>\\n';
          await writeFile(resolve(root, 'dist', 'sitemap.xml'), sitemap, 'utf8');
        },
      },
    ],
    build: { outDir: resolve(root, 'dist'), emptyOutDir: true, assetsDir: 'assets', sourcemap: false, target: 'es2020' },
    server: { host: '0.0.0.0', port: 3000, strictPort: true, proxy: { '/api': process.env.API_PROXY_TARGET ?? env.API_PROXY_TARGET ?? 'http://127.0.0.1:4000' } },
    preview: { host: '0.0.0.0', port: 4173, strictPort: true },
  };
});
