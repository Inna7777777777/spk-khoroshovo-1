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
  '#0286cc', '#0074b8', '#005f96', '#4d5ba6', '#5ab8e5'];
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
  for (const color of forbidden) assert.ok(!text.includes(color), `Forbidden blue brand color ${color} in ${relative(repoRoot, path)}`);
}
const css = await readFile(join(sourceRoot, 'styles.css'), 'utf8');
const lockedTokens = {
  '--spk-bg': '#F3F7F6', '--spk-surface': '#FFFFFF', '--spk-ink': '#1B2B28',
  '--spk-muted': '#5A6F6A', '--spk-teal': '#0F8A92', '--spk-teal-deep': '#0B6E75', '--spk-teal-soft': '#D9F0EF',
  '--spk-gold': '#C9A227', '--spk-gold-light': '#E8D9A0', '--spk-gold-line': '#D9B85A',
  '--spk-ochre': '#B8860B', '--spk-ochre-soft': '#F6E7C1', '--spk-ochre-deep': '#8A6508',
  '--spk-gold-glow': 'rgba(201,162,39,0.45)', '--spk-line': '#D7E3DF'
};
const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
for (const [token, value] of Object.entries(lockedTokens)) {
  assert.ok(root.includes(`${token}:${value};`), `Locked palette token ${token} must remain ${value}`);
}
for (const selector of ['.spk-brand-name', '.spk-hero-secondary', '.spk-card', '.spk-primary-btn', '.spk-gold-cta', '.spk-section-gold', '.spk-section-title', '.spk-text-gold', '.spk-bg-teal', '.spk-bg-ochre', '.spk-stars', '.spk-glow-gold', '.spk-brand-title-frame']) {
  assert.ok(css.includes(selector), `Missing locked design selector ${selector}`);
}
const landing = await readFile(join(sourceRoot, 'components', 'PublicLanding.tsx'), 'utf8');
assert.match(landing, /className="[^"]*spk-brand-name/);
assert.match(landing, /className="[^"]*spk-hero-secondary/);
assert.match(landing, /spk-brand-title-frame/);
assert.match(landing, /spk-bg-teal spk-stars spk-glow-gold/);
assert.match(landing, /spk-bg-ochre spk-section-gold/);
assert.match(landing, /public-documents-section spk-section-gold/);
for (const path of ['LocalCabinet.tsx', 'AccountingCabinet.tsx', 'AdminConsole.tsx']) {
  const cabinet = await readFile(join(sourceRoot, 'components', path), 'utf8');
  assert.match(cabinet, /spk-cabinet-premium/);
}
const html = await readFile(join(webRoot, 'index.html'), 'utf8');
assert.match(html, /<title>СПК «ХОРОШОВО-1» — официальный портал кооператива<\/title>/);
assert.match(html, /favicon-16x16\.png/);
assert.match(html, /favicon-32x32\.png/);
const socialPreview = (await readFile(join(publicDir, 'og-cover.svg'), 'utf8')).toLowerCase();
for (const color of forbidden) assert.ok(!socialPreview.includes(color), `Forbidden blue in social preview: ${color}`);
const manifest = JSON.parse(await readFile(join(publicDir, 'manifest.webmanifest'), 'utf8'));
const requiredIcons = ['favicon.ico', 'favicon.svg', 'favicon.png', 'favicon-16x16.png', 'favicon-32x32.png',
  'favicon-48x48.png', 'logo.png', 'apple-touch-icon.png', 'android-chrome-192x192.png', 'android-chrome-512x512.png'];
for (const name of requiredIcons) {
  await stat(join(publicDir, name));
  await stat(join(distDir, name));
}
for (const icon of manifest.icons ?? []) await stat(join(distDir, icon.src));
console.log(`DESIGN_LOCK_OK: ${sourceFiles.length} source files, locked palette, brand classes, SEO title and ${requiredIcons.length} icon assets`);
