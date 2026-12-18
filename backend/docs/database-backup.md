# Database backup and recovery

Relay stores accounts, password hashes, encrypted infrastructure credentials,
incident state, notification history and other workspace data in the SQLite
`workspace.db` file (local installations) or the MongoDB `workspace` collection
(Compose and external MongoDB). A backup contains sensitive data even when the
infrastructure credentials themselves are already encrypted.

## Configure private backup storage

Set these values **only in a private maintenance environment or ignored .env**:

| Setting | Purpose |
| --- | --- |
| `BACKUP_KEY` | Separate, randomly generated 32-byte (64 hex characters) AES-256-GCM key |
| `VAULT_KEY` | Original infrastructure-credential key; SQLite can read the existing private `.vault-key` if it is not supplied as an environment variable |
| `BACKUP_DIR` | Private dedicated directory, default `./backups` (0700 on Unix; set equivalent restricted ACLs on Windows) |
| `BACKUP_RETENTION` | Keep the latest N generated files (1–100, default 7) |
| `SQLITE_PATH` | Optional SQLite **backup source** path, default `workspace.db`; does not change the application database path |
| `MONGO_URL` | Existing MongoDB source URL, when backing up MongoDB |
| `MONGO_RESTORE_URL` | Explicit URL for a separate, empty MongoDB recovery database; only used during restore |

Generate a backup key locally (save the result in your secret manager; never
paste production keys into logs or commit them):

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep both the original vault key and backup key in secure off-host storage,
separate from backups. The vault key is **not** embedded in the backup; a
fingerprint confirms that the original key is present. Without the backup key
the archive cannot be decrypted, and without the original vault key the stored
connection credentials cannot be recovered. If you rotate keys, keep the old
keys needed for retained backups, with controlled access.

The backup utility writes a credential-checked, authenticated encrypted
`.relay-backup` file, verifies the new file before publishing it atomically,
and only then removes older generated backups beyond the retention count.
Each operation has a 64 MiB source-data limit. A dedicated larger-scale backup
solution is necessary for larger databases. Backups do not include application
configuration, databases outside Relay's workspace collection, infrastructure
state, or external integrations; preserve relevant configuration securely
and separately.

## Local SQLite backups

Run from the backend directory after installation:

```bash
npm run db:backup -- create
npm run db:backup -- verify "./backups/relay-<generated-name>.relay-backup"
```

The SQLite online backup API reads a consistent snapshot, including committed
changes in a write-ahead log. It does not copy the live database file directly.
Backup creation does not change the source. It checks SQLite integrity and
workspace document structure before publishing. Never use this utility against
an in-memory database.

