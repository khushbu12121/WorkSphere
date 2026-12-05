# WorkSphere — Architecture

![Architecture](diagrams/architecture.png)

Sources: [`diagrams/architecture.mmd`](diagrams/architecture.mmd), [`diagrams/er.mmd`](diagrams/er.mmd), [`diagrams/dataflow.mmd`](diagrams/dataflow.mmd) (Mermaid; re-render with `mmdc -i x.mmd -o x.png`).

## 1. Services and ownership

| Service | Tech | Responsibility | Owns data? |
|---|---|---|---|
| `apps/web` | Next.js 15 App Router, React 19, Tailwind 4, TanStack Query, RHF + Zod, Recharts | UI. Server components for landing/auth layouts; client components for data screens. Proxies `/api/v1/*` to Express via rewrites (first-party refresh cookie, no CORS). Edge middleware redirects logged-out users. | No |
| `apps/api` | Express 4 + TypeScript (modular monolith), Drizzle ORM, Zod, Socket.IO, BullMQ producer | **Primary business API and system-of-record owner.** Auth, RBAC, tenancy, projects/tasks, workflow engine, notifications, audit, integrations, OpenAPI. | **Yes – all business entities** |
| `apps/api` (worker entrypoint) | BullMQ worker | Notifications, email, overdue reminders, analytics snapshots; retries, dead-letter, outbox sweeper. Same codebase, separate process/image. | Writes `notifications`, `job_records` |
| `services/analytics` | FastAPI, Pydantic, Python 3.12 | Stateless analytics: project health, workload, productivity, cycle/lead time, delivery. Reusable streaming CSV package `worksphere_analytics.processing`. | **No** — receives tenant-scoped snapshots from the API; never stores business data |
| PostgreSQL 17 (local Compose) / PostgreSQL 16 (CI) | | System of record | — |
| Redis 7 | | BullMQ queues, realtime pub/sub relay, shared drill state | Ephemeral only |
| Silo (S3-compatible; local runtime) | | Attachment objects (keys prefixed `orgId/taskId/…`) | Binary blobs |

## 2. Express module layout (Assessment 02)

```
src/
  app.ts            express app: request-id → logging → helmet/cors → health/metrics → webhooks(raw) → json → rate-limit → timeout → /api/v1
  server.ts         HTTP + Socket.IO + Redis realtime relay + graceful shutdown
  config/env.ts     Zod-validated environment
  db/               schema.ts (Drizzle), client.ts, migrate.ts, seed.ts   + ../drizzle/*.sql migrations
  middleware/       auth.ts (authenticate, requireOrg, requirePermission, requirePlatformAdmin), common.ts (requestId, timeout, validate, errorHandler)
  lib/              rbac, tokens, audit, realtime, socket, redis, metrics, chaos, errors, http (pagination)
  modules/<name>/   projects & tasks: routes → controller → service → repository (+ schemas)
                    other modules: routes (+ service)
  jobs/             queue.ts (outbox + BullMQ), processors.ts, worker.ts
  integrations/     email, storage (local | S3), analyticsClient (HMAC), calendar (.ics), webhookSignature
```

## 3. Key design decisions & trade-offs

