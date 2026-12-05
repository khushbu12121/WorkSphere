# Deployment guide (prepared — not deployed)

Per project instructions nothing was deployed, no images were published, no domains or cloud resources were created. Everything below is ready for you to run.

## 1. Target
One Linux VM (2 vCPU / 4 GB is enough for the demo), Docker Engine + Compose v2, DNS `A` record `worksphere.example.com → VM IP`, ports 80/443 open, 22 restricted to your IP. PostgreSQL, Redis and S3-compatible object storage are **not** published to the host (internal network `backend` is `internal: true`).

## 2. First-time setup
```bash
ssh deploy@VM
git clone <your repo> /opt/worksphere && cd /opt/worksphere
cp infra/env/.env.production.example .env.production   # fill secrets: openssl rand -base64 48
sed -i 's/worksphere.example.com/<your domain>/g' infra/nginx/conf.d/worksphere.conf
```
**HTTPS (Let's Encrypt):** start nginx with only the port-80 server block, then
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d proxy
docker compose -f docker-compose.prod.yml run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot -d <domain> --email you@example.com --agree-tos
docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```
The `certbot` service renews every 12 h. HSTS, TLS 1.2/1.3 only.

## 3. Secrets management
* Production values live only in `.env.production` on the VM (mode 600) or in GitHub *Environments* secrets for CI (`STAGING_HOST`, `PRODUCTION_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`; variables `STAGING_DOMAIN`, `PRODUCTION_DOMAIN`, `PUBLIC_WS_URL`).
* Rotate `JWT_ACCESS_SECRET` (logs everyone out after 15 min), `SERVICE_SHARED_SECRET` (set on api, worker and analytics together), `WEBHOOK_SECRET` (coordinate with provider).
* `CHAOS_ENABLED` is hard-coded `false` in `docker-compose.prod.yml`.

## 4. CI/CD flow (`.github/workflows`)
* `ci.yml` (every PR/push): API lint+typecheck+migration drift check+tests+build, web lint+typecheck+unit+build, Python ruff+pytest+benchmark, full-stack Playwright E2E + incident drills, Docker build of all 4 images (no push), npm audit / pip-audit / gitleaks / Trivy.
* `deploy.yml` (tag `v*.*.*` or manual): build & push images to GHCR with SBOM/provenance → deploy **staging** (backup → pull → up → smoke test) → **production** behind the `production` environment's required reviewers → smoke test. `workflow_dispatch` with `action=rollback, image_tag=vX.Y.Z` re-deploys a previous tag.

## 5. Manual deploy / upgrade
```bash
export IMAGE_TAG=v1.1.0
scripts/backup.sh docker-compose.prod.yml
docker compose -f docker-compose.prod.yml --env-file .env.production pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --remove-orphans   # migrate runs first, api/worker wait for it
curl -fsS https://<domain>/health && curl -fsS https://<domain>/api/v1/../health/ready
```
Migrations are forward-only and additive by policy (expand → migrate → contract across releases) so the previous image keeps working against the new schema.

## 6. Rollback
```bash
IMAGE_TAG=$(cat .previous_tag) docker compose -f docker-compose.prod.yml --env-file .env.production up -d
```
If a release included a destructive migration, restore the pre-deploy backup (`scripts/restore.sh backups/<file>.dump`). The release workflow takes a backup before every deploy.

## 7. Backups & restore verification
* `scripts/backup.sh` — `pg_dump -Fc` + SHA-256 checksum, 14-day retention (cron: `0 2 * * * cd /opt/worksphere && scripts/backup.sh >> backups/backup.log 2>&1`). Copy off-site (S3 with SSE) — command in the script.
* `scripts/verify-restore.sh` — restores the newest dump into a temporary database and compares row counts of key tables; run weekly and keep the output as evidence.
* `scripts/restore.sh` — stops writers, `pg_restore --clean`, restarts.
* MinIO data: snapshot the `miniodata` volume or enable bucket replication.

## 8. Monitoring
* Health: `/health`, `/health/ready` (api), `/ready` (analytics); Docker health checks restart unhealthy containers.
* Metrics: scrape `api:4000/metrics` from inside the network (blocked at nginx). Suggested alerts: `http_request_timeouts_total` rate, `jobs_dead_total` increase, `jobs_enqueue_failures_total` > 0 for 5 min, `auth_refresh_reuse_detected_total` > 0, 5xx rate.
* Logs: JSON to stdout (rotated by Docker `json-file`, 5 × 20 MB); ship with Loki/Promtail or CloudWatch agent. Correlate by `requestId`.
* Uptime: external HTTP check on `https://<domain>/health`.
