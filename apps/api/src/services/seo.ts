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
    const normalizedRequestHost = (requestHost || parsed.hostname).trim().toLowerCase().replace(/:\\d+$/, '').replace(/^\\[|\\]$/g, '');
    return parsed.protocol === 'https:' &&
      !isTemporarySeoHost(parsed.hostname) &&
      !isTemporarySeoHost(normalizedRequestHost) &&
      normalizedRequestHost === parsed.hostname.toLowerCase();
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
    'Allow: /',
    'Disallow: /api/',
    'Disallow: /cabinet',
    'Disallow: /mfa',
    'Disallow: /app',
    'Disallow: /app',
    'Disallow: /login',
    'Disallow: /register',
    'Disallow: /admin',
    'Disallow: /chat',
    'Disallow: /forum',
    'Disallow: /accounting',
    'Disallow: /meetings',
    'Disallow: /voting',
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
