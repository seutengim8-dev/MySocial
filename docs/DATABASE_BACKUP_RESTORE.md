# MySocial backup and restore runbook (Step 2)

This is a procedure draft, not evidence that a backup exists. No production database has been accessed or changed.

## What must be protected

1. PostgreSQL database, including `mysocial_data` and `connect-pg-simple` session storage.
2. The deployed Render persistent disk, especially `data/*.json` if it exists and any locally stored uploads.
3. Cloudinary media assets and account/configuration metadata if Cloudinary is enabled.
4. Deployment configuration and secret names/ownership. Never export secret values into Git or a shared document.

## Before taking a backup

- Confirm the production database from the Render service's private environment settings. Do not paste `DATABASE_URL` into chat, GitHub, terminal screenshots, or issue comments.
- Confirm whether the service uses Render disk storage and where it is mounted.
- Record the date/time in UTC, provider, database name, PostgreSQL major version, and operator.
- Use the provider's managed backup/snapshot feature where available. If using `pg_dump`, use a version compatible with the server and store the archive in encrypted, access-controlled storage outside this repository.

## PostgreSQL custom-format example

Run only after confirming the target and destination. Keep the connection string in a protected environment variable; do not hardcode it in a script or commit it.

```bash
umask 077
: "${DATABASE_URL:?Set DATABASE_URL securely first}"
pg_dump --format=custom --no-owner --no-acl --dbname="$DATABASE_URL" --file="mysocial-$(date -u +%Y%m%dT%H%M%SZ).dump"
```

The dump contains private user data and must be treated as highly sensitive. Do not upload it to GitHub or send it in chat.

## Verify archive integrity

```bash
pg_restore --list mysocial-YYYYMMDDTHHMMSSZ.dump
sha256sum mysocial-YYYYMMDDTHHMMSSZ.dump
```

Listing the archive is a basic integrity check only. A restore test into a separate, empty staging database is required before calling the backup verified:

```bash
: "${STAGING_DATABASE_URL:?Set a separate staging database URL}"
pg_restore --clean --if-exists --no-owner --no-acl --dbname="$STAGING_DATABASE_URL" mysocial-YYYYMMDDTHHMMSSZ.dump
```

Do not run the restore command against production. Confirm the staging database is disposable and separate before executing it.

## Restore acceptance checklist

- [ ] Restore completed into a separate staging database.
- [ ] Tables and row counts inspected.
- [ ] Application can start against staging with production secrets excluded/replaced.
- [ ] Login, message, friend, group, report, reel metadata, call, alarm, and push-token flows checked with test accounts.
- [ ] Media references checked without exposing actual user media.
- [ ] Backup archive checksum recorded.
- [ ] Backup and staging copy access restricted; retention/deletion policy recorded.

## Important

- A PostgreSQL dump does not include files stored on Render disk or external Cloudinary media.
- A GitHub repository is not a database backup.
- Do not create or run a production migration until the backup has passed a staging restore test and the data source-of-truth question is resolved.
