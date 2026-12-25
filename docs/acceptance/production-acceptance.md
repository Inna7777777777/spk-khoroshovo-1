# Production acceptance — СПК «ХОРОШОВО-1»

This checklist is intentionally read-only. It does not deploy, run migrations, create users,
send messages, upload documents, or change production data.

## 1. Current implementation audit (main at `cdc1a3e`)

- Guest access is controlled by `apps/api/src/middleware/public-routes.ts`, an exact
  path + method allowlist. The global `preHandler` authenticates every other request.
- `/api/public/announcements`, `/api/public/meetings`, `/api/public/infrastructure`,
  `/api/public/access-points`, and `/api/public/messengers` are not standalone API
  routes in the current server. Those collections are included in the public landing
  payload/section data; do not add speculative endpoints to the allowlist.
- `/api/meetings`, documents, camera settings, admin routes and private chat remain
  session-protected.
- Guest-chat POST is an intentional exception, separately protected by CAPTCHA,
  input validation, PII masking and rate limiting. It is not a read-only public GET.
- Session infrastructure failures return `503 AUTHENTICATION_UNAVAILABLE`; invalid
  or absent credentials on protected routes return 401.
- `/api/health` and `/api/ready` prove API-to-PostgreSQL connectivity only. They do
  not prove registration, role assignment, document permissions, chat or finance flows.
- Weather mapping accepts only `status: available` with finite current numeric values.
  A failed refresh must retain the last valid live weather rather than replace it with
  null or a static fallback.
- Finance values must continue to come from approved/publication-backed data. Keep
  unknown spend values null and show an honest empty state.

## 2. Exact public route allowlist

The current method-aware entries are:

| Path | Allowed methods |
|---|---|
| `/api/public/landing` | GET |
| `/api/weather` | GET |
| `/api/forum/topics` | GET |
| `/api/public/guest-chat/messages` | GET, POST (POST is CAPTCHA-gated) |
| `/api/health` | GET |
| `/api/ready` | GET |
| `/health` | GET |
| `/ready` | GET |
| `/api/auth/login` | POST |
| `/api/auth/mfa/verify` | POST |
| `/api/auth/register` | POST |
| `/api/auth/verify-contact` | POST |
| `/api/auth/captcha` | GET |
| `/api/auth/logout` | POST |
| `/api/auth/esia/status` | GET |
| `/api/auth/esia/start` | GET |
| `/api/auth/esia/callback` | GET |
| `/api/integrations/max/webhook` | POST |
| `/api/webhooks/max` | POST |
| `/api/webhooks/whatsapp` | GET, POST |
| `/api/payments/provider/webhook` | GET, POST |

Do not replace this with a prefix rule. Any new route requires an explicit security review.

## 3. Read-only curl acceptance

From a trusted workstation, after the intended version has been separately approved and
deployed, run:

```bash
BASE_URL=https://153-51-190-90.sslip.io bash scripts/check-public-api.sh
```

The script sends no cookie or authorization header. It expects 200 from the public GET
routes and 401/403 from protected GET routes. It additionally checks that
`/api/health` reports `database=connected`.

Equivalent spot checks:

```bash
curl -i https://153-51-190-90.sslip.io/api/public/landing
curl -i https://153-51-190-90.sslip.io/api/weather
curl -i https://153-51-190-90.sslip.io/api/forum/topics
curl -i https://153-51-190-90.sslip.io/api/public/guest-chat/messages
curl -i https://153-51-190-90.sslip.io/api/health
curl -i https://153-51-190-90.sslip.io/api/documents
curl -i https://153-51-190-90.sslip.io/api/portal/gate-cameras
curl -i https://153-51-190-90.sslip.io/api/admin/users
curl -i https://153-51-190-90.sslip.io/api/private-chat/conversations
```

Never treat a 200 health response as proof of the complete portal acceptance.

## 4. 15-minute manual acceptance

1. **Public home (2 min):** title remains readable at 360, 390 and 430 px; no horizontal
   page overflow; links and menu hover/focus remain teal; secondary hero CTA has readable
   contrast; high-contrast mode and reduced-motion mode work.
2. **Weather (1 min):** current temperature displays in °C, wind in km/h, precipitation
   in mm; update time is explicitly Moscow time. If live data is unavailable, the UI
   displays the configured fallback message. A refresh failure must not erase an already
   displayed valid forecast.
3. **Registration (2 min):** consent is mandatory; CAPTCHA and contact verification follow
   the configured project policy; a public registration cannot grant a privileged role.
4. **Authentication (2 min):** sign in, load `/api/auth/me`, open the assigned cabinet,
   sign out, then verify the session is rejected. Use a dedicated test account only.
5. **Roles (2 min):** verify a gardener, board/accounting role and administrator separately.
   Check that administrative permissions are not inherited by ordinary members.
6. **Documents (1 min):** guest is denied; a permitted user sees only documents allowed by
   the document access policy; upload/download is tested with a harmless test file.
7. **Forum/chat (1 min):** guest can read only the intentionally public feed; authenticated
   user can post/reply according to permissions; private conversations remain private.
8. **Cameras (1 min):** guest is denied and no RTSP/internal stream URL is rendered;
   authorized account sees only its permitted camera UI.
9. **Finance/content (1 min):** published values match approved documents; unknown actual
   spending remains blank/null; unpublished announcements, meetings and estimates show
   honest empty states.

Record the account role, browser/device, viewport, route, expected result and actual result
for every failed step. Do not place personal data or credentials in screenshots/issues.

## 5. PostgreSQL backup and restore status

The repository currently has guarded PostgreSQL backup/restore tooling and CI exercises
encrypted backup plus isolated restore. The production operations script currently
supports the configured backup backend via S3-compatible settings and age encryption.
It is **not yet a three-Google-Drive backup implementation**. Do not configure or run
an S3/Yandex destination as a substitute for the requested Google Drive copies.

Before enabling production backup:
- implement three independent Google Drive destinations with least-privilege OAuth/service
  identities, encrypted artifacts, checksums, retention and failure alerts;
- store credentials only in the VPS/GitHub secret stores, never in chat or Git;
- make the backup job fail if any required destination fails;
- restore into a disposable isolated PostgreSQL instance, compare schema/table inventory,
  row counts and critical audit data, then record the restore result.

A restore test must target a newly created disposable database/container, never the live
production database. Production backup/restore jobs and migrations require separate
explicit approval.

## 6. Docker/Caddy and Timeweb portability

The deployment remains Docker Compose based: PostgreSQL, API, web, Caddy, LiveKit and
MediaMTX use named volumes and an internal bridge network. For Timeweb, provision a
compatible Linux VM, Docker Engine + Compose plugin, DNS/TLS, firewall rules and persistent
volumes; transfer encrypted database and document-storage backups; restore and verify
on Timeweb before switching DNS. Keep the current VPS available for rollback until the
new host has passed the same acceptance checklist. Do not copy Yandex-specific services
or secrets into the portable stack.

## 7. CI gate before merge

Require all applicable checks to pass:
- workspace TypeScript/lint and API build;
- API unit/integration tests and web unit tests;
- web production build in static and API modes;
- Prisma schema/migration validation against disposable PostgreSQL;
- immutable audit/consent guard tests;
- encrypted backup + isolated restore test;
- MinIO storage integration test when storage code changes;
- shell syntax and Docker Compose configuration validation.

Production deploy, production migrations, live backup/restore and Yandex deployment are
separate guarded operations and are not part of pull-request CI.
