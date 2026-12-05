#!/usr/bin/env bash
# Restore a backup into the running database. DESTRUCTIVE — asks for confirmation.
# Usage: scripts/restore.sh backups/worksphere-<stamp>.dump [compose-file]
set -euo pipefail
DUMP="${1:?usage: restore.sh <dump-file> [compose-file]}"
COMPOSE_FILE="${2:-docker-compose.prod.yml}"
[ -f "$DUMP.sha256" ] && sha256sum -c "$DUMP.sha256"
read -r -p "This replaces ALL data in the target database. Type 'restore' to continue: " ok
[ "$ok" = "restore" ] || { echo "aborted"; exit 1; }

echo "→ stopping writers (api, worker)"
docker compose -f "$COMPOSE_FILE" stop api worker
echo "→ restoring $DUMP"
docker compose -f "$COMPOSE_FILE" exec -T postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "${POSTGRES_DB:-worksphere}" --clean --if-exists --no-owner' < "$DUMP"
echo "→ starting api, worker"
docker compose -f "$COMPOSE_FILE" start api worker
echo "✔ restore complete — run scripts/verify-restore.sh to validate"