| Decision | Why | Trade-off |
|---|---|---|
| **Drizzle ORM instead of Prisma** | Prisma's Rust engines must be downloaded from `binaries.prisma.sh` at install/generate time; that host was not reachable in the build environment, so nothing could have been verified. Drizzle is pure TypeScript (no native engine), generates plain SQL migrations (`apps/api/drizzle/*.sql`), and produces smaller images. The PDF allows "ORM/query layer selected and justified by the learner". | Less "magic" relation loading; joins are written explicitly (which also avoids hidden N+1). |
| **Shared-schema multi-tenancy with `org_id` on every tenant table** | Simple operations, one migration path, cheap cross-tenant admin aggregates. Isolation is enforced in the API on every query (`WHERE org_id = :activeOrg`), membership is re-checked from the DB on every request, and cross-tenant IDs return **404** (no existence leak). Tested by `tests/tenancy.test.ts` + E2E. | A single missed predicate would leak — mitigated by repository pattern, code review checklist and the cross-tenant test suite. Postgres RLS is a documented future hardening step. |
| **Optimistic concurrency (`tasks.version`)** | Conditional `UPDATE … WHERE version = :expected`; 0 rows → `409 STALE_UPDATE` with current state. No locks held across user think-time. | Clients must handle 409 — the UI offers "load latest" or "keep my edits on top of latest". |
| **Transactional outbox (`job_records`) + deterministic idempotency keys** | Business change, activity history, workflow side-effects and job rows commit atomically. Redis outage ⇒ jobs stay `PENDING`, sweeper re-dispatches. BullMQ `jobId` = key (queue-level dedupe) and `notifications.idempotency_key UNIQUE` (DB-level dedupe) ⇒ retries never duplicate. | Slight latency (enqueue after commit); at-least-once delivery made effectively-once by idempotent consumers. |
| **Access token in memory + httpOnly rotating refresh cookie** | XSS can't read a stored token after reload; refresh tokens are single-use with family revocation on reuse. | Page reload calls `/auth/refresh` once. |
| **Analytics as a stateless service fed by API snapshots** | Keeps PostgreSQL the only source of truth (no duplicated authoritative data), FastAPI independently deployable/scalable, HMAC-authenticated. | Snapshot payload size grows with org size (bounded by `MAX_TASKS_PER_REQUEST`, 20k-row cap in API). |
| **Modular monolith + one worker** | Fewer moving parts than microservices while keeping clear module boundaries. | Modules share a process; scale API and worker independently by replicas. |

## 4. Data model

![ER diagram](diagrams/er.png)

* 20 tables (`apps/api/src/db/schema.ts`, migration `apps/api/drizzle/0000_init.sql`).
* Unique constraints: `users.email`, `organizations.slug`, `memberships(org_id,user_id)`, `teams(org_id,name)`, `projects(org_id,key)`, `tasks(project_id,number)`, `workflow_rules(org_id,trigger,action)`, `notifications.idempotency_key`, `job_records.idempotency_key`, `webhook_events(provider,event_id)`, `refresh_tokens.token_hash`, `invitations.token_hash`, `attachments.storage_key`.
* Check constraints: `projects.progress BETWEEN 0 AND 100`, `tasks.version >= 1`.
* Indexes follow measured query patterns: `(org_id, project_id, status)` for boards, `(org_id, assignee_id, status)` for "my tasks"/workload, `(org_id, due_date)` for overdue scans, `(org_id, created_at)` for activity/audit timelines, `(org_id, user_id, read_at)` for unread counts.
* FKs cascade from organization → everything it owns (tenant deletion), `SET NULL` for optional people references (assignee, manager).
* Secrets are only stored hashed (bcrypt passwords, SHA-256 refresh/invite tokens).

## 5. Request flow — concurrent task update (capstone)

![Data flow](diagrams/dataflow.png)

## 6. Concurrency & transaction boundaries

| Operation | Transaction contains |
|---|---|
| Create task | counter increment (`projects.task_counter`, row-locked), insert task, activity, workflow rules, outbox jobs, progress recalculation |
| Update task | conditional versioned update, field-level activity, workflow rules (status change / completion), assignment notification job |
| Complete milestone | update, activity, `MILESTONE_COMPLETED` rules, PM notification job |
| Accept invitation | `SELECT … FOR UPDATE` on invitation, create user (if new), membership, mark accepted |
| Refresh token rotation | conditional revoke (`WHERE revoked_at IS NULL`) prevents two concurrent refreshes from both succeeding |
| Webhook | insert with unique `(provider,event_id)`; duplicates short-circuit |

## 7. Observability

* Structured JSON logs (pino / Python logging) with `requestId` (from `X-Request-Id` or generated; propagated API → FastAPI). Secrets redacted.
* `GET /health` (liveness), `GET /health/ready` (DB + Redis; Redis down ⇒ `degraded`, DB down ⇒ 503), FastAPI `/health` + `/ready`.
* `GET /metrics` (Prometheus text): request counts by status, timeouts, DB errors, stale updates, job enqueue/complete/dead/dedupe counters, webhook outcomes, analytics call outcomes.
* Graceful shutdown on SIGTERM for API (drain HTTP, close sockets/queues/pool) and worker (finish in-flight jobs).
