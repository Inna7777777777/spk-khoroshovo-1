# SPK automation roadmap

## Principles

Infrastructure automation is portable and declarative: scripts, Compose files, systemd units and monitoring configuration live in Git. Secrets and operational data remain on the host or in a secret manager. Monitoring is opt-in and intended for the 4 GiB Timeweb destination, not the current 1.918 GiB Yandex VM.

Business workflows are separate reviewed PRs. They must not change current dues, accounting rules, member/plot rights, source-of-truth records or production behavior as part of infrastructure work.

## Infrastructure foundation in this PR

- Separate Prometheus, Grafana, Alertmanager, node-exporter, cAdvisor and blackbox-exporter stack.
- HTTPS checks for home, API health/readiness and CAPTCHA endpoint.
- Host disk/RAM, container lifecycle, TLS expiry and backup freshness alerts.
- Bounded watchdog, safe image/cache cleanup and diagnostic report.
- PostgreSQL custom-format backup, S3-compatible upload and isolated restore test.
- systemd timers are supplied but are not enabled automatically.

## Business automation scaffold (dry-run only)

The isolated `deploy/business-automation/` package now provides file-based previews for accruals, statement reconciliation, derived debt registers, aggregate reports, meeting-decision tracking and reminder candidates. It does not connect to PostgreSQL, alter schema/API, post entries or send messages. CSV inputs must be reviewed exports; no tariff or member data is bundled. See its README and tests.

Production integrations and write operations remain future, separately approved work.

1. **Membership and target contributions accruals:** formalize approved rates, effective dates, eligibility and rounding from authoritative meeting decisions; generate preview batches first; require board-authorized approval before posting.
2. **Bank statement reconciliation:** import supported bank exports into staging, deduplicate by stable transaction identifiers, match payments to member/plot references, and retain unmatched items for human review. Never infer payer identity from amount alone.
3. **Debt register:** derive a dated, auditable view from approved accruals and reconciled payments; separate principal, periods, corrections and dispute status. No automatic legal claims or penalties.
4. **Meeting decision control:** register each adopted decision with protocol reference, responsible person, due date, evidence and status; flag overdue tasks without changing the decision itself.
5. **Reminders:** configurable schedules through approved channels, contact preferences, delivery audit and no disclosure of another member's data.

## Delivery gates

Each business PR requires a domain owner, approved source documents, data-protection review, migration/rollback plan, deterministic tests, audit trail and explicit acceptance of preview output before writes. No AI agent may autonomously change balances, rights, tariffs or meeting decisions.
