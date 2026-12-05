#!/usr/bin/env bash
# Restore verification drill: restores the latest (or given) dump into a throw-away database and
# compares row counts of key tables against production. Non-destructive.
# Usage: scripts/verify-restore.sh [dump-file] [compose-file]
set -euo pipefail
DUMP="${1:-$(ls -t backups/worksphere-*.dump | head -1)}"
COMPOSE_FILE="${2:-docker-compose.prod.yml}"
TMPDB="restore_verify_$(date +%s)"
PSQL='psql -U "$POSTGRES_USER" -v ON_ERROR_STOP=1 -tA'
run() { docker compose -f "$COMPOSE_FILE" exec -T postgres sh -c "$1"; }

echo "→ verifying $DUMP using temporary database $TMPDB"
run "createdb -U \"\$POSTGRES_USER\" $TMPDB"
trap 'run "dropdb -U \"\$POSTGRES_USER\" --if-exists $TMPDB" >/dev/null' EXIT
docker compose -f "$COMPOSE_FILE" exec -T postgres sh -c "pg_restore -U \"\$POSTGRES_USER\" -d $TMPDB --no-owner" < "$DUMP"

status=0
for t in organizations users memberships projects tasks activity_events audit_logs notifications; do
  live=$(run "$PSQL -d \"\${POSTGRES_DB:-worksphere}\" -c 'select count(*) from $t'")
  restored=$(run "$PSQL -d $TMPDB -c 'select count(*) from $t'")
  mark="✔"; [ "$restored" -le "$live" ] && [ "$restored" -gt 0 ] || { mark="✘"; status=1; }
  printf "  %s %-18s live=%-8s restored=%s\n" "$mark" "$t" "$live" "$restored"
done
[ $status -eq 0 ] && echo "✔ restore verified" || echo "✘ restore verification FAILED"
exit $status
