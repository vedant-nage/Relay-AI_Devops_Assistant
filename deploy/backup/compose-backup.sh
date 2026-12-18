#!/usr/bin/env bash
# Maintenance backup for the bundled single-writer Docker Compose deployment.
# Run only when every other process that can write to Relay's database is stopped.
set -euo pipefail
if [[ "${1:-}" != "--confirm-exclusive-writer" || "$#" != 1 ]]; then
  echo "Usage: bash deploy/backup/compose-backup.sh --confirm-exclusive-writer" >&2
  echo "This briefly stops Relay. Confirm no other process writes to its database." >&2
  exit 2
fi
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
umask 077
command -v flock >/dev/null || { echo "flock is required" >&2; exit 1; }
# Use an ignored, local lock directory. Do not run this job from several hosts.
mkdir -p backups
exec 9>backups/.compose-backup.lock
flock -n 9 || { echo "Another backup job is running" >&2; exit 1; }
running="$(docker compose ps --status running --services relay)"
restart=false
restart_relay() {
  local status=$?
  trap - EXIT
  if [[ "$restart" == true ]]; then
    if ! docker compose start relay; then
      echo "Backup maintenance ended but Relay could not restart. Start it manually." >&2
      status=1
    fi
  fi
  exit "$status"
}
trap restart_relay EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Do not stop the service until configuration has been checked.
docker compose run --rm --no-deps backup node -e '
const isKey = value => /^[0-9a-f]{64}$/i.test(value || "");
const { BACKUP_KEY, VAULT_KEY } = process.env;
if (!isKey(BACKUP_KEY) || !isKey(VAULT_KEY) || BACKUP_KEY.toLowerCase() === VAULT_KEY.toLowerCase()) {
  console.error("Configure distinct 32-byte hex BACKUP_KEY and VAULT_KEY values before taking backups.");
  process.exit(2);
}
const retention = process.env.BACKUP_RETENTION || "7";
if (!/^\d+$/.test(retention) || Number(retention) < 1 || Number(retention) > 100) {
  console.error("Configure BACKUP_RETENTION between 1 and 100.");
  process.exit(2);
}
'
if [[ "$running" == "relay" ]]; then
  restart=true
  docker compose stop relay
fi
docker compose run --rm --no-deps backup node scripts/database-backup.js create --writers-stopped
