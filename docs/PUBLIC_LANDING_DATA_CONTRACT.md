# Public landing data contract

The public homepage uses an explicit hybrid contract. It is not a demo mode.

## Source of truth

- `GET /api/public/landing` supplies live database-backed public sections, weather, upcoming meetings, plot statistics and configured public messenger endpoints.
- `apps/web/public/data/*.json` is the bundled, read-only fallback for curated public organization/legal/territory metadata, historical accounting, infrastructure, access points, public announcements, messenger links and public document paths.
- `/api/public/landing` merges non-empty published database sections over these defaults. An absent or empty database section falls back to its curated public JSON counterpart; no fallback data is written into PostgreSQL.
- Membership and target budgets remain governed by the explicit General Assembly approval rules below. No draft budget amounts are exposed by the fallback.
- Meetings displayed as upcoming meetings must originate from actual future `prisma.meeting` records. An empty query must remain an honest empty-state; seasonal help/calendar information is not a scheduled meeting.
- Plot baseline is 283 total, 267 with rights and 16 without confirmed rights. The API also reports `registryComplete`; do not imply the full private register is complete while it is false.

## Production build mode

The VPS web image uses `deploy/web.Dockerfile` defaults:
- `VITE_BASE_PATH=/`
- `VITE_USE_API=true`
- `VITE_DATA_SOURCE=api`
- `VITE_API_URL=/api`

The dual-deployment workflow explicitly sets the same values for its same-origin build. GitHub Pages is a separate static preview and must not be treated as the production portal.

In API mode the frontend first requests `GET /api/public/landing`. A successful HTTP 200 is authoritative and is rendered as returned, including explicit empty arrays and `published: false`; the browser must not replace a successful live response with bundled data. If the request fails (network error, timeout, or non-2xx response), the public homepage attempts a read-only fallback from `/data/landing.json` and the related curated `/data/*.json` files. The offline banner must say that data may be stale and show the snapshot time only when `snapshotUpdatedAt` is present and valid; it must never substitute the browser clock or build time for the snapshot timestamp. If the timestamp is absent, the UI says so explicitly. The fallback is public/read-only and is never written to PostgreSQL or used to authorize cabinet actions. A failed API request must not turn the cabinet, login, payments, or other protected actions into local writes.

A successful HTTP 200 remains authoritative even when `published: false`; publication status controls which financial/meeting sections contain data, not the page loading state. An explicitly stored empty section remains empty and renders an explicit empty-card; it is never overwritten by bundled JSON. Meetings come from actual meeting records and are never synthesized from reference text. The weather endpoint is fetched independently after the landing response and cannot block the homepage. Static mode uses the bundled public JSON and must not be treated as an authenticated or transactional mode.

## Budget semantics

- An absent or unpublished budget is represented by an empty-state, not invented rows or totals.
- `planRub: null` and `spentRub: null` remain unknown; neither is rendered as zero.
- A displayed execution percentage requires numeric plan and fact values and a positive plan.
- Budget CSV/JSON/print actions operate only on the rows currently loaded from the selected published period.

## Smoke checks before a release

Run from the repository root after building the production web image:

```bash
pnpm install --frozen-lockfile
pnpm --filter @spk/web build
pnpm --filter @spk/api build
curl -fsS https://YOUR_HOST/ >/dev/null
curl -fsS https://YOUR_HOST/health
curl -fsS https://YOUR_HOST/ready
curl -fsS https://YOUR_HOST/api/ready
curl -fsS https://YOUR_HOST/api/public/landing
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR_HOST/images/logo-khoroshovo-1-256.webp
curl -sS -o /dev/null -w '%{http_code}\n' https://YOUR_HOST/images/territory-plan-800.webp
```

Then verify in a browser: public landing, `#budget`, `#meetings`, login, `/api/auth/me` after login and after refresh, and permission-denied behavior for a role without the relevant permission. Never use a real user's password in CI or logs.

Liveness/readiness semantics: `GET /health` and `GET /api/health` always return HTTP 200 while the process is alive. `GET /ready` and `GET /api/ready` return HTTP 200 only when PostgreSQL is reachable; realtime connectivity is reported diagnostically and does not turn database readiness into a failure.

Production database role setup and migrations remain separate protected operations requiring backup/restore verification and explicit authorization.


## Budget publication and General Assembly approval

Membership and target budget data may be edited and stored as drafts, but the public API must not expose budget lines or totals until the `budgetApproval` section has `approved: true`, a protocol date, a protocol number, and an explicit non-empty `periodIds` list. The list may contain only the supported budget periods shown in the editor.

Only the periods explicitly named in that approval record are returned to the public API. All other periods are returned with empty lines and `published: false`; their plan and actual amounts must not leak through nested content or summary totals. A global approval flag without a period list is not sufficient. This prevents an unapproved draft period from appearing merely because it contains plan amounts.


## Gate camera privacy

Gate camera stream URLs and camera configuration are private cabinet data. The public landing API must omit the `gateCameras` section entirely, including nested content and top-level fields. The public page may state that live video is available to cooperative participants in the authenticated personal cabinet, but it must not expose stream URLs or render a live camera feed.


## Public API section allowlist

The public landing response is an explicit allowlist, not a copy of every stored cabinet section. Raw organization/legal/location records and territory address metadata are not returned by the public API; the public page uses its curated presentation metadata. Internal `financialNotes`, `revisionNotes`, draft `agendaProjects`, private `radioSettings`, `budgetApproval` metadata, and `gateCameras` must not be returned inside `content` or as top-level public fields. The public contacts projection contains only generic cooperative roles and the official cooperative email; it omits personal names, phone numbers, and non-official email addresses. Public helper contacts are sanitized to remove phone numbers and likely personal-name strings; generic contact routing through the board is retained. The authenticated cabinet continues to read its protected sections through its own permission-checked endpoints.


