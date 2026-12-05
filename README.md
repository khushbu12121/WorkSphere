# WorkSphere — Multi-Tenant Project Management & Workflow Automation

A SaaS platform where many organizations plan projects, assign work, collaborate, automate workflows and analyse delivery — each organization strictly isolated from the others.

![Dashboard](docs/screenshots/03-dashboard.png)

**Status:** built and verified locally — **135 automated tests passing** (78 API · 17 web · 29 Python · 11 Playwright E2E), production builds green, incident drills recorded. Not deployed, no Git history (by instruction). See the [assessment coverage matrix](docs/assessment-coverage.md) and [testing report](docs/testing-report.md).

## Features
* **Organizations & access** — sign-up creates an org, org switching, members, teams, email invitations, 5 roles (Platform Admin, Owner, Project Manager, Team Member, Auditor), server-side RBAC + resource-level checks, refresh-token rotation with reuse detection.
* **Projects** — status, dates, project manager, members, milestones, live progress, activity history, discussion, iCalendar export.
* **Tasks** — Kanban board + list view, search/filter/sort/paginate, subtasks, comments, attachments (MinIO/S3), labels/categories, full activity history, **optimistic concurrency** with a conflict-resolution UI.
* **Workflow automation** — rule engine (task created → notify assignee, overdue → reminder, completed → recalculate progress, status changed → record activity / notify, milestone completed → notify PM), enable/disable per org.
* **Notifications & real time** — in-app notifications with unread count, BullMQ background processing with retries, dead-letter and idempotency keys, Socket.IO live updates.
* **Dashboard & analytics** — live stats from PostgreSQL; project health, workload, cycle/lead time, throughput and on-time delivery from the FastAPI analytics service (HMAC-authenticated).
* **Audit** — append-only, auditor-friendly audit log with filters and CSV export.
* **Integrations** — email adapter (local outbox / SMTP), S3-compatible storage, signed idempotent webhooks, sandbox subscription billing, calendar export.
* **Operations** — health/readiness, Prometheus metrics, structured logs with request IDs, graceful shutdown, fault-injection drills.

## Technology
| Layer | Stack |
|---|---|
| Frontend | Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS 4, TanStack Query, React Hook Form + Zod, Recharts, Lucide, Sonner |
| API | Node 22, Express 4, TypeScript, Zod, **Drizzle ORM** (see note), Socket.IO, BullMQ, pino, Swagger UI |
| Python | Python 3.12+, FastAPI, Pydantic 2, pytest, HTTPX |
| Data | PostgreSQL 16, Redis 7, MinIO (S3) |
| DevOps | Docker, Docker Compose, nginx, GitHub Actions, Postman |

