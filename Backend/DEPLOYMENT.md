# ASR Atlas deployment guide

This setup is provider-neutral and is not a public deployment. It runs Docker
Compose on an Ubuntu LTS Linux VM. Caddy provides local HTTPS or public HTTPS
behind the future `PUBLIC_HOSTNAME`.

## Files

- `Dockerfile`: production API container.
- `compose.yaml`: API, PostgreSQL/PostGIS, MinIO private S3 storage, OpenCV,
  field worker, and Caddy.
- `Caddyfile`: HTTPS reverse proxy.
- `.env.example`: placeholder environment variables only.

PostgreSQL and MinIO ports are not published to the host. Caddy publishes only
80 and 443.

## First server setup

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2
sudo systemctl enable --now docker

cd /path/to/ASR-ATLAS/Backend
cp .env.example .env
chmod 600 .env
```

Set strong values locally in `.env`. Generate secrets with:

```bash
openssl rand -base64 48
```

At minimum set `JWT_SECRET`, `POSTGRES_PASSWORD`,
`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET`,
and `S3_REGION`. For a public deployment set `PUBLIC_HOSTNAME` and
`CORS_ORIGIN` to exact HTTPS origins. Keep `PUBLIC_HOSTNAME=localhost` for
localhost development. Do not expose login or APIs over plain HTTP until
HTTPS is confirmed.

Start and inspect:

```bash
docker compose config
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 api
curl --fail http://localhost/api/v1/health/live
```

Caddy serves localhost through local HTTPS. Public Let's Encrypt activation
happens when a real public hostname is assigned and Caddy can reach it.

## Database migrations

The API image contains the migrations directory. Run migrations with:

```bash
docker compose exec api npm run db:migrate
```

The migration script is rerunnable and records applied migration names.
Official imports are not started until the source Excel/GeoJSON files and exact
verified headers/keys exist.

When those files are verified, add import mappings, run the import through a
reviewed one-off command, and log the result in `import_batches`. Do not infer
columns or fabricate coordinates. Missing values remain NULL. Official and
test databases must remain separate.

## Backup

The default backup directory is `./backups`. Create a database and private
object-store backup:

```bash
chmod 700 scripts/backup.sh scripts/restore.sh scripts/rehearse-restore.sh
./scripts/backup.sh
```

The backup contains:

- PostgreSQL custom-format dump.
- MinIO/S3 bucket mirror.
- SHA-256 file manifest.
- Timestamped text manifest.

Use an automated host scheduler to run the script, copy the backup to isolated
storage, and rotate old copies according to district policy. The scheduler
must load no secrets into command arguments. Restrict backup directories to
the operating-system backup account.

## Restore rehearsal

Create a separate restored test database and rehearse in isolation:

```bash
export BACKUP_RUN_DIR=/absolute/path/to/backups/TIMESTAMP
export RESTORE_TEST_DATABASE=asr_atlas_restore_test
./scripts/rehearse-restore.sh
```

Restore rehearse must verify users, roles, area assignments, work history,
officer history, field reports, review decisions, audit rows, and private
photo-object keys are all present. A successful database restore must reopen
saved history rather than recreating or replacing it.

For the approved actual restore:

```bash
export BACKUP_RUN_DIR=/absolute/path/to/backups/TIMESTAMP
export RESTORE_CONFIRMED=true
./scripts/restore.sh
```

The actual restore stops API and worker containers, restores PostgreSQL,
restores the private photo bucket, then restarts services. Run migrations,
health checks, reconciliation, and cross-area tests before exposing HTTPS.

## HTTPS and network controls

- Caddy terminates HTTPS and forwards only to the internal API container.
- Do not publish PostgreSQL or MinIO ports.
- Set exact `CORS_ORIGIN` values. Do not use `*` when credentials are used.
- Keep `PUBLIC_HOSTNAME` unset as a public domain until DNS exists.
- Renew certificates automatically through Caddy on the public host.
- Restrict Docker, SSH, backup, and restore access to authorized operators.
- Enable the VM firewall for 22, 80, and 443 only as district policy allows.

## Logs

HTTP logs contain method, path, status, and duration. They do not contain
bodies, authorization headers, cookies, passwords, refresh tokens, or S3
credentials. Provider and database errors must be logged outside client
responses; clients receive stable generic messages.

Docker log collection should use a local rotating policy:

```yaml
logging:
  driver: local
  options:
    max-size: "20m"
    max-file: "5"
```
