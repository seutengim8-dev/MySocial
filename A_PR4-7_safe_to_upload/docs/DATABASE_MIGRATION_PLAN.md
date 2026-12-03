# MySocial database migration plan (Step 2)

Status: design only. Nothing in this document has been applied to a database.

## 1. Current storage model

The current server loads these collections into process memory:

`users`, `messages`, `friends`, `groups`, `groupMessages`, `reports`, `blocks`, `reels`, `calls`, `presence`, `selfMessages`, `alarms`, `pushSubscriptions`, `deviceTokens`, `adminLogs`.

When PostgreSQL is configured, each collection is stored as one row in `mysocial_data` with a JSONB array in `payload`. The server reads a whole collection and writes the whole array back. This is not a safe multi-writer data model: concurrent requests or multiple server instances can overwrite each other's changes.

The application also creates/loads `data/*.json` files before PostgreSQL initialization. Those files may be a separate copy of data and must be inventoried and backed up; do not assume PostgreSQL is the only copy.

## 2. Migration goals and non-goals

Goals:
- Preserve every existing record and its original identifier.
- Make the migration repeatable and verifiable.
- Keep the old JSONB source intact until the new tables pass validation and a rollback window has elapsed.
- Move writes to row-level transactions/constraints before running multiple app instances.
- Avoid downtime or data loss through a staged expand/backfill/verify/switch/contract process.

Non-goals for this step:
- No production database connection, backup, restore, migration, or data deletion.
- No application reads/writes are switched to new tables.
- No assumption that every legacy record has all expected fields.

## 3. Proposed table mapping

| Existing collection | Proposed table | Candidate relationship / key columns |
|---|---|---|
| users | app_users | id, email, role, suspended, email_verified, created_at |
| messages | messages | id, from_user_id, to_user_id, created_at, read_at, deleted_at |
| friends | friendships | id, from_user_id, to_user_id, status, created_at |
| groups | chat_groups | id, owner_user_id, created_at |
| groupMessages | group_messages | id, group_id, sender_user_id, created_at |
| reports | user_reports | id, reporter_user_id, reported_user_id, status, created_at |
| blocks | user_blocks | id or owner/target pair, owner_user_id, target_user_id |
| reels | reels | id, user_id, created_at |
| calls | calls | id, from_user_id, to_user_id, status, created_at |
| presence | user_presence | user_id, last_seen |
| selfMessages | self_messages | id, user_id, created_at |
| alarms | alarms | id, user_id, fire_at |
| pushSubscriptions | push_subscriptions | id, user_id, endpoint |
| deviceTokens | device_tokens | id, user_id, platform, token |
| adminLogs | admin_logs | id, actor_user_id, action, target, created_at |

Exact column types, nullable rules, indexes, and uniqueness rules must be confirmed against all write paths and real anonymized data before DDL is finalized. Preserve the original full object in a `legacy_payload JSONB NOT NULL` column during the compatibility phase so fields not yet modeled are not discarded. Do not store password hashes, tokens, or private message contents in migration logs.

## 4. Required migration phases

### Phase A — inventory and backup (must happen first)
1. Identify the exact production PostgreSQL instance used by the deployed Render service; do not infer it from a local `.env`.
2. Record database provider, database name, PostgreSQL version, region, storage/backup policy, and who can access it. Never commit credentials or dump files to Git.
3. Back up PostgreSQL in provider-supported format (or a custom-format `pg_dump`) and verify the archive can be listed and restored into a separate staging database.
4. Separately back up `data/*.json` from the deployed persistent disk, if present, plus user-uploaded media or the Cloudinary account metadata needed to retain media references.
5. Record timestamps, backup locations, checksums, and restore-test results. A backup is not verified until a restore test succeeds.

### Phase B — additive schema
1. Add a schema migration ledger with a unique migration version.
2. Create new tables alongside `mysocial_data`; do not rename, truncate, or drop the old table.
3. Start with primary keys and carefully verified indexes. Add foreign keys/unique constraints only after the source data has passed orphan and duplicate checks.
4. Keep each migration transactional where PostgreSQL supports it. Make migration scripts safe to detect an already-applied version.

### Phase C — backfill
1. Read a consistent snapshot of each JSONB collection.
2. Transform records deterministically, preserving IDs and original objects in `legacy_payload`.
3. Use bounded batches and idempotent upserts keyed by original IDs.
4. Record per-collection source count, inserted count, updated count, rejected count, and rejected record identifiers (not private content).
5. Never delete or mutate the JSONB source during backfill.

### Phase D — verification
For every collection, compare:
- source count vs target count;
- distinct IDs and duplicate IDs;
- required relationship references and orphan counts;
- required fields, timestamps, enum/status values, and JSON validity;
- selected deterministic checksums over stable, non-secret fields;
- application-level behavior using staging accounts and test data.

A count match alone is not sufficient. Any unexplained mismatch blocks cutover.

### Phase E — application cutover
1. Introduce a repository/data-access layer so route handlers no longer mutate shared arrays directly.
2. Move one low-risk collection at a time to transactional row-level writes.
3. During any dual-write window, define one authoritative source and reconcile failures; do not allow untracked best-effort writes.
4. Test concurrent updates, retries, duplicate requests, account deletion, and rollback in staging.
5. Switch reads only after shadow-read comparisons match. Keep the old source read-only through the agreed rollback window.

### Phase F — contract
Only after a documented rollback window, verified backups, and explicit approval:
- stop dual writes;
- archive the old JSONB data;
- remove obsolete code/schema in a separate reviewed migration.

## 5. Cutover / rollback gates

Do not cut over if any of these are true:
- no verified backup and restore test;
- unknown source of truth between PostgreSQL and `data/*.json`;
- any unexplained record-count, ID, relationship, or checksum mismatch;
- app code still writes directly to in-memory arrays without a repository transaction;
- staging tests fail or rollback has not been rehearsed.

Rollback must switch the application back to the old source without deleting the new tables. If writes occurred after cutover, reconcile them before switching back; simply pointing old code at an older snapshot would lose those writes.

## 6. Next engineering step

Before writing executable SQL, complete a field-level inventory from every route and inspect anonymized shape samples from each collection. Then finalize DDL and migration scripts with staging-only fixtures. No real user data should be pasted into issues, PRs, or chat.
