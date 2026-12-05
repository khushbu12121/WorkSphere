# Testing report

Run on 2026-12-05 (IST) in a Linux sandbox — Node 22.23, Python 3.13, PostgreSQL 16, Redis 7, Chromium (Playwright 1.63). Raw logs: [`evidence/`](evidence/).

| Suite | Tool | Result | Evidence |
|---|---|---|---|
| API lint / typecheck / migration drift | ESLint 9, `tsc --noEmit`, `drizzle-kit check` | ✅ clean | `evidence/api-tests.log` |
| API unit + integration (real PostgreSQL, real Redis for queue tests) | Vitest + Supertest + socket.io-client | ✅ **78 / 78** in 10 files | `evidence/api-tests.log` |
| Web lint / typecheck | ESLint (next/core-web-vitals), `tsc` | ✅ clean | `evidence/web-unit-tests.log` |
| Web component/unit tests | Vitest + React Testing Library (jsdom) | ✅ **17 / 17** | `evidence/web-unit-tests.log` |
| Web production build | `next build` | ✅ 16 routes + middleware | `evidence/web-build.log` |
| Python lint | ruff | ✅ clean | `evidence/python-tests.log` |
| Python processing + FastAPI | pytest + FastAPI TestClient (HTTPX) | ✅ **29 / 29** | `evidence/python-tests.log` |
| Correctness/performance benchmark | `python -m benchmarks.benchmark` | ✅ streaming == in-memory; ~105k rows/s; 14.5 MB peak (no dedupe) on a 31.5 MB / 200k-row file | `evidence/python-benchmark.txt` |
| End-to-end, full stack (compiled API + worker + FastAPI + Next prod server) | Playwright (desktop Chromium + Pixel 7) | ✅ **11 / 11** | `evidence/e2e-playwright.log` |
| Incident drills against live stack | `scripts/incident-drills.sh` | ✅ 7 scenarios as expected | `evidence/incident-drills.log` |
| Dependency audit | `npm audit --omit=dev --audit-level=high` (api, web), `pip-audit` | ✅ 0 known vulnerabilities (after upgrading zod 4, replacing `minio` SDK with `@aws-sdk/client-s3`, overriding `ws`/`postcss`) | run locally |
| S3 storage adapter | ad-hoc check against moto S3-compatible server | ✅ bucket create, put/get/delete round-trip | (manual run) |
| Docker Compose files | `docker compose config -q` (dev + prod) | ✅ valid | — |
| Docker image builds | — | ⚠️ **not executed**: the sandbox could not pull base images from Docker Hub (registry blocked). Builds are validated in CI job `docker`. | — |

**Total automated tests: 135 (78 API + 17 web + 29 Python + 11 E2E), all passing.**

## What the API suite covers
| File | Focus |
|---|---|
| `auth.test.ts` (12) | login success/failure/enumeration safety, 422 validation, forged token, `/me`, refresh rotation, **reuse detection revokes family**, logout revocation, registration + duplicate, `X-Org-Id` required, per-tenant identity audit |
| `rbac.test.ts` (10) | member/PM/auditor permissions, resource-level PM check, project membership for members, role change + audit + last-owner guard, immediate effect of role change, platform-admin console, invitation flow (single-use), PM cannot invite owners |
| `tenancy.test.ts` (9) | spoofed org header, cross-tenant read/write/delete/comment/create, foreign-user assignment, list/dashboard scoping, notifications, multi-org user, workflow rules |
| `tasks.test.ts` (12) | project CRUD/validation/duplicate key, pagination/search, task numbering + assignee notification, filters/sort, subtasks/comments/attachments (allow-list, download), field-level history, version required, progress via workflow, milestone → PM notification, delete permissions, ICS |
| `concurrency.test.ts` (5) | **capstone**: stale 409 + no overwrite, If-Match/ETag, 10 rounds of simultaneous PATCH (exactly one winner), complete history (one event per version), unique notifications |
| `jobs.test.ts` (8) | duplicate job processing, crash-between-steps idempotency, email failure → retries → DEAD → admin retry, overdue reminders once per day, **Redis outage + outbox sweeper with a real BullMQ worker**, BullMQ duplicate jobId, admin-only ledger |
| `workflows.test.ts` (6) | rule listing/permissions, enable/disable effect, RECORD_ACTIVITY, self-change suppression, notification APIs, recipient isolation |
| `integrations.test.ts` (6) | webhook signature/tamper/replay, exactly-once processing, invalid signature/unknown provider, sandbox checkout (owner only), HMAC-signed analytics calls with tenant-only payload, analytics outage → 503 while dashboard works |
| `incidents.test.ts` (7) | DB latency → bounded 503 + recovery, readiness, chaos admin-only, malformed JSON/404/422 without stack traces, request-id echo, metrics, OpenAPI |
| `realtime.test.ts` (3) | socket auth, cross-org room refusal, live task/notification events without leaking to other tenants |

## E2E journeys
redirect when logged out · invalid credentials · owner dashboard from live data · PM creates project + task and moves it across the board (progress → 100 %) · **capstone conflict in two browsers** (second save rejected, resolved, both edits in history) · auditor read-only UI + audit log · member restricted areas · org switching · cross-tenant URL → "Task not found" · real-time card appears without reload · mobile navigation drawer.

## Defects found by the tests and fixed during the build
1. Login/logout audit events had no tenant, so auditors could not see them → now recorded per organization of the user (E2E auditor test).
2. Chaos drill flags lived only in API memory, so the worker never saw "email failure" → state shared via Redis (incident drill 4).
3. Manual retry of a dead-lettered job was a no-op because BullMQ kept the failed job under the same id → failed copy removed before re-dispatch (drill 4).
4. Test-suite jobs could leak into the developer's Redis → tests isolated on Redis DB 1.
5. Auth rate limit counted successful logins → only failed attempts count now.
6. Date inputs used UTC and could show the previous day → local-date formatting.
7. Dark-mode active navigation used an undefined colour → added `brand-950`.

## How to run
```bash
# API (needs Postgres + Redis; creates/migrates worksphere_test automatically)
cd apps/api && npm test
# Web unit/component
cd apps/web && npm test
# Python
cd services/analytics && pip install -r requirements-dev.txt && pytest && python -m benchmarks.benchmark --rows 200000
# E2E (stack running + seeded)
cd apps/web && npx playwright test
# Incident drills (stack started with CHAOS_ENABLED=true)
scripts/incident-drills.sh
```
