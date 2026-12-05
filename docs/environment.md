# Environment configuration

Templates: [`.env.example`](../.env.example) (local/compose), [`infra/env/.env.staging.example`](../infra/env/.env.staging.example), [`infra/env/.env.production.example`](../infra/env/.env.production.example). The API validates its environment with Zod at start-up (`apps/api/src/config/env.ts`) and refuses to start with malformed values.

| Variable | Used by | Default (dev) | Notes |
|---|---|---|---|
| `DATABASE_URL` | api, worker | `postgresql://postgres:postgres@localhost:5432/worksphere` | |
| `REDIS_URL` | api, worker | `redis://localhost:6379` | tests use DB 1 |
| `JWT_ACCESS_SECRET` | api | dev placeholder | **≥ 48 random chars in prod** |
| `JWT_ACCESS_TTL_SECONDS` | api | 900 | |
| `REFRESH_TTL_DAYS` | api | 14 | |
| `COOKIE_SECURE` | api | false | true behind HTTPS |
| `APP_URL` / `CORS_ORIGINS` | api | `http://localhost:3000` | invite links / allowed origins |
| `SERVICE_SHARED_SECRET` | api, worker, analytics | dev placeholder | HMAC for service calls |
| `ANALYTICS_URL`, `ANALYTICS_TIMEOUT_MS` | api | `http://localhost:8000`, 5000 | |
| `REQUEST_TIMEOUT_MS`, `DB_STATEMENT_TIMEOUT_MS` | api | 10000, 8000 | latency protection |
| `EMAIL_MODE` | worker | `log` | `log` = local outbox files (works offline); `smtp` needs `SMTP_URL` |
| `SMTP_URL`, `EMAIL_FROM` | worker | – | optional credentials |
| `STORAGE_DRIVER` | api | `local` | `s3` for MinIO/S3 |
| `STORAGE_LOCAL_DIR` | api, worker | `./storage` | objects + email outbox |
| `S3_ENDPOINT/PORT/USE_SSL/ACCESS_KEY/SECRET_KEY/BUCKET` | api | MinIO defaults | bucket auto-created |
| `WEBHOOK_SECRET` | api | dev placeholder | inbound webhook HMAC |
| `CHAOS_ENABLED` | api, worker | false | drills only, never prod |
| `QUEUE_INLINE` | api | false | tests: run jobs synchronously |
| `LOG_LEVEL` | api, worker | info | |
| `API_INTERNAL_URL` | web (build) | `http://localhost:4000` | target of `/api/v1` rewrites |
| `NEXT_PUBLIC_WS_URL` | web (build) | `http://localhost:4000` | Socket.IO endpoint for the browser |
| `ALLOWED_CLIENTS`, `MAX_CLOCK_SKEW_SECONDS`, `MAX_TASKS_PER_REQUEST`, `MAX_UPLOAD_BYTES` | analytics | `worksphere-api`, 300, 50000, 50 MB | |