For automatic local backups, configure your OS's task scheduler. Example for a
single Linux installation with private `backend/.env` and off-host copying set
up by its operator (replace the paths and administrator's preferred schedule):

```cron
0 2 * * * cd /opt/relay/backend && /usr/bin/flock -n /opt/relay/backend/backups/.sqlite-backup.lock /usr/bin/node scripts/database-backup.js create
```

Create the default private `backups` directory first (`mkdir -m 700 backups`); adjust the lock path if using a different directory. Do not run concurrent backup jobs sharing the same destination. Keep the
scheduler's environment and logs private, alert on a nonzero exit, and check
the age of the latest successful backup. On Windows, use Task Scheduler, a
private Windows directory and the same CLI command from `backend`.

## MongoDB backups

The built-in MongoDB backup is a maintenance snapshot of Relay's one
`workspace` collection, preserving BSON values, including dates. It does **not**
provide a cross-document snapshot with concurrent writers on standalone MongoDB.
Stop every Relay API process, worker and external process that could write to
the source before backing up. MongoDB's TTL monitor may still expire transient
records. Do not use this method as a live point-in-time backup of a busy
database; use the database provider's supported snapshot method for that.

Build the dedicated maintenance container before scheduling the first Compose backup:

```bash
docker compose --profile maintenance build backup
bash deploy/backup/compose-backup.sh --confirm-exclusive-writer
```

The script briefly stops the bundled Relay service if running, backs up the
quiescent database, and restarts Relay. It cannot stop or detect external
writers or other replicas: the operator's explicit confirmation is mandatory.
If the script or host is interrupted, confirm whether Relay needs to be
restarted before assuming the service is healthy. It stores archives in the
dedicated backup volume, not Relay's application data volume.

Example scheduled job for the single-writer Compose installation:

```cron
0 2 * * * cd /opt/relay && /bin/bash deploy/backup/compose-backup.sh --confirm-exclusive-writer
```

For MongoDB without Compose, stop writers yourself, retain the same original
vault key and private backup key in the dedicated maintenance environment,
then run:

```bash
npm run db:backup -- create --writers-stopped
```

For the default Compose backup volume, verify a generated archive without
starting Relay:

```bash
docker compose run --rm --no-deps backup node scripts/database-backup.js verify "/app/backups/relay-<generated-name>.relay-backup"
```

Copy encrypted archives off-host using your protected deployment backup process
and keep an independent retention policy there. A named volume on the same
machine is not disaster recovery; a disk failure or deletion of the Docker
volumes can also remove the backups. Do not use `docker compose down -v` to
stop Relay during maintenance.

## Recovery drill (restore into new storage only)

Before recovering:

1. Stop all writers to the destination. Keep all external notifications and
   outbound infrastructure management disabled while validating the recovered
   workspace. Do not replace or delete an existing database.
2. Obtain the correct original vault key and backup key, and verify the archive.
   Document the backup's timestamp; later changes are not represented.
3. Restore to a new target. There is no force-overwrite option.

For SQLite:

```bash
npm run db:backup -- verify /secure/location/archive.relay-backup
npm run db:backup -- restore /secure/location/archive.relay-backup /secure/recovery/restored.db
```

The utility requires a new destination and no existing SQLite sidecar files,
and publishes the validated database without overwriting another file.
After inspecting the restored database in isolation, an administrator may
point a separate installation at a copy, or stop the original service, preserve
the current database and all sidecars, and install the recovered file as
`workspace.db` with restrictive permissions next to the original vault key.
Do not replace a database file under a running application.

For MongoDB, provision a **new dedicated empty database** on a trusted
destination. Set `MONGO_RESTORE_URL` privately with its new database name,
and an account allowed to create and populate collections and indexes there.
Use a name different from the source database. Run from `backend`:

```bash
npm run db:backup -- restore /secure/location/archive.relay-backup relay_recovered --writers-stopped
```

A MongoDB recovery creates a unique restoration marker and the new workspace
collection, checks document counts and builds its indexes. Expired TTL
records may be removed by MongoDB as the TTL index is activated. If an error
occurs, the Relay backend refuses to open a target with an incomplete recovery
marker. Keep any partial recovery target offline; the tool never drops or
overwrites that target. Use a different empty recovery target for retrying
after investigating the failure.

## Security during restoration

To avoid replaying transient security operations, recovery removes stored login
sessions, team membership grants, one-time account recovery/verification links and pending infrastructure
action approvals. It cancels pending, retrying and sending notification jobs,
clears pending incident outbox entries and disables write-enabled infrastructure
connections until they are explicitly reviewed and reconnected. These changes
apply only to the restored copy, not the encrypted backup or original database.

A backup can predate a password change, revoked infrastructure credential,
deleted account or incident alert. Review security events and all account
and connection changes since the backup; rotate stale credentials and passwords,
revoke access to deleted users and re-pair connectors when needed. Keep
`INCIDENT_EMAIL_ALERTS=false` until the restored state and alert history
are reviewed. Backups are a recovery point, not an external revocation ledger,
and old durable state can still recreate incidents after monitoring resumes.
Verify the correct user can access the correct workspace, stored connection
credentials can be decrypted, notifications are not unexpectedly delivered,
and the system is healthy before routing production traffic to the recovery.

Both the SQLite native backup and SQLite restoration require a private temporary
directory for an unencrypted snapshot; files are removed on success and normal
failure. A machine crash or abrupt kill may leave a `.relay-private-*`
directory behind. Restrict backup and temporary storage access, check for
orphaned temporary directories after failures, and use encrypted server disks
where feasible. Protect the restored database just as carefully.

The automated recovery tests exercise a real SQLite snapshot and restore,
key mismatch and tampering, no-overwrite behavior, retention and restored
security state. Mongo BSON encoding and maintenance guards are tested locally;
MongoDB server restoration and Compose operation should be verified in a
disposable deployment before depending on the procedure in production.

## Automated scheduling

Set BACKUP_SCHEDULE_ENABLED=true, BACKUP_INTERVAL_HOURS=24, a separate BACKUP_KEY,
BACKUP_DIR and BACKUP_RETENTION. The backend attempts a verified encrypted backup
on startup when due, then at the configured interval (1–168 hours). Durable
schedule state avoids repeated backups on restarts; failures are logged without
secrets and retried after 15 minutes. Use a private persistent backup volume and
off-host copies. The scheduler requires the backup key and directory in the running backend; do
not grant that access unless opting in. Keep only one scheduler instance; the database claim is a
30-minute recovery lease, not distributed fencing for stalled external storage.

Online SQLite schedules use the native consistent snapshot. MongoDB online
schedules use a snapshot read session on MongoDB 5+ replica sets or sharded
clusters; standalone MongoDB is rejected rather than silently making a backup
while writes are active. The bundled Compose database is standalone. Leave the
in-process scheduler disabled on that deployment; Compose intentionally does
not mount the private backup volume or inject BACKUP_KEY into the web service. If downtime is acceptable,
configure an operator-owned host cron/task scheduler to run the existing
maintenance helper during a quiet window (example daily 02:00 local server time):

```cron
0 2 * * * cd /absolute/path/to/Relay && ./deploy/backup/compose-backup.sh --confirm-exclusive-writer
```

The maintenance helper stops Relay and restarts it after the backup; do not
schedule it if other writers are active or downtime is unacceptable. The default
Compose configuration does not automatically stop infrastructure or schedule
this host task. Restore strips connector sessions, health/cursor and scheduler
state alongside other transient security records; re-pair and review access.
