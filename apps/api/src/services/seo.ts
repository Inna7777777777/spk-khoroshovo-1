export function isSeoIndexingEnabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === 'true';
}

export type SitemapEntry = { loc: string; lastmod?: string | Date };

export function isTemporarySeoHost(host: string): boolean {
  const normalized = host.trim().toLowerCase().replace(/:\d+$/, '').replace(/^\[|\]$/g, '');
  return normalized === 'localhost' || normalized === '127.0.0.1' ||
    normalized === '0.0.0.0' || normalized === '::1' ||
    normalized === 'sslip.io' || normalized.endsWith('.sslip.io');
}

export function isIndexableSeoOrigin(origin: string, requestHost = ''): boolean {
  if (!origin.trim()) return false;
  try {
    const parsed = new URL(origin);
    return ['https:', 'http:'].includes(parsed.protocol) &&
      !isTemporarySeoHost(parsed.hostname) &&
      !isTemporarySeoHost(requestHost || parsed.hostname);
  } catch {
    return false;
  }
}

export function buildRobotsTxt(origin: string, requestHost = ''): string {
  if (!isIndexableSeoOrigin(origin, requestHost)) {
    return 'User-agent: *\nDisallow: /\n';
  }
  const sitemapOrigin = new URL(origin).origin;
  return [
    'User-agent: *',
    'Disallow: /',
    'Allow: /$',
    'Allow: /neighborhood$',
    'Allow: /documents$',
    'Allow: /privacy$',
    'Allow: /assets/',
    'Allow: /images/',
    'Allow: /favicon.svg',
    'Allow: /favicon.ico',
    'Allow: /apple-touch-icon.png',
    'Allow: /manifest.webmanifest',
    'Allow: /og-cover.svg',
    'Allow: /og-cover.png',
    'Disallow: /api/',
    'Disallow: /cabinet',
    'Disallow: /admin',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /chat',
    'Disallow: /forum',
    'Disallow: /accounting',
    'Disallow: /meetings',
    'Disallow: /voting',
    'Disallow: /profile',
    'Disallow: /private',
    'Disallow: /auth',
    'Clean-param: utm_source&utm_medium&utm_campaign&utm_term&utm_content&utm_id&yclid&gclid&fbclid&section&refresh /',
    'Sitemap: ' + sitemapOrigin + '/sitemap.xml',
    '',
  ].join('\n');
}

function xmlEscape(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function formatLastmod(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

export function buildSitemapXml(entries: SitemapEntry[]): string {
  const urls = entries.filter(entry => /^https?:\/\//i.test(entry.loc)).map(entry => {
    const lastmod = entry.lastmod ? formatLastmod(entry.lastmod) : null;
    return '  <url><loc>' + xmlEscape(entry.loc) + '</loc>' +
      (lastmod ? '<lastmod>' + lastmod + '</lastmod>' : '') + '</url>';
  });
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.join('\n') + '\n</urlset>\n';
}
