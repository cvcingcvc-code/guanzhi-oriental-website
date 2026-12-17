#!/usr/bin/env bash
# 观止东方 · PostgreSQL 数据库备份
set -euo pipefail
umask 077

BACKUP_DIR="${BACKUP_DIR:-/opt/guanzhi-backups}"
RETENTION_DAYS=14

cd "$(dirname "$0")/.."
mkdir -p "$BACKUP_DIR"
STAMP="$(date +%F-%H%M%S)"
TEMP="$(mktemp "$BACKUP_DIR/.guanzhi-db-$STAMP-XXXXXX")"
trap 'rm -f -- "$TEMP"' EXIT
OUT="$BACKUP_DIR/guanzhi-db-$STAMP-${TEMP##*-}.sql.gz"

# Let Compose parse .env. Read the database identity from the actual service.
docker compose -f compose.prod.yaml exec -T db sh -ec \
  'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB"' | gzip > "$TEMP"

# Failed or truncated streams must not appear among completed backups.
gzip -t "$TEMP"
mv -- "$TEMP" "$OUT"
trap - EXIT
echo "[$(date -Is)] backup ok: $OUT ($(du -h "$OUT" | cut -f1))"

find "$BACKUP_DIR" -maxdepth 1 -type f -name 'guanzhi-db-*.sql.gz' -mtime "+$RETENTION_DAYS" -print -delete
