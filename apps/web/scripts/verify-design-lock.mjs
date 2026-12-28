import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../', import.meta.url));
const sourceRoot = join(webRoot, 'src');
const publicDir = join(webRoot, 'public');
const distDir = join(webRoot, 'dist');
const forbidden = ['#1890ff', '#1677ff', '#007bff', '#2f54eb', '#096dd9',
  '#0286cc', '#0074b8', '#005f96', '#4d5ba6', '#5ab8e5',
  '#1b2b28', '#5a6f6a', '#0f8a92', '#0b6e75', '#0b3b45', '#b8860b', '#d7e3df', '#f3f7f6', '#e7f1ed', '#f1e7d2', '#fdf6e7', '#fffdf8', '#fffefa', '#f5f7f6', '#cde0dd', '#e8d5a3', '#7a4f14', '#d5f0f2'];
const forbiddenBlueNames = /\b(?:blue|sky|cyan|aqua)\b/i;
const sourceFiles = [];
async function walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path);
    else if (/\.(?:css|scss|ts|tsx)$/.test(entry.name)) sourceFiles.push(path);
  }
}
await walk(sourceRoot);
for (const path of sourceFiles) {
  const text = (await readFile(path, 'utf8')).toLowerCase();
  for (const color of forbidden) assert.ok(!text.includes(color), `Forbidden legacy color ${color} in ${relative(repoRoot, path)}`);
  assert.ok(!forbiddenBlueNames.test(text), `Forbidden blue/cyan named color in ${relative(repoRoot, path)}`);
}
const css = await readFile(join(sourceRoot, 'styles.css'), 'utf8');
const lockedTokens = {
  '--ink': '#0A3D42', '--ink-muted': '#3D5C62',
  '--teal-700': '#0F6F76', '--teal-600': '#1A7A82', '--teal-500': '#2A9AA3', '--teal-400': '#3DB8C0', '--teal-50': '#E6F7F8',
  '--gold-500': '#C9A227', '--gold-400': '#D4B44A', '--ochre-500': '#D4A03C', '--ochre-600': '#B8832A', '--border-teal': '#C5E4E7',
  '--page': '#F3FBFC', '--page-warm': '#F7F4EF', '--surface': '#FFFFFF',
  '--link': 'var(--teal-600)', '--link-hover': 'var(--teal-500)', '--primary': 'var(--teal-400)',
  '--cta': 'var(--ochre-500)', '--cta-deep': 'var(--ochre-600)', '--border': 'var(--border-teal)'
};
const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
for (const [token, value] of Object.entries(lockedTokens)) {
  assert.ok(root.includes(`${token}:${value};`), `Locked palette token ${token} must remain ${value}`);
}
assert.equal((css.match(/:root\s*\{/g) ?? []).length, 1, 'styles.css must contain exactly one root token source');
assert.ok(!css.includes('!important'), 'styles.css must not use !important overrides');
assert.match(css, /#root \.spk-bg-teal\{[^}]*background:#E6F7F8/, 'teal surface must remain light');
assert.match(css, /#root \.spk-bg-ochre\{[^}]*background:#FBF3E4/, 'ochre surface must remain light');
assert.match(css, /--header-bg:rgba\(255,255,255,\.92\)/, 'header must use the light glass surface');
assert.ok(!/@import\s/.test(css), 'styles.css must not stack imported theme files');
const themeCssImports = [];
for (const path of sourceFiles.filter(path => /\.(?:ts|tsx)$/.test(path))) {
  const source = await readFile(path, 'utf8');
  for (const match of source.matchAll(/import\s+(?:[^'"]+\s+from\s+)?['"]([^'"]+\.css)['"]/g)) {
    if (!match[1].startsWith('@fontsource/')) themeCssImports.push(match[1]);
  }
}
assert.deepEqual(themeCssImports, ['./styles.css'], 'styles.css must be the only theme stylesheet; fontsource imports are allowed');
for (const selector of ['.spk-brand-name', '.spk-hero-secondary', '.spk-card', '.spk-primary-btn', '.spk-gold-cta', '.spk-section-gold', '.spk-section-title', '.spk-text-gold', '.spk-bg-teal', '.spk-bg-ochre', '.spk-stars', '.spk-glow-gold', '.spk-brand-title-frame']) {
  assert.ok(css.includes(selector), `Missing locked design selector ${selector}`);
assert.match(css, /#root \.spk-primary-btn\{color:var\(--surface\);background:var\(--teal-700\)/, 'Primary actions must use teal fill');
assert.match(css, /#root \.spk-primary-btn:hover\{color:var\(--surface\);background:var\(--teal-600\)/, 'Primary hover must remain teal');
assert.match(css, /#root \.spk-gold-cta/, 'Gold CTA must remain an explicit separate class');
}
const landing = await readFile(join(sourceRoot, 'components', 'PublicLanding.tsx'), 'utf8');
assert.match(landing, /className="[^"]*spk-brand-name/);
assert.match(landing, /className="[^"]*spk-hero-secondary/);
assert.match(landing, /spk-brand-title-frame/);
assert.match(landing, /spk-bg-teal spk-stars spk-glow-gold/);
assert.match(landing, /spk-bg-ochre spk-section-gold/);
assert.match(landing, /public-documents-section spk-section-gold/);
assert.match(landing, /if \(!content && loading && !loadError\)/);
assert.match(landing, /Актуальных объявлений пока нет/);
assert.match(landing, /Ближайших собраний не назначено/);
assert.match(landing, /Смета пока не опубликована/);
assert.match(landing, /Погода — второстепенный ресурс/);
assert.doesNotMatch(landing, /public-hero-live-facts/, 'duplicate hero facts must stay removed');
assert.match(landing, /className="public-facts public-reveal[^"]*"/, 'standalone cooperative statistics must remain available');
assert.match(landing, /id="weather"/, 'standalone weather section must remain available');
assert.match(landing, /Погода в Хорошово/, 'standalone weather card must remain available');
assert.doesNotMatch(landing, /withFallback\(apiAnnouncements/);
assert.match(landing, /const budgetPublished = savedBudget\?\.published === true/);
assert.match(landing, /onError=\{handlePictureImageError\}/);
assert.match(landing, /Узнать о кооперативе/);
assert.match(landing, /Войти в кабинет/);
const publicSectionClasses = [...landing.matchAll(/<section className="([^"]*)"/g)].map(match => match[1]);
assert.ok(publicSectionClasses.length > 0, 'Public landing sections must be present');
for (const classes of publicSectionClasses) {
  assert.ok(classes.split(/\s+/).includes('spk-section-gold'), 'Public section is missing gold wrapper: ' + classes);
}
assert.match(landing, /public-mobile-cabinet-trigger/);
assert.match(landing, /public-header-actions/);
assert.ok(css.includes('.public-mobile-cabinet-trigger { display: none; }'));
assert.ok(css.includes('min-height: calc(56px + env(safe-area-inset-top))'));
assert.match(css, /#root \.public-topbar\{position:relative;top:auto;z-index:1\}/, 'Mobile top bar must not stack with the fixed bottom bar');
assert.ok(css.includes('.public-mobile-nav{display:none}'), 'Public mobile nav must not affect desktop');
assert.ok(css.includes('grid-template-columns:repeat(5,minmax(0,1fr))'), 'Public bottom bar must use five fixed columns');
assert.ok(css.includes('.public-landing{padding-bottom:calc(76px + env(safe-area-inset-bottom))}'), 'Page content must reserve safe-area space below the fixed bar');

assert.ok(css.includes('.public-header-actions { display: none;'));
assert.ok(css.includes('scroll-margin-top: calc(68px + env(safe-area-inset-top))'));
assert.ok(css.includes('.portal-mobile-nav { padding-bottom: max(6px, env(safe-area-inset-bottom))'));
const mobileNav = landing.match(/<nav className="public-mobile-nav"[\s\S]*?<\/nav>/)?.[0] ?? '';
assert.ok(mobileNav, 'Public mobile bottom navigation must exist');
assert.equal((mobileNav.match(/<(?:a|button)\b/g) ?? []).length, 5, 'Public mobile bottom navigation must contain at most five actions');
assert.match(landing, /Данные могут быть неактуальны/);
assert.match(landing, /Время создания снимка в файле не указано/);
const viteConfig = await readFile(join(webRoot, 'vite.config.ts'), 'utf8');
assert.match(viteConfig, /PUBLIC_ORIGIN/);
assert.match(viteConfig, /VITE_ALLOW_INDEX/);
const nginx = await readFile(join(repoRoot, 'deploy', 'nginx.conf'), 'utf8');
assert.match(nginx, /location \^~ \/data\//);
assert.match(nginx, /location = \/robots\.txt[\s\S]*?try_files \$uri =404/);
assert.match(nginx, /location = \/sitemap\.xml[\s\S]*?try_files \$uri =404/);

const community = await readFile(join(sourceRoot, 'components', 'PublicCommunity.tsx'), 'utf8');
assert.match(community, /Public pages never probe protected chat, forum, or session endpoints/);
assert.match(community, /setGuestNotice\('Открытый чат временно недоступен\.'/);
const main = await readFile(join(sourceRoot, 'main.tsx'), 'utf8');
assert.match(main, /getComputedStyle\(document\.documentElement\)/);
const apiIndex = await readFile(join(repoRoot, 'apps', 'api', 'src', 'index.ts'), 'utf8');
assert.match(apiIndex, /mergePublicLandingSections\(defaults,stored\)/);
assert.doesNotMatch(apiIndex, /items\(content\[section\]\)\.length===0/);
const landingService = await readFile(join(repoRoot, 'apps', 'api', 'src', 'services', 'public-landing.ts'), 'utf8');
assert.match(landingService, /export function mergePublicLandingSections/);
const seo = await readFile(join(sourceRoot, 'components', 'PublicSeo.tsx'), 'utf8');
assert.match(seo, /config\?\.indexable === true/);
assert.doesNotMatch(seo, /streetAddress: organization\.streetAddress \|\|/);

for (const path of ['LocalCabinet.tsx', 'AccountingCabinet.tsx', 'AdminConsole.tsx']) {
  const cabinet = await readFile(join(sourceRoot, 'components', path), 'utf8');
  assert.match(cabinet, /spk-cabinet-premium/);
}
const localCabinet = await readFile(join(sourceRoot, 'components', 'LocalCabinet.tsx'), 'utf8');
assert.match(localCabinet, /local-mobile-nav/);
assert.match(localCabinet, /Раздел личного кабинета/);
const accountingCabinet = await readFile(join(sourceRoot, 'components', 'AccountingCabinet.tsx'), 'utf8');
assert.match(accountingCabinet, /accounting-mobile-cards/);
const adminConsole = await readFile(join(sourceRoot, 'components', 'AdminConsole.tsx'), 'utf8');
assert.match(adminConsole, /admin-mobile-cards/);
assert.ok(css.includes('.admin-mobile-card-heading'));
const payments = await readFile(join(sourceRoot, 'components', 'PaymentsPage.tsx'), 'utf8');
assert.match(payments, /payment-page spk-cabinet-premium/);
assert.match(payments, /payment-charge-item/);
assert.match(payments, /payments\/receipts/);
assert.ok(css.includes('.accounting-mobile-cards, .admin-mobile-cards { display: none; }'));
assert.ok(css.includes('.payment-page .payment-qr-wrap'));
assert.ok(css.includes('@media (max-width: 767px)'));
assert.ok(!css.includes('!important'), 'mobile styles must not bypass the design lock with !important');
const html = await readFile(join(webRoot, 'index.html'), 'utf8');
assert.match(html, /<title>СПК «ХОРОШОВО-1» — официальный портал кооператива<\/title>/);
assert.match(html, /<meta name="robots" content="noindex, nofollow"/);
assert.match(html, /favicon-16x16\.png/);
assert.match(html, /favicon-32x32\.png/);
const socialPreview = (await readFile(join(publicDir, 'og-cover.svg'), 'utf8')).toLowerCase();
assert.match(socialPreview, /viewbox="0 0 1200 630"/);
await stat(join(distDir, 'og-cover.svg'));
for (const color of forbidden) assert.ok(!socialPreview.includes(color), `Forbidden blue in social preview: ${color}`);
const faviconSvg = (await readFile(join(publicDir, 'favicon.svg'), 'utf8')).toLowerCase();
for (const color of forbidden) assert.ok(!faviconSvg.includes(color), `Forbidden legacy palette in favicon: ${color}`);
assert.match(faviconSvg, /stroke="#d4a03c"/);
assert.match((await readFile(join(publicDir, 'manifest.webmanifest'), 'utf8')), /"theme_color": "#3DB8C0"/);
assert.match((await readFile(join(publicDir, 'manifest.webmanifest'), 'utf8')), /"background_color": "#F3FBFC"/);
const manifest = JSON.parse(await readFile(join(publicDir, 'manifest.webmanifest'), 'utf8'));
const requiredIcons = ['favicon.ico', 'favicon.svg', 'favicon.png', 'favicon-16x16.png', 'favicon-32x32.png',
  'favicon-48x48.png', 'logo.png', 'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png'];
for (const name of requiredIcons) {
  await stat(join(publicDir, name));
  await stat(join(distDir, name));
}
for (const icon of manifest.icons ?? []) await stat(join(distDir, icon.src));
const requiredImages = ['hero-forest.webp', 'Cartina.png', 'Cartina.webp', 'territory-plan.png', 'territory-plan.webp',
  'topo-plan.png', 'topo-plan.webp', 'meadow-bright.webp', 'meadow-bright.png',
  'logo-khoroshovo-1.png', 'logo-khoroshovo-1.webp', 'logo-khoroshovo-1-256.webp'];
for (const name of requiredImages) {
  await stat(join(publicDir, 'images', name));
  await stat(join(distDir, 'images', name));
}

console.log(`DESIGN_LOCK_OK: ${sourceFiles.length} source files, locked palette, brand classes, SEO title and ${requiredIcons.length} icon assets`);

assert.ok((await stat(join(publicDir, 'og-cover.png'))).size > 0, 'Raster Open Graph image must exist in public');
assert.ok((await stat(join(distDir, 'og-cover.png'))).size > 0, 'Raster Open Graph image must exist in dist');

await import('./verify-images.mjs');
