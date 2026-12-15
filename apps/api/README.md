# API workspace

The current entrypoint exposes liveness (`/health`) and database readiness (`/ready`). Prisma-backed service modules are being assembled separately from HTTP routing:

- `services/billing.ts`: penalty and outstanding-balance arithmetic uses `Prisma.Decimal` only.
- `services/voting.ts`: transactionally checks the frozen eligibility snapshot, ACTIVE membership, cleared entry obligations, assigned gardener role, and the unique ballot key; appends an audit record.
- `services/calendar.ts`, `services/chat.ts`: persisted Prisma queries/mutations, not in-memory collections.
- `services/plots.ts`: reads plot status and verified tenures without inferring ownership.

The old Python routers are not copied: they use a different ORM/schema; the donor billing path converts money to float and assigns ownerless plots to the acting user; the donor polls use a different vote model; the old chat prototype stores messages in memory. HTTP auth/session routes and endpoint registration are not yet implemented. Do not treat this API as production-ready until those routes, cookie/JWT verification, authorization, migrations, and tests are completed.