## Registered charter and same-origin publication

- The registered source PDF remains preserved at `docs/legal/ustav-spk-khoroshovo-1.pdf` and is also copied unchanged to `apps/web/public/docs/ustav-spk-khoroshovo-1.pdf` for same-origin delivery.
- Public document cards must use `/docs/ustav-spk-khoroshovo-1.pdf`; do not link to GitHub or raw.githubusercontent.com.
- `apps/web/public/data/charter-summary.json` contains a structured, non-authoritative navigation summary. The full registered PDF, later properly adopted General Assembly decisions and applicable law prevail if the summary differs.
- Deployment smoke tests verify the public landing API, base JSON assets and the local PDF URL without printing private configuration.

## Safe assistant diagnostics

- `GET /api/assistant/status` exposes provider-configuration booleans and provider selection only; it must never include API keys, folder identifiers or authorization headers.
- The existing VPS deploy workflow verifies that the required Yandex API key and folder ID are present in the protected `.env` without printing their values.
- Presence checks do not prove that an upstream provider accepts the credentials. A generic test request to `POST /api/assistant/chat` is required to distinguish missing configuration from provider/network rejection. Never log the answer text, provider response body or secret values.


## Static mode and local editing semantics

- `VITE_DATA_SOURCE=static` loads the committed public baseline from `apps/web/public/data/*.json`. These JSON files are the source for public static content such as landing sections, infrastructure, access points, announcements, messengers and the weather fallback.
- To publish a static-content change to every visitor, edit the relevant JSON file, review it, and commit it. A static bundle does not provide a shared server-side content editor.
- The static adapter can save selected demo/cabinet overlays to IndexedDB, with localStorage fallback. Those edits are private to that browser/profile, can be cleared with browser storage, are not written to Git, PostgreSQL or the official cooperative register, and must never be represented as an approved decision or official publication.
- In static mode, API-only operations (registration, authentication, server roles, protected documents, payments, official appeals, meetings/voting, member chat, forum writes, camera access and LiveKit call access) are unavailable or explicitly rejected by the adapter. A local preview of a cabinet is not proof that these server workflows are operational.
- `VITE_DATA_SOURCE=api` uses same-origin `/api` requests with `credentials: include`; the browser does not receive JWT secrets. The VPS web image is built for this mode. A successful `/api/health` response with `database: connected` proves only API-to-database connectivity, not end-to-end readiness of registration, permissions, documents, finance, chat or realtime.
- Public API exposure remains method-aware and explicitly allowlisted in `apps/api/src/middleware/public-routes.ts`. Never add a wildcard `/api/public/*` rule. Review each route and HTTP method separately, including data projection and privacy tests.
- GitHub Pages workflow builds the static preview artifact. Deployment is conditional on `ENABLE_GITHUB_PAGES=true`; a successful build with a skipped deploy job is not a live Pages website.


## Snapshot timestamp and refresh procedure

- `apps/web/public/data/landing.json` must be valid UTF-8 JSON containing curated public facts only. It is not an SPA route and is not a substitute for the live API.
- The export command is `pnpm --filter @spk/api export:public-data`. Review the generated JSON for publication flags, financial approvals, and personal-data leakage before committing it.
- The export should write `snapshotUpdatedAt` from the export operation in ISO-8601 UTC form. Never hand-edit this field to make an old snapshot look current.
- After export, run the web build and verify that `dist/data/landing.json` exists, parses as JSON, and is served with an `application/json` content type by the static web server.
- Commit the reviewed snapshot together with this contract update. Do not write snapshot data back into PostgreSQL. The snapshot is read-only public fallback content; the API/database remains the authoritative source for current publication state and all authenticated workflows.


## Static web routing and SEO build flags

- `deploy/caddy/Caddyfile` forwards `/robots.txt` and `/sitemap.xml` to the web container; `deploy/nginx.conf` serves `/data/*`, `/robots.txt`, and `/sitemap.xml` from the built web document root with `try_files ... =404`. These paths must not be intercepted by the SPA fallback or proxied to the API.
- Set `PUBLIC_ORIGIN` to the canonical HTTPS origin for the build. `VITE_ALLOW_INDEX` defaults to `false`; keep it false for sslip.io and previews. A new permanent domain remains noindex until the owner explicitly authorizes indexing.
- When indexing is enabled, Vite emits the canonical/OG origin and a non-empty sitemap for real public routes and published public documents. In-page fragments such as `/#about` are anchors, not separate sitemap URLs.
- The web Docker build accepts `PUBLIC_ORIGIN` and `VITE_ALLOW_INDEX` build arguments. Changing them requires a new web image build; it does not change the running production container.


## Image generation and verification

The web build calls `apps/web/scripts/generate-brand-icons.sh`, which also invokes `scripts/generate-public-webp.sh`. The source PNGs remain intact; WebP variants are generated for delivery and PNG fallbacks remain available. The full-size logo WebP is constrained to 100 KiB. `apps/web/scripts/verify-design-lock.mjs` includes `verify-images.mjs`, which scans local image references in source components and public JSON and verifies each referenced asset exists in both `apps/web/public` and `apps/web/dist`. A successful file check is not a browser rendering check: naturalWidth and mobile visual verification still require a browser smoke test.
