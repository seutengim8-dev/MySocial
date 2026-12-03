# Step 1 — Storage write safety

Branch: `step1-storage-hardening`

## Included

- Serialize writes per collection.
- Recover the queue after a failed write so later writes are not permanently blocked.
- Return a rejecting promise on persistence failure; log failures even when a legacy call site does not await the promise.
- Capture the JSON snapshot when `save()` is invoked.
- Check PostgreSQL connectivity at startup.
- Reject startup if a stored collection payload is not an array.
- Add focused tests using Node's built-in test runner.

## Not included

- No schema migration and no conversion of the JSONB collections to relational tables.
- No backup, restore, or production database operation.
- No guarantee against lost updates from multiple server instances: the current whole-collection JSONB model remains unsafe for concurrent writers across instances.
- Legacy routes that do not await `save()` may still return success before persistence finishes. The write failure is logged, but route-level handling still needs to be completed.

## Before merging/deploying

1. Run `npm test` and `node --check server.js`.
2. Verify the diff and CI results.
3. Take and verify a database backup before any future schema/data migration.
4. Test against a staging PostgreSQL database before production deployment.
