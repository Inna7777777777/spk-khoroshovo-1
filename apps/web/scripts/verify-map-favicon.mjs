import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('../', import.meta.url).pathname;
const publicDir = join(root, 'public');
const distDir = join(root, 'dist');
const read = async (dir, file) => readFile(join(dir, file));
const files = ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'manifest.webmanifest'];
for (const file of files) {
  await stat(join(publicDir, file));
  await stat(join(distDir, file));
}
const ico = await read(distDir, 'favicon.ico');
assert.equal(ico.readUInt16LE(0), 0, 'ICO reserved header');
assert.equal(ico.readUInt16LE(2), 1, 'ICO image type');
assert.ok(ico.readUInt16LE(4) >= 1, 'ICO must contain at least one image');
const svg = (await read(distDir, 'favicon.svg')).toString('utf8');
assert.match(svg, /<svg[\s>]/i, 'favicon.svg must contain SVG markup');
const apple = await read(distDir, 'apple-touch-icon.png');
assert.equal(apple.toString('ascii', 1, 4), 'PNG');
assert.equal(apple.readUInt32BE(16), 180, 'Apple touch icon width');
assert.equal(apple.readUInt32BE(20), 180, 'Apple touch icon height');
const manifest = JSON.parse((await read(distDir, 'manifest.webmanifest')).toString('utf8'));
for (const icon of manifest.icons ?? []) await stat(join(distDir, icon.src));
const points = JSON.parse((await read(publicDir, 'data/access-points.json')).toString('utf8'));
assert.ok(Array.isArray(points) && points.length > 0, 'access points must be present');
for (const point of points) {
  assert.ok(point.id && point.name, 'every access point must have id and name');
  assert.ok(Number.isFinite(point.xPercent) && point.xPercent >= 0 && point.xPercent <= 100, 'valid xPercent');
  assert.ok(Number.isFinite(point.yPercent) && point.yPercent >= 0 && point.yPercent <= 100, 'valid yPercent');
}
const styles = (await readFile(join(root, 'src/styles.css'))).toString('utf8');
assert.match(styles, /\\.territory-plan-markers(?:,\\.territory-plan-markers-modal)?\\s*\\{[^}]*pointer-events:none/i, 'marker overlay must not block image controls');
assert.match(styles, /\\.territory-plan-marker\\s*\\{[^}]*pointer-events:auto/i, 'access markers must accept pointer input');
assert.match(styles, /\\.territory-plan-marker\\s*\\{[^}]*z-index:\\s*30/i, 'access markers must render above the image');
console.log('MAP_FAVICON_ASSETS_OK: icons, manifest paths and access point markers verified');
