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

In API mode the frontend waits only for `GET /api/public/landing` to decide whether the homepage is ready. A successful HTTP 200 renders the full portal even when `published: false`; publication status controls which financial/meeting sections contain data, not the page loading state. An explicitly stored empty section remains empty and renders an explicit empty-card; it is never overwritten by bundled JSON. Bundled defaults are used only when no database row exists for that section. Meetings come from the meetings table and are never synthesized from reference text. Empty announcements, infrastructure, access points, messengers or documents therefore remain empty when the editor has saved an empty list. The weather endpoint is fetched independently after the landing response and cannot block the homepage. A network/5xx/timeout error triggers the bundled public snapshot as a read-only fallback. The page displays an explicit offline notice and the snapshot timestamp from `apps/web/public/data/landing.json`; if the snapshot itself cannot be loaded, the page shows a retry state. The API remains authoritative whenever it is healthy. This fallback is limited to public read operations and never enables authentication, role checks, payments, official appeals, voting, chat writes, forum writes, camera access or calls.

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

- `VITE_DATA_SOURCE=static` loads the committed public baseline from `apps/web/public/data/*.json`. These JSON files are the source for public static content such as landing sections, infrastructure, access points, announcements, messengers and the weather fallback. In production API mode, the same reviewed files provide the read-only public fallback if the API is unavailable; they do not replace a healthy API response.
- To publish a static-content change to every visitor, edit the relevant JSON file, review it, and commit it. A static bundle does not provide a shared server-side content editor.
- The static adapter can save selected demo/cabinet overlays to IndexedDB, with localStorage fallback. Those edits are private to that browser/profile, can be cleared with browser storage, are not written to Git, PostgreSQL or the official cooperative register, and must never be represented as an approved decision or official publication.
- In static mode, API-only operations (registration, authentication, server roles, protected documents, payments, official appeals, meetings/voting, member chat, forum writes, camera access and LiveKit call access) are unavailable or explicitly rejected by the adapter. A local preview of a cabinet is not proof that these server workflows are operational.
- `VITE_DATA_SOURCE=api` uses same-origin `/api` requests with `credentials: include`; the browser does not receive JWT secrets. The VPS web image is built for this mode. A successful `/api/health` response with `database: connected` proves only API-to-database connectivity, not end-to-end readiness of registration, permissions, documents, finance, chat or realtime.
- Public API exposure remains method-aware and explicitly allowlisted in `apps/api/src/middleware/public-routes.ts`. Never add a wildcard `/api/public/*` rule. Review each route and HTTP method separately, including data projection and privacy tests.
- GitHub Pages workflow builds the static preview artifact. Deployment is conditional on `ENABLE_GITHUB_PAGES=true`; a successful build with a skipped deploy job is not a live Pages website.


## Static + dynamic public delivery contract (approved 2026-12-28)

- The platform supports both a complete read-only static public presentation and the dynamic API/PostgreSQL presentation. This is one product with two data-delivery modes, not a demo mode.
- When API is healthy, public content, current weather, future meetings and registry statistics are taken from the live API. Published/empty states retain their explicit meaning; unpublished budgets are not replaced with invented figures.
- When API is unavailable or exceeds its bounded request timeout, the public page renders the committed public snapshot from `apps/web/public/data/*.json`, shows an offline notice and the snapshot timestamp. When API recovers, the next refresh returns to live API data.
- The snapshot is public and read-only. It must not contain private plot-holder details, account data, camera stream URLs, draft financial values, unpublished meeting records or protected documents.
- Protected workflows remain dynamic and server-authorized only: login/session, roles, payments, official appeals, documents requiring permissions, voting, member chat/forum writes, LiveKit and camera access. Static fallback must never simulate their success or write official data to browser storage.
- `apps/web/public/data/landing.json` is the canonical source for public legal registration identifiers and snapshot timestamp. `/data/landing.json` serves that file; `/landing.json` is a web-server alias to the same file, not a second copy.
- The official bank requisites in the bundled `payment-details` card are retained by the public API even if the editable announcements section is empty or contains an older copy. Other published announcements continue to follow the database section and its explicit publication state.
- Static and dynamic modes must render the same public organization facts and canonical bank requisites. The live API may add current published information but must not silently erase those canonical legal facts.