> **Substitution note:** the brief preferred Prisma. Prisma downloads native engine binaries from `binaries.prisma.sh`, which was unreachable in the build environment, so nothing could have been verified. Drizzle ORM (pure TypeScript, SQL migrations) was used instead — the assessment PDF explicitly allows an ORM "selected and justified by the learner". Details in [docs/architecture.md](docs/architecture.md#3-key-design-decisions--trade-offs).

## Architecture
![Architecture](docs/diagrams/architecture.png)

Next.js (UI) → Express modular monolith (system-of-record owner, `/api/v1`) → PostgreSQL; Express → Redis/BullMQ → worker; Express → FastAPI (stateless analytics) via signed requests. Full write-up, ER diagram and data-flow: [docs/architecture.md](docs/architecture.md).

## Folder structure
```
worksphere/
├─ apps/
│  ├─ api/                 Express API + BullMQ worker (same codebase, two entrypoints)
│  │  ├─ src/{config,db,middleware,lib,modules,jobs,integrations,docs}
│  │  ├─ drizzle/          SQL migrations
│  │  └─ tests/            Vitest + Supertest suites
│  └─ web/                 Next.js app (src/app, src/components, src/lib) + e2e/ (Playwright)
├─ services/analytics/     FastAPI service + worksphere_analytics.processing package, tests, samples, benchmarks
├─ infra/                  nginx config, env templates
├─ scripts/                backup / restore / verify-restore / incident drills
├─ postman/                collection + local environment
├─ docs/                   architecture, api, deployment, environment, incident-response, testing, coverage, git workflow, diagrams, screenshots, evidence
├─ .github/                CI + release workflows, CODEOWNERS, templates, dependabot
├─ docker-compose.yml      local / staging-like stack
└─ docker-compose.prod.yml production-like stack (nginx + HTTPS, private DB)
```

## Quick start — Docker
```bash
cp .env.example .env              # replace the secrets
docker compose up -d --build      # migrates + seeds demo data automatically (SEED_DEMO_DATA=true)
```
| URL | |
|---|---|
| http://localhost:3000 | Web app |
| http://localhost:4000/api/docs | Swagger UI |
| http://localhost:8000/docs | FastAPI docs |
| http://localhost:9001 | MinIO console |
Host ports: Postgres **5433**, Redis **6380** (bound to 127.0.0.1) to avoid clashing with local installs.

## Local development (without Docker)
Prerequisites: Node 22, Python 3.11+, PostgreSQL 16, Redis 7.
```bash
createdb worksphere && createdb worksphere_test
# API + worker
cd apps/api && npm ci
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/worksphere
npm run db:migrate         # apply migrations       (db:generate creates a new one after schema changes)
npm run db:seed            # synthetic demo data (resets tables)
npm run dev                # http://localhost:4000   (CHAOS_ENABLED=true to allow drills)
npm run worker:dev         # in a second terminal
# Analytics
cd services/analytics && pip install -r requirements-dev.txt
uvicorn worksphere_analytics.api.main:app --reload --port 8000
# Web
cd apps/web && npm ci && npm run dev    # http://localhost:3000
```
Defaults in `apps/api/src/config/env.ts` work for local development; see [docs/environment.md](docs/environment.md) for every variable.

## Demo accounts (password `Password123!`)
| Email | Role |
|---|---|
| owner@acme.test | Owner — Acme Labs |
| pm@acme.test | Project Manager — Acme Labs; Member — Globex (org switching) |
| dev1@acme.test, dev2@acme.test, design@acme.test | Team Members — Acme Labs |
| auditor@acme.test | Auditor — Acme Labs (read-only) |
| owner@globex.test, member@globex.test | Globex Corporation (second tenant) |
| admin@worksphere.test | Platform Administrator |
All data is synthetic.

## Tests
```bash
cd apps/api && npm run lint && npm run typecheck && npm test         # needs Postgres + Redis
cd apps/web && npm run lint && npm run typecheck && npm test && npm run build
cd apps/web && npx playwright test                                   # stack running + seeded
cd services/analytics && ruff check . && pytest && python -m benchmarks.benchmark
scripts/incident-drills.sh                                           # stack with CHAOS_ENABLED=true
```

## Processing large exports (Python package)
```bash
cd services/analytics
python -m worksphere_analytics.cli samples/sample_activity.csv --out samples/output --now 2026-12-01T12:00:00Z
```
Writes `summary.json`, `projects.csv`, `workload.csv`, `overdue_tasks.csv`; invalid rows are counted and reported, never fatal.

## Documentation
* [Architecture & design decisions](docs/architecture.md) · [API guide](docs/api.md) · [Environment](docs/environment.md)
* [Deployment, HTTPS, backups, rollback](docs/deployment.md) · [Incident response & capstone RCA](docs/incident-response.md)
* [Testing report](docs/testing-report.md) · [Assessment coverage](docs/assessment-coverage.md) · [Git workflow](docs/git-workflow.md)
* Postman: `postman/WorkSphere.postman_collection.json` · Screenshots: `docs/screenshots/`

## Known limitations
See the end of [docs/assessment-coverage.md](docs/assessment-coverage.md#known-limitations-honest-list): not deployed, no Git history, Docker images not built in the sandbox (CI builds them), SMTP needs credentials, billing is sandbox-only, PostgreSQL RLS not yet enabled.
