#!/usr/bin/env bash
# PostgreSQL logical backup (custom format, compressed) with retention.
# Usage: scripts/backup.sh [compose-file]     (env: BACKUP_DIR=./backups RETENTION_DAYS=14)
set -euo pipefail
COMPOSE_FILE="${1:-docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILE="worksphere-${STAMP}.dump"
mkdir -p "$BACKUP_DIR"

echo "→ dumping database to ${BACKUP_DIR}/${FILE}"
docker compose -f "$COMPOSE_FILE" exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "${POSTGRES_DB:-worksphere}" -Fc --no-owner' > "${BACKUP_DIR}/${FILE}"
sha256sum "${BACKUP_DIR}/${FILE}" > "${BACKUP_DIR}/${FILE}.sha256"
SIZE=$(du -h "${BACKUP_DIR}/${FILE}" | cut -f1)
echo "✔ backup written (${SIZE}); checksum ${BACKUP_DIR}/${FILE}.sha256"

find "$BACKUP_DIR" -name 'worksphere-*.dump*' -mtime +"$RETENTION_DAYS" -print -delete | sed 's/^/  pruned /'
# Off-site copy (optional): aws s3 cp "${BACKUP_DIR}/${FILE}" "s3://<bucket>/db/" --sse AES256
