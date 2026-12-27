import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const app = read('../src/App.tsx');
const landing = read('../src/components/PublicLanding.tsx');
const community = read('../src/components/PublicCommunity.tsx');
const calendar = read('../src/lib/publicCalendarEvents.ts');
const main = read('../src/main.tsx');
const dataAdapter = read('../src/lib/dataAdapter.ts');
const css = read('../src/styles.css');

assert.match(app, /SESSION_HINT_KEY/, 'cookie-session restoration must use a non-secret tab hint');
assert.match(app, /!hasSessionHint\(\).*requestedSection!=='calls'/, 'anonymous public home must not probe auth/me');
assert.match(app, /api<Session>\('auth\/me'\)/, 'cabinet session must still be restored through the HttpOnly cookie');
assert.match(dataAdapter, /setTimeout\(\(\) => controller\.abort\(\), 5_000\)/, 'optional runtime config must not block app startup forever');
assert.match(landing, /if \(!content && loading && !loadError\)/, 'landing skeleton is pending-only without error');
assert.match(landing, /if \(!content\) \{/, 'landing has a finite error state after failed fetch');
assert.doesNotMatch(landing, /auth\/(?:me|session|captcha)|chat\/general\/messages|forum\/topics|calendar\/events/, 'public landing must not call protected endpoints');
assert.doesNotMatch(landing, /LiveKitCallPanel/, 'public landing must not load guest call CAPTCHA');
assert.doesNotMatch(community, /auth\/session|chat\/general\/messages\?take=50/, 'guest community must not probe protected endpoints');
assert.doesNotMatch(calendar, /dues-|tko-|Срок оплаты членского взноса|Вывоз ТКО/, 'public calendar may show only actual published meetings');
assert.match(landing, /Ближайших собраний не назначено/, 'empty meetings state must be explicit');
assert.match(landing, /Смета пока не опубликована/, 'empty budget state must be explicit');
assert.equal((css.match(/(^|\n)\s*:root\s*\{/g) ?? []).length, 1, 'one canonical :root token block');
assert.doesNotMatch(css, /!important/i, 'no important override wars');
assert.match(css, /--ink:#0A3D42/, 'body text must use the canonical ink token');
assert.ok(css.includes('--link:var(--teal-600)'), 'all links must use the canonical teal link token');
assert.ok(css.includes('--primary:var(--teal-400)'), 'primary controls must use the canonical turquoise token');
assert.ok(css.includes('--cta:var(--ochre-500)'), 'ochre is reserved for the primary CTA token');
assert.match(css, /--header-bg:rgba\(255,255,255,\.92\)/, 'header must use the light glass token');
assert.match(main, /import '\.\/styles\.css'/);
assert.doesNotMatch(main, /(?:cabinet-theme|editorial-premium|industrial-dynamic|light-premium|unified-light-premium|globals)\.css/);
assert.equal(existsSync(new URL('../src/app/globals.css', import.meta.url)), false, 'unused alternate stylesheet must remain removed');

console.log('PUBLIC_BOUNDARY_AND_THEME_OK');
