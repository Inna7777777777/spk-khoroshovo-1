# Offline-first v1: architecture proposal for DataAdapter

**Status:** proposal / implementation gate  
**Scope:** browser data layer shared by `static` and `api` modes  
**Baseline:** current `apps/web/src/lib/dataAdapter.ts`, IndexedDB overlay DB `spk-khoroshovo-data-v1`, `BroadcastChannel`/storage notifications, `apps/web/public/sw.js`  
**Non-goals of this proposal PR:** no production changes, no database migration, no automatic replay of existing writes, no change to payment or voting semantics.

## 1. Goals and invariants

1. Keep `dataAdapter.ts` as the single application-facing data contract. UI components must not open IndexedDB, Cache Storage, or the outbox directly.
2. In API mode, the server/PostgreSQL remains canonical. A local write is never presented as server-confirmed until the server acknowledges it.
3. In static mode, preserve the existing public JSON + local overlay behavior. Do not silently turn static overlays into API commands.
4. Persist eligible offline edits in IndexedDB and replay them in deterministic order after reconnect, with idempotency and optimistic concurrency.
5. Cache only the public application shell and explicitly allowlisted public GET data. Never cache authenticated responses, private chat, documents, credentials, tokens, payment data, or personal data in the Service Worker Cache API.
6. Do not queue irreversible/high-impact actions: payments, payment status changes, legally significant vote submission, role/permission changes, member/plot ownership changes, document publication/deletion, consent withdrawal, and account/security actions. Such flows may save a clearly labelled local draft only where the feature explicitly supports drafts.
7. Every pending/conflicted/failed command remains visible and recoverable; no silent dropping, blind retry loops, or last-write-wins based only on client clocks.

## 2. Target architecture

```text
UI
 └─ DataAdapter (stable public API)
     ├─ API transport ─────────────── server (canonical)
     ├─ Static provider ───────────── public JSON + current overlay
     └─ OfflineCoordinator
         ├─ VersionedReadCache (IndexedDB)
         ├─ OutboxRepository (IndexedDB)
         ├─ SyncEngine (online + explicit retry)
         ├─ ConflictResolver (pure deterministic policy)
         └─ Cross-tab lease / notifications

Service Worker
 └─ versioned public app-shell cache only (HTML + hashed build assets)
```

The Service Worker is a delivery/offline-shell layer, not a second data database. The IndexedDB cache/outbox is owned by the DataAdapter layer.

## 3. IndexedDB schema and versioning

Introduce a new database version through an explicit upgrade path. Do not delete or rename the existing `overlays` store. The migration must be additive and preserve all current overlay records.

Proposed stores:

| Store | Key | Purpose |
| --- | --- | --- |
| `overlays` | existing key | Backward-compatible static-mode local overlays |
| `readCache` | `[mode, collection, cacheKey]` | Versioned snapshots and public/API read models |
| `outbox` | `commandId` | Durable eligible API mutations awaiting acknowledgement |
| `syncMeta` | `key` | schema version, last successful sync, lease and diagnostics |

A `readCache` record contains: `mode`, `collection`, `cacheKey`, `payload`, `serverVersion` (opaque ETag/revision or monotonic integer), `fetchedAt`, `expiresAt`, `visibility` (`public` or `private-session`), and `schemaVersion`. Private-session records must be scoped to a non-secret user/session partition and cleared on logout/account switch; they are not eligible for SW caching. Prefer not to persist private data until a specific feature demonstrates a need.

An outbox command contains: `commandId`, `idempotencyKey`, `collection`, `operation`, `entityId`, `payload`, `baseVersion`, `createdAt`, `updatedAt`, `attemptCount`, `nextAttemptAt`, `status`, optional `dependsOn`, and a stable error code. Do not persist bearer tokens, cookies, CAPTCHA answers/tokens, or arbitrary request headers in a command.

Statuses: `pending`, `sending`, `blocked`, `conflict`, `failed-retryable`, `failed-terminal`, `confirmed`. Keep confirmed records only for a bounded audit/debug retention window, then prune them transactionally.

## 4. Version and concurrency contract

- Server responses for mutable entities must expose an opaque revision/ETag or monotonic `version`.
- An update command carries the exact `baseVersion` observed when the user edited the entity.
- The transport sends `If-Match` (or a documented equivalent) and a stable idempotency key.
- The server stores idempotency outcomes per authenticated actor + key + request fingerprint. Replaying the same key/fingerprint returns the original outcome; reusing a key with a different fingerprint is rejected.
- A stale base version returns a structured conflict (HTTP 409 or 412) with the current server representation/version. No implicit overwrite.
- If an endpoint has no idempotency and version contract, it is not eligible for automatic outbox replay.

Client wall-clock timestamps are for display and ordering local commands only. They are not concurrency versions.

## 5. Conflict Resolver policy

Implement the resolver as a pure function with no network, storage, or UI side effects. Inputs: base snapshot, local intent, current server snapshot, declared merge policy and version metadata. Output: `clean`, `auto-merged`, or `needs-user`, with a field-level explanation.

Initial policies:

- `server-authoritative`: server wins; local command becomes conflict and user sees the refreshed server value.
- `non-overlapping-fields`: auto-merge only when local and server changed disjoint, explicitly allowlisted fields relative to the same base version.
- `user-choice`: show base/local/server values and require an explicit user decision; never silently choose local.
- `append-only`: only for server-supported append operations with idempotency; never emulate append by replacing a whole array.
- `manual-only`: no automatic merge or replay.

