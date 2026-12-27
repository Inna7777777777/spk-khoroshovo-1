import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');
const files = {
  theme: read('apps/web/src/main.tsx'),
  styles: read('apps/web/src/styles.css'),
  favicon: read('apps/web/public/favicon.svg'),
  manifest: read('apps/web/public/manifest.webmanifest'),
  social: read('apps/web/public/og-cover.svg'),
  html: read('apps/web/index.html'),
  app: read('apps/web/src/App.tsx'),
  landing: read('apps/web/src/components/PublicLanding.tsx'),
  deploy: read('.github/workflows/deploy-dual.yml'),
  compose: read('deploy/docker-compose.prod.yml'),
};

const errors = [];
const legacyColors = ['#0286CC', '#0074B8', '#005F96', '#B9DFF1', '#E5F4FC', '#D3ECFA', '#8DE4F3', '#7BCB37', '#168A45', '#A6E34B'];
for (const [name, source] of Object.entries(files)) {
  for (const color of legacyColors) {
    if (source.toUpperCase().includes(color)) errors.push(name + ' still contains legacy brand color ' + color);
  }
}
if (!files.theme.includes("colorPrimary: cssToken('--primary', '#3DB8C0')")) errors.push('Ant Design primary token is not the locked teal-400 token');
if (!files.styles.includes('--primary:var(--teal-400)')) errors.push('Global CSS primary token is not the locked teal-400 token');
if (!files.favicon.includes('#0A3D42') || !files.favicon.includes('#D4A03C')) errors.push('SVG favicon does not use the locked ink/gold mark');
if (!files.manifest.includes('"theme_color": "#3DB8C0"')) errors.push('PWA theme_color is not teal-400');
if (!files.html.includes('type="image/svg+xml"')) errors.push('HTML does not point to the SVG favicon');
if (!files.app.includes("const ALLOW_LOCAL_DEMO = !USE_API && typeof window !== 'undefined' && ['localhost','127.0.0.1'].includes(window.location.hostname);")) errors.push('Local demo mode must be restricted to localhost and disabled in API production mode');
if (!files.app.includes('canOpenCurrentPage=visibleNav.some(item=>item.key===page)') || !files.app.includes('canOpenCurrentPage?<Page page={page} session={session}/>')) errors.push('Page rendering does not enforce assigned-role navigation permissions');
if (!files.app.includes("isAdmin={session.assignedRoles.includes('ADMIN')}")) errors.push('Admin consent collection is incorrectly tied to the selected role instead of assigned ADMIN authority');
if (!files.app.includes('VITE_PORTAL_URL')) errors.push('Static portal cabinet action has no live-portal destination');
if (!files.landing.includes('apiEnabled ? <PublicCommunity')) errors.push('Static portal still renders local public chat/forum fallback');
const pdnKeys = [
  'PDN_OPERATOR_NAME', 'PDN_OPERATOR_INN', 'PDN_OPERATOR_OGRN', 'PDN_OPERATOR_ADDRESS',
  'PDN_OPERATOR_CONTACT', 'PDN_RESPONSIBLE', 'PDN_OPERATOR_RETENTION', 'PDN_PROCESSORS',
  'PDN_CONSENT_DATA_CATEGORIES', 'PDN_CONSENT_OPERATIONS', 'PDN_CONSENT_PURPOSES_JSON',
];
for (const key of pdnKeys) if (!files.deploy.includes(key)) errors.push('Deploy workflow does not transfer ' + key);
for (const key of ['LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET', 'LIVEKIT_URL']) {
  if (!files.deploy.includes(key)) errors.push('Deploy workflow does not transfer ' + key);
}
if (!files.deploy.includes('WS_PROBE_ERROR=') || !files.deploy.includes('WEBSOCKET_EDGE_FAILED')) errors.push('Caddy WebSocket probe has no failure diagnostics');
if (!files.compose.includes('CAMERA_FIRE_GATE_RTSP_URL')) errors.push('Fire-gate RTSP alias is not mapped in Compose');
if (!read('apps/web/public/sw.js').includes('self.skipWaiting()') || !read('apps/web/public/sw.js').includes('self.clients.claim()')) errors.push('Service worker does not activate immediately and claim existing clients');
if (!read('deploy/nginx.conf').includes('Cache-Control "no-store, max-age=0, must-revalidate" always;')) errors.push('HTML and service-worker responses are not protected from stale caching');
if (!read('deploy/nginx.conf').includes('location ^~ /api/') || !read('deploy/nginx.conf').includes('Cache-Control "no-store, max-age=0" always;')) errors.push('API responses are not marked no-store');

if (errors.length) {
  for (const error of errors) console.error('PLATFORM_ACCEPTANCE_FAIL: ' + error);
  process.exit(1);
}
console.log('PLATFORM_BRAND_AND_RUNTIME_CONFIG_OK');
