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

In API mode, `/api/public/landing` returns the bundled read-only public baseline if individual database sections are missing or the database read is temporarily unavailable. The frontend also loads the same-origin public JSON baseline with a bounded timeout and displays it when the API is unreachable, with a visible refresh warning. This prevents an indefinite loading screen without silently writing fallback values into the database.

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
