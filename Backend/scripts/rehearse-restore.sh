#!/bin/sh
set -eu

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${RESTORE_TEST_DATABASE:?Set RESTORE_TEST_DATABASE to a separate test database}"

docker compose exec -T postgres \
  createdb -U "${POSTGRES_USER}" "${RESTORE_TEST_DATABASE}" 2>/dev/null || true

if [ -z "${BACKUP_RUN_DIR:-}" ] || [ ! -f "${BACKUP_RUN_DIR}/database/asr-atlas.dump" ]; then
  echo "Set BACKUP_RUN_DIR to an existing backup run directory" >&2
  exit 1
fi

docker compose exec -T postgres \
  pg_restore --clean --if-exists --no-owner \
  -U "${POSTGRES_USER}" -d "${RESTORE_TEST_DATABASE}" \
  < "${BACKUP_RUN_DIR}/database/asr-atlas.dump"

echo "Restore rehearsal completed in separate database ${RESTORE_TEST_DATABASE}"
