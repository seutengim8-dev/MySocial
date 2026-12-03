# Free Render Postgres backup runbook (MySocial)

## Important plan limitation

The inspected MySocial database is on Render's Free Postgres compute plan. Render's current documentation states that Free Postgres does not receive managed logical exports or point-in-time recovery. The dashboard's **Create export** flow is not available on Free. Use a client-side `pg_dump` export instead, or review a paid-plan upgrade before relying on managed recovery.

Official reference: https://render.com/docs/postgresql-backups

## Safety rules

- Do not paste the External Database URL, password, or any secret into GitHub, ChatGPT, screenshots, or a public terminal transcript.
- Do not run restore commands against the production database.
- Do not delete, suspend, or replace the current database until a separate restore has been verified and all services have been safely switched.
- Store the dump in a private location with access limited to the owner. It contains account and application data.
- The database's current external IP allow-list must permit the computer making the connection. Prefer a narrow temporary allow-list entry for the operator's current IP; do not leave broad public access enabled unnecessarily.

## Windows PowerShell: create a custom-format backup

Prerequisites: install PostgreSQL client tools compatible with PostgreSQL 18 and confirm `pg_dump --version` works.

1. In Render Dashboard, open the `mysocial-db` database and copy its **External Database URL** privately. Do not share it.
2. Open PowerShell on the computer where the backup should be stored.
3. Run the following. It prompts for the URL without echoing it into the console or placing it in the command history, then writes the dump to the current user's Desktop.

```powershell
$secureUrl = Read-Host "Paste the Render External Database URL (input hidden)" -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUrl)
try {
  $env:MYSQLSOCIAL_BACKUP_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
}

$backup = Join-Path $env:USERPROFILE "Desktop\mysocial-postgres-backup.dump"
pg_dump --format=custom --no-owner --no-privileges --file="$backup" --dbname="$env:MYSQLSOCIAL_BACKUP_URL"
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed; do not treat this as a valid backup." }

pg_restore --list "$backup" | Out-File -Encoding utf8 "$backup.list.txt"
if ($LASTEXITCODE -ne 0) { throw "Backup listing check failed." }

Get-Item $backup | Select-Object FullName, Length, LastWriteTime
Get-FileHash $backup -Algorithm SHA256
Remove-Item Env:MYSQLSOCIAL_BACKUP_URL
$secureUrl = $null
```

The backup file and its SHA-256 hash should be kept private. Do not commit either to Git.

## What to report back

Only report:
- whether `pg_dump` completed successfully,
- the backup file size,
- whether `pg_restore --list` completed successfully,
- the SHA-256 hash if desired.

Do not send the dump, database URL, password, or the contents of the backup listing.

## Restore verification (next gate)

A backup is not verified until it has been restored into a separate, empty test database and basic table/row checks pass. Do not run `pg_restore --clean` against the live MySocial database. The next step should use a local PostgreSQL 18 test database or a separately provisioned staging database, never the production database URL.

For a custom-format dump, the restore utility is `pg_restore`. Confirm the target is a new, empty test database before restoring. After restore, compare the schema and table/collection counts with the inventory in `LIVE_RENDER_DATABASE_INVENTORY_2026-12-02.md`. Counts may differ if the live app has received new activity since the inventory timestamp.

## Expiration

The live Render database inspection reported a Free database expiration of 2026-12-20T13:17:51Z. Recheck the current expiry in the Render Dashboard; do not assume it has been extended. A successful local dump is essential before any expiry, deletion, or replacement action.