Do not use generic JSON deep-merge for arbitrary entities. Never auto-merge permissions, money, payment state, votes, ownership, legal documents, or consent records.

## 6. Sync engine

1. On startup/reconnect, refresh connectivity state and acquire a short IndexedDB lease so only one tab drains the queue.
2. Read due commands in stable dependency order; re-check that the command is still eligible and the authenticated actor matches its recorded non-secret scope.
3. Send one command at a time initially, with idempotency key and base version.
4. On success, atomically mark confirmed and update/invalidate the corresponding read-cache entry.
5. On network failure, retain the command and schedule bounded exponential backoff with jitter; do not increment attempts for an operation known not to have left the client.
6. On 401/403, mark blocked and stop the queue; never retry under another account or elevate permissions.
7. On 409/412, fetch current server state and run ConflictResolver. Auto-merge only under the explicit policy above; otherwise mark conflict for user review.
8. On validation/terminal 4xx, mark failed-terminal and show a recoverable explanation. Do not retry forever.
9. Broadcast state changes to other tabs; the lease expires safely if a tab crashes.

Background Sync may be an optimization, not a correctness dependency. Foreground reconnect/startup sync must work in browsers without Background Sync.

## 7. Service Worker app-shell cache

Replace the current pass-through/update-only behavior only after a generated asset manifest is available. Vite build should emit a deterministic manifest of the HTML entry and hashed JS/CSS/font/icon assets; the worker must not guess hashed filenames.

- Cache name: `spk-shell-<build-id>`; retain the active shell and at most one previous shell for rollback/offline update safety.
- Install: fetch the manifest and required same-origin shell assets; fail installation rather than activate a partial shell.
- Activate: delete only older caches with the `spk-shell-` prefix; do not delete unrelated application caches.
- Navigation: network-first for same-origin public navigation, with cached `index.html` fallback on network failure.
- Hashed static assets: cache-first, immutable build URLs.
- Runtime config: network-only, no-store.
- `/api/**`, auth/session/CAPTCHA, private routes and all non-GET requests: network-only and never Cache API stored.
- Do not call `skipWaiting()` unconditionally. Use an explicit update-ready handoff so an open form is not interrupted by an activation.
- Offline fallback must clearly indicate that data may be stale and that server writes are not confirmed.

## 8. DataAdapter integration boundary

Add an internal `OfflineCoordinator` dependency behind the existing adapter. Preserve public method signatures initially. Read methods may return a cached value only with an explicit freshness/source envelope or an adapter option that lets the UI display stale state. Do not silently change existing return types.

Mutation methods are classified endpoint-by-endpoint:

- eligible: low-risk, user-owned editable drafts or notes only after the API endpoint supports idempotency + versions;
- draft-only: content that can be safely retained locally but must be submitted explicitly when online;
- online-only: all high-impact and security-sensitive operations.

The static provider continues to write to `overlays`. API provider writes do not write an overlay pretending to be canonical state. A confirmed API response updates the cache; an offline-queued command is shown as pending, not saved/approved.

## 9. Rollout plan

**Phase A — contracts and storage:** define typed records, additive IndexedDB upgrade, repository unit tests, migration-preservation tests. No queue integration.

**Phase B — public read cache:** allowlist public GET collections, TTL/version handling, stale UI state, cache invalidation on realtime/poll notifications. No private data.

**Phase C — server prerequisites:** add version + idempotency contracts only to selected low-risk endpoints, with server tests and audit coverage. Do not add broad middleware that changes all routes.

**Phase D — outbox and conflict handling:** opt in one low-risk edit flow, then test duplicate delivery, multi-tab contention, logout/account switch, conflict and recovery cases.

**Phase E — app shell:** generate build asset manifest, implement versioned shell cache and offline navigation fallback, test upgrade/rollback and cache boundaries.

Each phase is a separate reviewable change. No production DB migration or deployment is implied by this proposal.

## 10. Acceptance and security test matrix

- Existing `overlays` survive every IndexedDB upgrade and static-mode behavior remains unchanged.
- Two tabs cannot send the same command concurrently; duplicate delivery is idempotent.
- Replayed command with same key/fingerprint returns the original result; key reuse with changed payload is rejected.
- Stale entity version produces conflict; disjoint-field merge is tested only for explicitly allowlisted fields.
- 401/403 blocks queue; logout/account switch prevents cross-account replay.
- Payments, votes, permissions, ownership, consent, document publication and deletion never enter the automatic outbox.
- Service Worker never stores `/api/**`, auth, CAPTCHA, private data, or non-GET responses.
- Shell install is atomic; old shell remains available during a failed update.
- Offline UI distinguishes cached/stale, local draft, pending command, conflict, and server-confirmed states.
- No operation is reported as completed until the server acknowledgement is received.

## 11. Open implementation prerequisites

1. Inventory and select the first low-risk API mutation endpoint.
2. Confirm API version field/ETag conventions and idempotency storage/retention.
3. Define logout/account-switch cleanup behavior for any private read cache.
4. Add Vite-generated shell manifest and decide the update-ready UI.
5. Add browser-level tests (including offline/online transitions and service-worker lifecycle) before enabling automatic replay.
