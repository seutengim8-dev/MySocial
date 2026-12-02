# MySocial Production Readiness Plan

This document tracks the work required before treating MySocial as a production social network. It is a plan, not a claim that the items below have been implemented or tested.

## Current architecture observed

- Express application serves the web client and API.
- PostgreSQL is currently used through a single JSONB row per collection (`mysocial_data`), rather than normalized per-entity tables.
- Each collection is also loaded into process memory and written back as a whole collection.
- Session storage uses PostgreSQL when `DATABASE_URL` is configured.
- Media storage can use Cloudinary.
- Email OTP, push notifications, WebRTC signaling, reports, and admin APIs are present.

## Release blockers to address

### P0 — Data integrity and availability
- [ ] Replace whole-collection JSONB read/modify/write persistence with transactional, row-level relational storage (or another concurrency-safe design).
- [x] Make awaited persistence failures reject to callers; fire-and-forget writes are logged (remaining route-level await coverage is still required).
- [ ] Add migrations, indexes, constraints, and a tested backup/restore procedure.
- [x] Verify database connectivity and stored collection shape during startup.\n- [ ] Add graceful shutdown and database connection/error handling.
- [ ] Verify the hosting plan's persistence, sleep, limits, and recovery characteristics.

### P0 — Security and privacy
- [ ] Review authorization for every API route, including ownership and group membership.
- [ ] Add CSRF protection appropriate to cookie-based sessions and validate Origin/Host on state-changing requests.
- [ ] Review session lifetime, cookie settings, secret rotation, and session invalidation.
- [ ] Add request-level rate limits for messaging, search, reports, calls, and other abuse-prone endpoints.
- [ ] Add input validation schemas and consistent output shaping.
- [ ] Review data retention, account deletion, privacy policy, consent and age-related requirements with qualified guidance before public launch.
- [ ] Ensure logs never contain passwords, OTPs, session IDs, tokens, or private message contents.

### P1 — Reliability and quality
- [ ] Add automated unit, API integration, and end-to-end tests.
- [ ] Add CI checks for linting, tests, dependency auditing, and build/deploy verification.
- [ ] Add structured logs, error monitoring, uptime checks, and operational alerts.
- [ ] Test concurrent users, reconnects, call signaling, media upload failures, and notification failures.
- [ ] Add pagination and bounded queries for feeds, conversations, admin lists, and search.
- [ ] Define recovery objectives and test backup restoration.

### P1 — Maintainability and deployment
- [ ] Separate routes, services, persistence, validation, and configuration into modules without changing behavior all at once.
- [ ] Separate static frontend delivery from the API while preserving the current public URL and API compatibility.
- [ ] Document environment variables and provide a safe example file with placeholders only.
- [ ] Pin and regularly update dependencies; add a lockfile and automated dependency review.
- [ ] Establish staging deployment and a rollback procedure.

## Recommended implementation sequence

1. Create a staging environment and capture the current behavior with smoke tests.
2. Fix database error propagation and introduce a migration-backed relational schema.
3. Migrate each feature from in-memory whole-collection writes to transactional repository methods.
4. Harden authentication, authorization, CSRF, validation, and rate limits.
5. Add observability, backup/restore drills, and load tests.
6. Split frontend hosting from the API only after API contracts and deployment checks are stable.

## Acceptance criteria for a production release

- No known critical/high security findings remain unresolved.
- Concurrent writes do not overwrite one another or silently disappear.
- Backups can be restored in a documented drill.
- Critical user journeys pass automated tests.
- Health checks, error monitoring, and rollback are operational.
- Privacy, terms, consent, and data-retention requirements have been reviewed for the actual launch jurisdictions.



## Step 1 implementation note (storage write safety)

The first incremental code change is on branch `step1-storage-hardening`:

- Writes to the same collection are serialized through a reusable queue.
- A failed write is logged and its returned promise rejects; a later write is still allowed to run.
- JSON serialization is captured when `save()` is called, rather than later when the queued callback executes.
- Startup checks PostgreSQL connectivity and refuses to load a collection whose JSONB payload is not an array.
- Added `npm test` with Node's built-in test runner and focused tests for queue ordering, independent collections, error propagation, and queue recovery.

Important limitations: this does **not** yet solve cross-instance lost updates caused by whole-collection JSONB replacement. Existing routes that call `save()` without awaiting it can only log a failed write; their HTTP response may already have succeeded. Those routes must be converted to await persistence or replaced with transactional repository operations before production. No database migration or existing user-data rewrite is included in this step.


## Step 2 implementation note (migration safety preparation)

Branch `step2-migration-safety` adds documentation only:

- `docs/DATABASE_MIGRATION_PLAN.md`: staged expand/backfill/verify/switch/contract approach, collection mapping, and rollback gates.
- `docs/DATABASE_BACKUP_RESTORE.md`: PostgreSQL backup and staging-restore runbook, including the separate Render disk / JSON file / media backup requirement.
- `docs/DATABASE_INVENTORY_TEMPLATE.md`: per-collection count, ID, orphan-reference, and verification worksheet.

No production database was accessed, no backup was created, no SQL migration was run, and no application storage behavior was changed. The actual migration remains blocked until the deployed source of truth is confirmed, backups are restored successfully to staging, and anonymized field-level inventories are complete.
