import assert from 'node:assert/strict';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = fileURLToPath(new URL('../', import.meta.url));
const sourceRoot = join(webRoot, 'src');
const publicDir = join(webRoot, 'public');
const distDir = join(webRoot, 'dist');

async function walk(dir, output = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await walk(path, output);
    else output.push(path);
  }
  return output;
}

const scannedFiles = [
  ...(await walk(sourceRoot)).filter(path => /\.(?:ts|tsx|css|scss)$/.test(path)),
  ...(await walk(publicDir)).filter(path => /\.json$/i.test(path)),
];
const referencedImages = new Set();
const imagePathPattern = /images\/[A-Za-z0-9_./-]+\.(?:png|jpe?g|webp|svg|gif|avif)/gi;
for (const file of scannedFiles) {
  const source = await readFile(file, 'utf8');
  for (const match of source.matchAll(imagePathPattern)) {
    const lineStart = source.lastIndexOf('\n', match.index) + 1;
    const lineEnd = source.indexOf('\n', match.index);
    const line = source.slice(lineStart, lineEnd < 0 ? source.length : lineEnd);
    if (/https?:\/\//i.test(line)) continue;
    referencedImages.add(match[0].replace(/^\/+/, ''));
  }
}

const requiredImages = [
  'images/hero-forest.webp',
  'images/Cartina.png', 'images/Cartina.webp',
  'images/territory-plan.png', 'images/territory-plan.webp',
  'images/topo-plan.png', 'images/topo-plan.webp',
  'images/meadow-bright.webp', 'images/meadow-bright.png',
  'images/logo-khoroshovo-1.png', 'images/logo-khoroshovo-1.webp',
  'images/logo-khoroshovo-1-256.webp',
];
for (const imagePath of requiredImages) referencedImages.add(imagePath);

for (const imagePath of [...referencedImages].sort()) {
  try {
    await stat(join(publicDir, imagePath));
  } catch {
    assert.fail('Referenced image is missing from public/: ' + imagePath);
  }
  try {
    await stat(join(distDir, imagePath));
  } catch {
    assert.fail('Referenced image is missing from dist/: ' + imagePath);
  }
}

const logo = await stat(join(publicDir, 'images/logo-khoroshovo-1.webp'));
assert.ok(logo.size > 0 && logo.size <= 102400, 'Full-size logo WebP must be <= 100 KiB (got ' + logo.size + ')');
const distLogo = await stat(join(distDir, 'images/logo-khoroshovo-1.webp'));
assert.ok(distLogo.size > 0 && distLogo.size <= 102400, 'Dist logo WebP must be <= 100 KiB (got ' + distLogo.size + ')');

for (const name of ['og-cover.svg', 'og-cover.png']) {
  await stat(join(publicDir, name));
  await stat(join(distDir, name));
}
console.log('VERIFY_IMAGES_OK: ' + referencedImages.size + ' referenced images exist in public/ and dist/; logo WebP <= 100 KiB');
