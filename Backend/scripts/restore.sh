#!/bin/sh
set -eu

if [ -f .env ]; then
  set -a
  . ./.env
  set +a
fi

: "${POSTGRES_DB:?POSTGRES_DB is required}"
: "${POSTGRES_USER:?POSTGRES_USER is required}"
: "${S3_BUCKET:?S3_BUCKET is required}"
: "${S3_ACCESS_KEY_ID:?S3_ACCESS_KEY_ID is required}"
: "${S3_SECRET_ACCESS_KEY:?S3_SECRET_ACCESS_KEY is required}"
: "${BACKUP_RUN_DIR:?Set BACKUP_RUN_DIR to an exact backup directory}"
: "${RESTORE_CONFIRMED:?Set RESTORE_CONFIRMED=true only after database and photo restore rehearsal approval}"

if [ "${RESTORE_CONFIRMED}" != "true" ]; then
  echo "Refusing restore: RESTORE_CONFIRMED must be true" >&2
  exit 1
fi

if [ ! -f "${BACKUP_RUN_DIR}/database/asr-atlas.dump" ]; then
  echo "Database dump not found" >&2
  exit 1
fi
if [ ! -d "${BACKUP_RUN_DIR}/photos" ]; then
  echo "Photo backup directory not found" >&2
  exit 1
fi

if [ -f "${BACKUP_RUN_DIR}/SHA256SUMS" ]; then
  (
    cd "${BACKUP_RUN_DIR}"
    sha256sum -c SHA256SUMS
  )
fi

echo "Stopping API and workers before restore"
docker compose stop api field-worker opencv caddy

echo "Restoring PostgreSQL"
docker compose exec -T postgres \
  pg_restore --clean --if-exists --no-owner \
  -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
  < "${BACKUP_RUN_DIR}/database/asr-atlas.dump"

echo "Restoring private photos"
docker compose run --rm \
  --entrypoint /bin/sh \
  -v "$(pwd)/${BACKUP_RUN_DIR}/photos:/backup" \
  minio-init -c \
  'mc alias set local http://minio:9000 "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"; mc mb --ignore-existing "local/$S3_BUCKET"; mc mirror --overwrite /backup "local/$S3_BUCKET"'

echo "Starting restored services"
docker compose up -d postgres minio minio-init opencv field-worker api caddy
echo "Restore complete. Run migrations and reconciliation checks before public use."
