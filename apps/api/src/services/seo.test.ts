import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRobotsTxt, buildSitemapXml, isIndexableSeoOrigin, isTemporarySeoHost } from './seo.js';

test('temporary sslip.io host is never indexable', () => {
  assert.equal(isTemporarySeoHost('153-51-190-90.sslip.io'), true);
  assert.equal(isIndexableSeoOrigin('https://153-51-190-90.sslip.io', '153-51-190-90.sslip.io'), false);
  assert.equal(buildRobotsTxt('https://153-51-190-90.sslip.io', '153-51-190-90.sslip.io'), 'User-agent: *\nDisallow: /\n');
});

test('production robots allow public pages and disallow private routes', () => {
  const robots = buildRobotsTxt('https://spk.example.ru', 'spk.example.ru');
  assert.match(robots, /Allow: \/$/m);
  assert.doesNotMatch(robots, /Disallow: \/$/m);
  for (const path of ['/api/', '/cabinet', '/app', '/login', '/register', '/admin', '/private']) {
    assert.ok(robots.includes('Disallow: ' + path), 'missing private-route rule: ' + path);
  }
  assert.match(robots, /Clean-param: utm_source/);
  assert.match(robots, /Sitemap: https:\/\/spk\.example\.ru\/sitemap\.xml/);
});

test('sitemap XML escapes locations and formats lastmod', () => {
  const xml = buildSitemapXml([{ loc: 'https://spk.example.ru/doc?a=1&b=2', lastmod: '2026-12-26T10:00:00Z' }]);
  assert.match(xml, /a=1&amp;b=2/);
  assert.match(xml, /<lastmod>2026-12-26<\/lastmod>/);
});

test('sitemap omits malformed URLs and invalid dates', () => {
  const xml = buildSitemapXml([{ loc: 'javascript:alert(1)' }, { loc: 'https://spk.example.ru/privacy', lastmod: 'bad-date' }]);
  assert.doesNotMatch(xml, /javascript:/);
  assert.match(xml, /<loc>https:\/\/spk\.example\.ru\/privacy<\/loc>/);
  assert.doesNotMatch(xml, /<lastmod>/);
});


test('SEO indexing is opt-in and disabled for missing or false environment values', async () => {
  const { isSeoIndexingEnabled } = await import('./seo.js');
  assert.equal(isSeoIndexingEnabled(undefined), false);
  assert.equal(isSeoIndexingEnabled(''), false);
  assert.equal(isSeoIndexingEnabled('false'), false);
  assert.equal(isSeoIndexingEnabled('TRUE'), true);
});
