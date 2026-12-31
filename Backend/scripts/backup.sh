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

BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
RUN_DIR="${BACKUP_DIR}/${TIMESTAMP}"
mkdir -p "${RUN_DIR}/database" "${RUN_DIR}/photos"

echo "Creating PostgreSQL backup"
docker compose exec -T postgres \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" \
  --format=custom --no-owner --compress=9 \
  > "${RUN_DIR}/database/asr-atlas.dump"

echo "Creating private photo backup"
docker compose run --rm \
  --entrypoint /bin/sh \
  -v "$(pwd)/${RUN_DIR}/photos:/backup" \
  minio-init -c \
  'mc alias set local http://minio:9000 "$S3_ACCESS_KEY_ID" "$S3_SECRET_ACCESS_KEY"; mc mirror --overwrite "local/$S3_BUCKET" /backup'

(
  cd "${RUN_DIR}"
  find database photos -type f -print0 |
    sort -z |
    xargs -0 sha256sum
) > "${RUN_DIR}/SHA256SUMS"

cat > "${RUN_DIR}/manifest.txt" <<EOF
timestamp=${TIMESTAMP}
database=${POSTGRES_DB}
bucket=${S3_BUCKET}
format=postgres-custom-v1
photo_storage=minio-mirror
EOF

chmod 600 "${RUN_DIR}/manifest.txt" "${RUN_DIR}/SHA256SUMS"
echo "Backup created at ${RUN_DIR}"
