# Incident response & capstone

Evidence produced by running the drills against a live local stack: [`evidence/incident-drills.log`](evidence/incident-drills.log)
(`API=http://localhost:4000 scripts/incident-drills.sh`, stack started with `CHAOS_ENABLED=true`).
Automated regression tests: `apps/api/tests/incidents.test.ts`, `jobs.test.ts`, `concurrency.test.ts`, `tenancy.test.ts`, E2E `apps/web/e2e/journeys.spec.ts`.

Fault injection is controlled by a platform admin through `POST /api/v1/admin/chaos` (or the **Platform admin → Incident drills** tab). It is refused unless `CHAOS_ENABLED=true`, is audited, and the state is shared with the worker through Redis.

| # | Scenario | Injected by | Expected / observed behaviour | Regression test |
|---|---|---|---|---|
| 1 | Database latency | `dbLatencyMs: 12000` | Requests answer **503 `REQUEST_TIMEOUT` in ~10 s** (`REQUEST_TIMEOUT_MS`) instead of hanging; `/health/ready` reports `database: down` (503) so a load balancer stops routing; Postgres `statement_timeout` caps runaway queries; recovery → 200 | `incidents.test.ts › database latency…` |
| 2 | Redis outage | `redisDown: true` (enqueue fails) — or stop the redis container | Task creation still **201**; job row stays `PENDING` in `job_records`; `/health/ready` = `degraded`; after recovery the sweeper (every 15 s, or `POST /admin/jobs/sweep`) delivers it — exactly one notification | `jobs.test.ts › Redis outage…` (real Redis + BullMQ worker) |
| 3 | Duplicate background jobs | re-sweep / re-deliver same job | Duplicate stage ignored (`ON CONFLICT` on idempotency key); BullMQ refuses duplicate `jobId`; consumer skips ledger-COMPLETED jobs; `notifications.idempotency_key UNIQUE` blocks a second row even if the worker crashed between insert and ledger update | `jobs.test.ts` (3 tests) |
| 4 | External email failure | `emailFailure: true` | API unaffected (invite 201). Email job retried 5× with exponential backoff (2/4/8/16 s) → `DEAD` with `lastError`. After recovery an admin retries from the job ledger → `COMPLETED`, one email | `jobs.test.ts › external email failure…` |
| 5 | Stale task update | client sends old `version` | `409 STALE_UPDATE` with `currentVersion` and current task; DB unchanged; UI shows conflict banner (load latest / keep my edits on top) | `concurrency.test.ts`, E2E capstone |
| 6 | Cross-tenant access | Globex token vs Acme data | Spoofed `X-Org-Id` → 403; Acme ids via own org → **404**; writes → 404, data unchanged; sockets cannot join foreign org rooms | `tenancy.test.ts` (9), `realtime.test.ts`, E2E |
| 7 | Two users update the same task simultaneously | parallel PATCH with same version | Exactly one 200, one 409 (verified over 10 rounds); one activity event per successful version; notification keys unique | `concurrency.test.ts › truly simultaneous…` |

## Capstone — root-cause analysis example

**Symptom (hypothetical pre-fix behaviour).** Two managers edit task WEB-12. Manager A changes status to *Done*; Manager B, on a stale screen, changes priority and saves the whole form. B's save re-writes `status = IN_PROGRESS`; A's change silently disappears, and because the worker retried after a timeout, the assignee received the "moved to Done" notification twice.

**Investigation.** Activity history showed two `task.updated` events 300 ms apart, the second reverting `status`. Logs with the same `requestId` showed the second request carrying the old form state. Worker logs showed attempt 1 timing out after the notification insert and attempt 2 inserting again.

**Root causes.** (1) Last-write-wins update without a precondition. (2) Non-idempotent notification side effect performed at-least-once.

**Fix (implemented).**
1. `tasks.version` + conditional `UPDATE … WHERE version = :expected RETURNING`; 0 rows ⇒ 409 with current state (`apps/api/src/modules/tasks/service.ts → updateTask`). ETag/If-Match supported.
2. Activity events are written in the same transaction as the update, one per successful version (complete history, no phantom entries for rejected writes).
3. Side effects go through the transactional outbox with deterministic keys (`wf:<trigger>:task:<id>:v<version>:user:<id>`); `notifications.idempotency_key` is UNIQUE and inserted with `ON CONFLICT DO NOTHING`; the job wrapper skips work already marked COMPLETED.
4. UI handles 409 explicitly and never auto-overwrites.

**Regression tests.** `concurrency.test.ts` (stale update, If-Match, 10 rounds of truly simultaneous PATCH, history completeness, notification uniqueness), `jobs.test.ts` (double processing, crash-between-steps), E2E capstone.

**Prevention.** PR checklist item for preconditions on mutable shared resources; Prometheus counters `task_stale_updates_total` and `notifications_deduplicated_total` make conflicts/dedupes visible; dead-letter queue is reviewed from the admin console.

## Runbooks

**API returns 503 `REQUEST_TIMEOUT`/`DATABASE_UNAVAILABLE`.** Check `/health/ready`, Postgres CPU/locks (`select * from pg_stat_activity where state <> 'idle'`), slow queries; scale or kill blocking sessions. Requests are safe to retry (reads) — writes with OCC return 409 if a previous attempt succeeded.

**Redis down.** API stays up (readiness `degraded`). Restore Redis (`docker compose restart redis`); the worker sweeper re-dispatches `PENDING` rows automatically within 15 s, or run `POST /api/v1/admin/jobs/sweep`. Verify `GET /api/v1/admin/jobs?status=PENDING` drains to 0.

**Dead-lettered jobs.** Inspect `lastError` in *Platform admin → Background jobs*; fix the provider/credentials; click *Retry* (idempotent).

**Suspected cross-tenant exposure.** Filter audit log by actor and request id; all tenant routes require membership of `X-Org-Id` and every repository query includes `org_id`. Add a failing case to `tests/tenancy.test.ts` before fixing.

**Refresh-token theft alert** (`auth_refresh_reuse_detected_total`). The family is already revoked; ask the user to sign in again and review `auth.login` audit entries/IPs.
