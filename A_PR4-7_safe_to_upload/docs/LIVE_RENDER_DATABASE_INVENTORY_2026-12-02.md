# Step 3: Live Render database inventory (2026-12-02)

## Scope and safety

This document records a read-only inspection of the Render resources and PostgreSQL schema available to the MySocial workspace on 2026-12-02.

- No rows containing user profile, message, token, or other personal content were read.
- No SQL writes, schema changes, backups, restores, deploys, or environment-variable changes were performed.
- Counts below are a point-in-time snapshot and can change as the live app is used.
- This is an inventory, not proof that a recoverable backup exists.

## Render resource snapshot

| Resource | Observed state |
|---|---|
| Web service | `MySocial` |
| Repository / branch | `seutengim8-dev/MySocial` / `main` |
| Web service plan | Free |
| Web service region | Oregon |
| Web service URL | `https://mysocial-ixb3.onrender.com` |
| PostgreSQL resource | `mysocial-db` |
| PostgreSQL version | 18 |
| PostgreSQL plan | Free |
| PostgreSQL region | Oregon |
| PostgreSQL status | Available |
| PostgreSQL expiration shown by Render | 2026-12-20T13:17:51Z |
| High availability | Disabled |
| Managed connection pool | None |
| External IP allow-list | `0.0.0.0/0` |

The service and database are in the same Render workspace and region. This is compatible with using Render's internal database URL, but this inspection did not read service secret values and therefore does **not** independently prove which connection URL is configured in the service.

## Live database schema

The read-only `information_schema.columns` query returned two application tables:

### `public.mysocial_data`

- `collection`: text
- `payload`: jsonb
- `updated_at`: timestamp with time zone

### `public.mysocial_sessions`

- `sid`: character varying
- `sess`: json
- `expire`: timestamp without time zone

No normalized relational application tables were present in the inspected schema. This confirms the current JSONB collection storage model is still active.

## Collection inventory snapshot

Counts were obtained using `jsonb_array_length(payload)` only. Payload contents were not selected.

| Collection | Items |
|---|---:|
| adminLogs | 0 |
| alarms | 0 |
| blocks | 0 |
| calls | 7 |
| deviceTokens | 0 |
| friends | 4 |
| groupMessages | 0 |
| groups | 0 |
| messages | 53 |
| presence | 5 |
| pushSubscriptions | 4 |
| reels | 0 |
| reports | 0 |
| selfMessages | 2 |
| users | 8 |
| **Total** | **83** |

The 83 total is the sum of collection item counts at inspection time, not a count of unique people or a guarantee that all application data lives in PostgreSQL. The session table was not included in this sum.

## Findings and risks

1. **Time-critical database expiry:** Render currently reports the Free PostgreSQL instance expiring at 2026-12-20T13:17:51Z. Confirm the current Dashboard expiry and available continuation/upgrade/backup options before that deadline. Do not assume the database will remain available indefinitely.
2. **No verified backup:** No backup or restore test was performed as part of this inspection. Treat backup status as unverified until a dump or provider snapshot is confirmed and a restore is tested on a separate database.
3. **JSONB remains the source model:** The application data is still stored as whole-collection JSONB arrays. Do not begin destructive conversion or delete the old table.
4. **Potential public network exposure:** The database metadata shows an external IP allow-list of `0.0.0.0/0`. Review whether external access is needed. Narrowing the allow-list must be coordinated with the app's actual connection path and any authorized admin access; do not change it blindly.
5. **Service connection not independently proven:** The app and database are co-located in the same workspace and region, but secret environment values were intentionally not retrieved. Confirm the service uses the internal connection string without sharing credentials.
6. **JSON files may be another data copy:** The repository's `data/*.json` files and any Render persistent disk still need separate inventory. The database counts alone do not prove they are redundant or safe to discard.
7. **No normalized migration readiness yet:** Field-level schemas, uniqueness rules, relationship integrity, and duplicate/missing IDs still need anonymized inventory and validation.

## Required gates before Step 4

- [ ] Confirm the current PostgreSQL expiry date and the supported way to keep the database beyond it.
- [ ] Create a protected backup/export and record its timestamp, size, and checksum.
- [ ] Restore that backup into a separate staging database and verify the restore.
- [ ] Confirm the backend's configured database connection uses the internal URL (without exposing secrets).
- [ ] Inventory the Render disk and repository JSON files separately; identify the authoritative copy for each collection.
- [ ] Complete anonymized field-level inventory for all 15 collections.
- [ ] Define duplicate-ID, missing-ID, orphan-reference, and rollback checks.
- [ ] Only then draft executable, idempotent migration SQL for staging.

## Next action

The immediate next action is to resolve the database expiration and produce a verified backup/restore. Relational migration SQL is intentionally deferred until those gates are complete.
