# WorkSphere — Multi-Tenant Project Management & Workflow Automation Platform

**A full-stack, multi-tenant SaaS platform for project planning, team collaboration, workflow automation, task management, operational analytics and organizational governance.**

WorkSphere enables multiple organizations to manage projects, coordinate teams, assign and track tasks, automate operational workflows, collaborate in real time and monitor delivery performance through a centralized platform.

The system is designed around tenant-aware access control, modular backend services, asynchronous job processing, auditable operations and scalable data processing.

![WorkSphere Dashboard](docs/screenshots/03-dashboard.png)

**Repository:** https://github.com/khushbu12121/WorkSphere

**Project status:** Implemented and verified locally. Automated test suites, Docker-based runtime, documentation and GitHub CI verification are available. The project has not been deployed to a public or production environment.

---

## Table of Contents

1. Project Overview
2. Key Features
3. Architecture
4. Technology Stack
5. Multi-Tenancy and Security
6. Application Modules
7. Repository Structure
8. Getting Started
9. Local Runtime Services
10. Demo Accounts
11. API Documentation
12. Testing and Quality Assurance
13. Postman Verification
14. Python Analytics and Data Processing
15. Observability and Incident Management
16. CI/CD and Git Workflow
17. Documentation and Evidence
18. Known Limitations and Future Improvements
19. Deployment Status
20. Project Summary

---

## 1. Project Overview

WorkSphere is an integrated project management and workflow automation platform built to support multiple independent organizations on a shared application infrastructure.

Each organization can manage its own users, teams, projects, tasks, milestones, notifications, workflow rules and audit records.

The platform combines a modern web application with a modular REST API, an asynchronous worker system and a separate Python analytics service.

### Core objectives

- Provide secure multi-tenant organizational isolation.
- Simplify project planning and task coordination.
- Support structured team collaboration and role-based permissions.
- Automate repetitive project and task workflows.
- Provide real-time notifications and updates.
- Track project health, workload and productivity.
- Maintain auditable records of important organizational activities.
- Support operational monitoring, failure handling and recovery workflows.

### Project scope

The implementation covers frontend development, backend APIs, relational database design, authentication, authorization, Python analytics, asynchronous processing, external integration adapters, Docker-based infrastructure, testing, documentation and CI workflows.

---

## 2. Key Features

### 2.1 Organization and User Management

WorkSphere supports multiple organizations within one platform.

Features include:

- Organization registration and setup.
- Multiple organization memberships.
- Organization switching for users with multiple memberships.
- Member management and invitations.
- Team creation and management.
- Role-based access control.
- Server-side permission checks.
- Organization-scoped resource access.
- Authentication and session management.

The platform implements five primary roles:

| Role | Responsibilities |
|---|---|
| Platform Administrator | Platform-level administrative operations |
| Owner | Organization management and administrative control |
| Project Manager | Project planning, assignment and oversight |
| Team Member | Assigned project and task execution |
| Auditor | Read-only access to permitted audit information |

### 2.2 Project Management

The project module provides functionality for managing projects throughout their lifecycle.

Features include:

- Project creation and configuration.
- Project status and timeline management.
- Project manager assignment.
- Project membership management.
- Milestone creation and tracking.
- Progress calculation.
- Project activity history.
- Project overview and analytics.
- Calendar and iCalendar export.
- Project-level collaboration.

### 2.3 Task Management

The task management module supports structured task creation, assignment and tracking.

Features include:

- Kanban board and list-based views.
- Task assignment and status tracking.
- Priority and due-date management.
- Search, filtering, sorting and pagination.
- Subtasks and parent-child task relationships.
- Comments and collaboration.
- Labels and categories.
- File attachment support through S3-compatible storage.
- Task activity history.
- Version-aware updates.
- Optimistic concurrency handling.
- Conflict detection and conflict-resolution UI.

Concurrent modifications are handled using version-aware updates so that stale changes can be detected rather than silently overwriting newer information.

### 2.4 Workflow Automation

WorkSphere contains an organization-configurable workflow rule engine.

Implemented workflow scenarios include:

| Trigger | Automated action |
|---|---|
| Task created | Notify the assigned user |
| Task overdue | Generate an overdue reminder |
| Task completed | Recalculate project progress |
| Task status changed | Record activity and trigger applicable notifications |
| Milestone completed | Notify the project manager |

Workflow rules can be enabled or disabled according to organizational requirements.

### 2.5 Notifications and Real-Time Collaboration

The notification system combines persistent application notifications with real-time delivery.

Features include:

- In-app notifications.
- Unread notification counts.
- Notification listing and filtering.
- Real-time updates through Socket.IO.
- Background notification processing.
- Retry handling.
- Idempotency support.
- Failed-job handling and dead-letter processing.

BullMQ and Redis are used to process asynchronous work independently of normal API request handling.

### 2.6 Dashboard and Analytics

The dashboard presents organizational and project-level operational information.

The analytics module provides insights into:

- Project health.
- Team workload.
- Productivity.
- Task throughput.
- Cycle time and lead time.
- Overdue work.
- On-time delivery.
- Project progress.

The Express API integrates with a separate FastAPI analytics service using authenticated service-to-service requests.

### 2.7 Audit and Governance

The audit module provides traceability for important organizational activities.

Features include:

- Audit event recording.
- Audit log listing.
- Pagination and filtering.
- Role-restricted audit access.
- CSV export.
- Historical operational visibility.

The audit functionality is designed to support accountability and administrative review.

### 2.8 Integrations

Integration capabilities include:

- Email adapter with local outbox and SMTP support.
- S3-compatible object storage.
- Signed webhook handling.
- Idempotent webhook processing.
- Sandbox subscription billing.
- iCalendar export.

External services requiring credentials or provider configuration are documented separately.

### 2.9 Operational Capabilities

The platform also includes:

- API health and readiness endpoints.
- Structured application logging.
- Request correlation identifiers.
- Prometheus metrics.
- Graceful shutdown handling.
- Background worker processing.
- Fault injection and incident drills.
- Backup and restore scripts.
- Deployment and rollback documentation.

---

## 3. System Architecture

WorkSphere follows a modular full-stack architecture with clearly separated application responsibilities.

![WorkSphere Architecture](docs/diagrams/architecture.png)

### 3.1 High-Level Architecture

```text
                         USERS
                           |
                           v
                  Next.js Web Application
                           |
                           v
                   Express REST API
                     /     |      \
                    /      |       \
                   v       v        v
             PostgreSQL  Redis   FastAPI
                         BullMQ   Analytics
                           |
                           v
                     Background Worker
                           |
                           v
                 Notifications / Jobs

                     Object Storage
                           |
                           v
                  S3-Compatible Service
```

### 3.2 Frontend Layer

The Next.js frontend provides the user interface for:

- Authentication.
- Organization management.
- Team management.
- Projects and milestones.
- Task boards and task details.
- Notifications.
- Dashboards.
- Analytics.
- Audit operations.
- Integration-related screens.

The frontend communicates with the Express API and consumes real-time updates through Socket.IO.

### 3.3 Backend API Layer

The Express API acts as the primary application backend and system-of-record boundary.

Responsibilities include:

- Request validation.
- Authentication and authorization.
- Tenant-aware resource access.
- Business logic execution.
- Database operations.
- Workflow triggering.
- Notification creation.
- Integration handling.
- Real-time event delivery.
- API documentation.

The API uses a modular structure to keep individual business domains logically separated.

### 3.4 Database Layer

PostgreSQL stores the application's persistent business data.

Major entity domains include:

- Organizations.
- Users and memberships.
- Teams.
- Projects.
- Milestones.
- Tasks.
- Comments and activity records.
- Notifications.
- Workflow rules.
- Audit records.
- Integration and background-job records.

Database migrations are maintained through Drizzle ORM and SQL migration files.

### 3.5 Background Processing

Redis and BullMQ support asynchronous operations such as:

- Notification jobs.
- Workflow execution.
- Retry processing.
- Outbox processing.
- Background event handling.

The worker runs separately from the normal API request lifecycle.

### 3.6 Analytics Service

The Python FastAPI service provides specialized analytical processing without placing all analytical work inside the main API.

Responsibilities include:

- Project health calculations.
- Team workload analysis.
- Productivity metrics.
- Time-based analytical calculations.
- Data processing and reporting.

Service-to-service communication uses authenticated requests.

### 3.7 Architecture Documentation

For complete technical details, see:

- [System Architecture](docs/architecture.md)
- [Architecture Diagram Source](docs/diagrams/architecture.mmd)
- [Entity Relationship Diagram](docs/diagrams/er.mmd)
- [Data Flow Diagram](docs/diagrams/dataflow.mmd)

---

## 4. Technology Stack

| Layer | Technologies |
|---|---|
| Frontend | Next.js App Router, React, TypeScript |
| UI and Styling | Tailwind CSS, Lucide, Sonner |
| Frontend Data | TanStack Query |
| Forms and Validation | React Hook Form, Zod |
| Data Visualization | Recharts |
| Backend | Node.js, Express, TypeScript |
| ORM and Database Access | Drizzle ORM, SQL migrations |
| API Validation | Zod |
| API Documentation | Swagger / OpenAPI |
| Real-Time Communication | Socket.IO |
| Background Processing | BullMQ |
| Queue and Cache | Redis |
| Relational Database | PostgreSQL |
| Analytics | Python, FastAPI, Pydantic |
| Python Testing | pytest, HTTPX, Ruff |
| API Testing | Vitest, Supertest |
| Frontend Testing | Vitest |
| Browser Testing | Playwright |
| Infrastructure | Docker, Docker Compose |
| Storage | S3-compatible Silo-based service |
| CI | GitHub Actions |
| API Verification | Postman, Newman |

### ORM Design Decision

The original assessment preferred Prisma as the ORM.

During implementation, Prisma's native engine download endpoint was unavailable in the build environment. Drizzle ORM was selected instead, providing a TypeScript-based database access layer and SQL migration workflow.

The ORM substitution and its technical rationale are documented in:

[Architecture — Design Decisions and Trade-offs](docs/architecture.md)

### Database and Runtime Version Note

The local Docker Compose runtime uses PostgreSQL 17 and Redis 7.

The GitHub CI database environment uses PostgreSQL 16. These are separate validation environments and are documented as such.

The S3-compatible local storage runtime uses Silo. Although the Compose service retains the service identifier `minio` for internal configuration compatibility, the runtime image is Silo-based, not the MinIO distribution.

---

## 5. Multi-Tenancy and Security

Multi-tenancy is a central architectural responsibility in WorkSphere.

Organizations share the application infrastructure, while application-level authorization and organization scoping are used to restrict access to tenant-owned resources.

### Security capabilities

- JWT-based authentication.
- Refresh-token rotation.
- Refresh-token revocation.
- Reuse detection.
- Role-based authorization.
- Resource-level permission checks.
- Organization-scoped queries.
- Input validation.
- Authenticated internal service communication.
- Signed webhook verification.
- Audit logging.

### Tenant Isolation Approach

Organization membership and organization-scoped access checks are enforced in the application layer.

The application uses organization identifiers to scope access to projects, tasks, teams and other tenant-owned resources.

**Important limitation:** PostgreSQL Row-Level Security (RLS) policies are not yet enabled. Tenant isolation currently relies on application-level authorization and query scoping rather than database-enforced RLS.

This limitation is explicitly recorded in the project assessment documentation.

---

## 6. Repository Structure

```text
WorkSphere/
│
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── config/
│   │   │   ├── db/
│   │   │   ├── middleware/
│   │   │   ├── lib/
│   │   │   ├── modules/
│   │   │   ├── jobs/
│   │   │   ├── integrations/
│   │   │   └── docs/
│   │   ├── drizzle/
│   │   └── tests/
│   │
│   └── web/
│       ├── src/
│       │   ├── app/
│       │   ├── components/
│       │   └── lib/
│       └── e2e/
│
├── services/
│   └── analytics/
│       ├── worksphere_analytics/
│       ├── tests/
│       ├── samples/
│       └── benchmarks/
│
├── infra/
│   ├── nginx/
│   └── env/
│
├── scripts/
│   ├── backup/
│   ├── restore/
│   └── incident-drills/
│
├── postman/
│   ├── WorkSphere.postman_collection.json
│   └── WorkSphere.local.postman_environment.json
│
├── docs/
│   ├── architecture.md
│   ├── api.md
│   ├── environment.md
│   ├── deployment.md
│   ├── incident-response.md
│   ├── testing-report.md
│   ├── assessment-coverage.md
│   ├── git-workflow.md
│   ├── diagrams/
│   ├── screenshots/
│   └── evidence/
│
├── .github/
│   ├── workflows/
│   ├── ISSUE_TEMPLATE/
│   ├── CODEOWNERS
│   └── dependabot.yml
│
├── .env.example
├── .gitignore
├── docker-compose.yml
├── docker-compose.prod.yml
└── README.md
```

---

## 7. Getting Started

### Prerequisites

For local Docker-based execution:

- Docker Desktop.
- Docker Compose.
- Git.
- A Windows, Linux or macOS development environment.
- Sufficient disk space and memory for the application containers.

For development without Docker, use the runtime versions and environment requirements documented in the application package files and `docs/environment.md`.

### Step 1 — Clone the repository

```bash
git clone https://github.com/khushbu12121/WorkSphere.git
cd WorkSphere
```

### Step 2 — Configure environment variables

Create a local environment file from the safe example:

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS:**

```bash
cp .env.example .env
```

Update the placeholder secrets and connection settings according to:

[Environment Configuration Guide](docs/environment.md)

Do not commit the actual `.env` file. Never use the example secrets as production credentials.

### Step 3 — Build and start the local stack

```bash
docker compose up -d --build
```

This builds the configured local services and starts the Compose-managed application stack.

### Step 4 — Verify containers

```bash
docker compose ps
```

Check container health and logs:

```bash
docker compose logs --tail=100
```

For an individual service:

```bash
docker compose logs -f api
docker compose logs -f web
docker compose logs -f analytics
```

### Step 5 — Open the application

Use the local URLs in the following table.

---

## 8. Local Runtime Services

The following host ports are configured for the current local Docker Compose setup.

| Component | Local URL / Port | Purpose |
|---|---|---|
| Web Application | http://localhost:3016 | Frontend |
| Express API | http://localhost:4016 | Backend API |
| Swagger UI | http://localhost:4016/api/docs | API documentation |
| API Health | http://localhost:4016/health | Health check |
| Analytics Service | http://localhost:8016 | FastAPI service |
| FastAPI Documentation | http://localhost:8016/docs | Analytics API documentation |
| PostgreSQL | localhost:5451 | Database connection |
| Redis | localhost:6381 | Cache and queue |
| S3-Compatible Storage | localhost:9016 | Object storage endpoint |
| Storage Secondary Port | localhost:9017 | Additional storage service port |

The container network uses internal service addresses. The API, analytics service, database and worker communicate through Docker Compose networking where configured.

Host ports are intentionally different from several default service ports to avoid conflicts with other applications running locally.

For the complete environment variable and service configuration reference, see:

[docs/environment.md](docs/environment.md)

### Stop the local stack

```bash
docker compose down
```

This stops and removes the Compose containers and network. Persistent volumes are retained unless explicitly removed.

**Warning:** Do not use `docker compose down -v` unless you intentionally want to delete persistent local data.

---

## 9. Demo Accounts

The project includes synthetic demonstration accounts for local testing.

| Email | Role / Organization |
|---|---|
| owner@acme.test | Owner — Acme Labs |
| pm@acme.test | Project Manager — Acme Labs; member of Globex |
| dev1@acme.test | Team Member — Acme Labs |
| dev2@acme.test | Team Member — Acme Labs |
| design@acme.test | Team Member — Acme Labs |
| auditor@acme.test | Auditor — Acme Labs |
| owner@globex.test | Owner — Globex Corporation |
| member@globex.test | Member — Globex Corporation |
| admin@worksphere.test | Platform Administrator |

**Local demo password:** `Password123!`

These credentials are intended exclusively for synthetic local demonstration data. Change or disable them before configuring any shared or non-local environment.

---

## 10. API Documentation

The Express API provides REST endpoints under:

```text
/api/v1
```

The Swagger interface is available at:

http://localhost:4016/api/docs

The FastAPI analytics documentation is available at:

http://localhost:8016/docs

### Major API domains

| Domain | Responsibilities |
|---|---|
| Authentication | Login, refresh, logout, current user |
| Organizations | Organization information, memberships and invitations |
| Teams | Team management |
| Projects | Project lifecycle, milestones and activity |
| Tasks | Task operations, comments, subtasks and history |
| Workflows | Workflow rule management |
| Notifications | In-app notification operations |
| Dashboard | Organizational dashboard |
| Analytics | Project health, workload and productivity |
| Audit | Audit logs and CSV export |
| Integrations | Calendar and external integration endpoints |

The repository also includes a Postman collection:

`postman/WorkSphere.postman_collection.json`

and a local environment template:

`postman/WorkSphere.local.postman_environment.json`

**Note:** The full collection contains both read-only and state-changing requests. Use a disposable test database and review the requests before running the complete collection.

---

## 11. Testing and Quality Assurance

Testing was performed across API, frontend, analytics and browser-based user workflows.

### Automated Test Summary

**135 automated tests passed.**

| Test Layer | Framework | Passed |
|---|---|---:|
| Backend API | Vitest / Supertest | 78 |
| Frontend | Vitest | 17 |
| Python Analytics | pytest | 29 |
| End-to-End Browser Tests | Playwright | 11 |
| **Total** | | **135** |

These figures represent the recorded project test results and are detailed in the testing report.

### Backend API Verification

The API verification includes:

- Authentication and authorization.
- Organization-scoped operations.
- Project and task functionality.
- Validation and error handling.
- Version-aware updates.
- API integration tests.
- Backend linting and type checking.
- Production build verification.

The recorded API coverage after the testing-toolchain update was:

| Metric | Coverage |
|---|---:|
| Statements | 78.71% |
| Branches | 70.98% |
| Functions | 67.63% |
| Lines | 81.70% |

### Frontend Verification

Frontend verification includes:

- Component and unit tests.
- TypeScript validation.
- ESLint checks.
- Production build verification.
- Browser workflow coverage.

### Python Analytics Verification

Python verification includes:

- Analytics service tests.
- Data processing tests.
- Input validation.
- Analytical calculation tests.
- Ruff static checks.

### End-to-End Verification

Playwright tests validate browser-facing application workflows against the running stack.

The recorded local E2E suite completed with 11 passing tests.

### Useful Commands

Run API checks:

```bash
cd apps/api

npm run lint
npm run typecheck
npm test
npm run build
```

Run frontend checks:

```bash
cd apps/web

npm run lint
npm run typecheck
npm test
npm run build
```

Run browser tests:

```bash
cd apps/web

npx playwright test
```

The required application stack must be running and configured with the expected test data before executing E2E tests.

Run Python checks:

```bash
cd services/analytics

ruff check .
pytest
```

For incident drills, use the project scripts and the required local configuration documented in:

[Incident Response Guide](docs/incident-response.md)

---

## 12. Postman Read-Only API Verification

A separate Newman-based read-only API smoke verification was performed on 5 December 2026.

### Recorded Results

| Metric | Result |
|---|---:|
| Newman version | 6.2.3 |
| Selected collection requests | 20 |
| Actual HTTP calls | 21 |
| Failed requests | 0 |
| Test scripts passed | 3 |
| Test scripts failed | 0 |
| Assertions passed | 2 |
| Assertions failed | 0 |
| Iterations | 1 |
| Total duration | 3.1 seconds |
| Average response time | 72 ms |

The 21st HTTP call was an additional `GET /api/v1/me` triggered by the Login test script to populate the organization environment variable.

All 21 recorded HTTP calls returned `200 OK`.

The smoke verification covered:

- Health and readiness.
- Authentication bootstrap.
- Current user and organization information.
- Members, invitations and teams.
- Project and task listing.
- Workflow rules.
- Notifications.
- Dashboard and analytics.
- Audit log and CSV export.
- Calendar export.

No business records were intentionally created, updated or deleted by this read-only verification.

Evidence:

[Postman Read-Only Run Log](docs/evidence/postman-readonly-run.log)

---

## 13. Python Analytics and Data Processing

In addition to serving analytics endpoints, the Python service contains a data-processing package for handling project activity exports.

The processing functionality supports:

- CSV activity input.
- Data validation.
- Project-level aggregation.
- Workload summaries.
- Overdue task reporting.
- Summary generation.
- Invalid-row accounting.

Example execution:

```bash
cd services/analytics

python -m worksphere_analytics.cli \
  samples/sample_activity.csv \
  --out samples/output \
  --now 2026-12-01T12:00:00Z
```

The output includes:

```text
summary.json
projects.csv
workload.csv
overdue_tasks.csv
```

Malformed input rows are accounted for and reported rather than being allowed to silently corrupt analytical results.

---

## 14. Observability and Incident Management

Operational visibility and failure handling are included as part of the system design.

### Health and Readiness

The API exposes:

```text
GET /health
GET /health/ready
```

These endpoints support application health verification.

### Logging and Metrics

The application includes:

- Structured logs.
- Request identifiers.
- Application-level error logging.
- Prometheus metrics.
- Graceful shutdown handling.

### Background Job Reliability

The asynchronous job pipeline includes:

- Retry handling.
- Idempotency support.
- Failed-job tracking.
- Dead-letter processing.

### Incident Response

Incident response documentation covers operational troubleshooting, incident handling and recovery procedures.

Relevant resources:

- [Incident Response](docs/incident-response.md)
- [Testing Report](docs/testing-report.md)
- [Deployment and Recovery](docs/deployment.md)

The repository also contains scripts for backup, restore, restore verification and fault-injection drills.

---

## 15. CI/CD and Git Workflow

WorkSphere uses Git for version control and GitHub Actions for automated validation.

### GitHub Repository

https://github.com/khushbu12121/WorkSphere

The repository is public and contains project history, implementation files, documentation and technical assessment evidence.

### Git Workflow

The project uses a feature-branch and pull-request workflow for documentation and repository changes.

The final documentation and evidence update was delivered through:

- Branch: `docs/final-assessment-evidence`
- Pull Request: #19
- Merge commit: `53e5ab6`
- Status: Merged into `main`

All 6 checks displayed on PR #19 passed.

### Continuous Integration

The repository's GitHub Actions workflows include validation for application code, analytics, Docker builds, dependency/security checks and full-stack browser testing.

The recorded successful CI run completed all 6 checks.

The CI workflow is maintained under:

`.github/workflows/`

### Important Distinction

CI validation and Docker image builds are not the same as deploying an application.

WorkSphere has GitHub CI verification and local Docker execution, but no public production deployment has been performed.

---

## 16. Documentation and Evidence

The project includes supporting documentation for architecture, implementation decisions, environment configuration, testing, assessment coverage, incident handling and operational workflows.

| Document | Purpose |
|---|---|
| [Architecture](docs/architecture.md) | System architecture, design decisions and trade-offs |
| [API Guide](docs/api.md) | API documentation and usage |
| [Environment](docs/environment.md) | Environment variables, service URLs and configuration |
| [Deployment](docs/deployment.md) | Deployment preparation, infrastructure and recovery documentation |
| [Testing Report](docs/testing-report.md) | Test results and validation evidence |
| [Assessment Coverage](docs/assessment-coverage.md) | Assessment-wise implementation and evidence mapping |
| [Git Workflow](docs/git-workflow.md) | Repository and collaboration workflow |
| [Incident Response](docs/incident-response.md) | Incident handling and recovery documentation |

Additional resources:

- Architecture diagrams: `docs/diagrams/`
- Screenshots: `docs/screenshots/`
- Technical evidence: `docs/evidence/`
- Postman collection: `postman/`
- CI workflows: `.github/workflows/`

The assessment coverage matrix should be treated as the detailed source of truth for individual assessment completion and remaining evidence.

---

## 17. Known Limitations and Future Improvements

WorkSphere has been implemented and verified locally, but several capabilities require additional production-oriented work before the platform can be treated as deployment-ready.

### 17.1 Database-Level Tenant Security

Tenant isolation currently relies on application-level authorization and organization-scoped queries.

PostgreSQL Row-Level Security policies have not yet been enabled.

**Future improvement:** Introduce and test database-level RLS policies as an additional isolation layer.

### 17.2 External Email Delivery

The email integration supports a local outbox and SMTP adapter.

Actual external email delivery requires valid SMTP provider credentials and configuration.

### 17.3 Subscription Billing

The billing integration is sandbox-oriented.

A live payment provider integration, production credentials and payment compliance checks would be required before real transactions.

### 17.4 Object Storage

The local runtime uses an S3-compatible Silo-based storage service.

A managed production storage provider would require its own configuration, credentials, retention policies and access controls.

### 17.5 Production Deployment

No production or public deployment has been performed.

A deployment would require:

- Production infrastructure.
- Secure secret management.
- TLS and domain configuration.
- Managed database and backup configuration.
- Production storage configuration.
- Network and access policies.
- Monitoring and alerting.
- Operational acceptance testing.

### 17.6 Collaboration and Governance Evidence

The repository contains Git history, CI workflows and a merged feature-branch PR.

Further evidence for branch protection, multi-contributor conflict resolution and repository governance can be expanded where required by the assessment rubric.

These limitations and follow-ups are also reflected in the assessment coverage documentation.

---

## 18. Deployment Status

**WorkSphere has not been deployed.**

This is intentional.

The project has been implemented, tested, documented, built and verified in the local environment, with GitHub-based source control and CI validation.

Docker Compose and production-oriented configuration files are included as infrastructure preparation, not as evidence of a completed production deployment.

No production hosting, public application URL or live customer environment is claimed.

---

## 19. Project Summary

WorkSphere brings together several important software engineering areas in one integrated project:

- Multi-tenant SaaS architecture.
- Full-stack application development.
- REST API design.
- Authentication and role-based authorization.
- Relational database modelling.
- Asynchronous job processing.
- Real-time collaboration.
- Python-based analytics.
- External integration adapters.
- Docker and container orchestration.
- Automated testing and end-to-end validation.
- CI workflows.
- Technical documentation.
- Incident response and recovery preparation.

### Verified Project Highlights

| Area | Recorded Result |
|---|---|
| Automated application tests | 135 passed |
| API tests | 78 passed |
| Frontend tests | 17 passed |
| Python tests | 29 passed |
| Playwright E2E tests | 11 passed |
| Newman smoke verification | 21 HTTP calls, 0 failed |
| Newman assertions | 2 passed |
| GitHub PR #19 | Merged |
| PR checks | 6/6 passed |
| Local Docker runtime | Built and verified |
| Architecture and evidence documentation | Updated |
| Production deployment | Not performed |

---

## 20. Author and Repository

**Project:** WorkSphere — Multi-Tenant Project Management & Workflow Automation Platform

**GitHub Repository:** https://github.com/khushbu12121/WorkSphere

**Primary Implementation Areas:** Frontend, backend APIs, database design, analytics, asynchronous processing, infrastructure, testing, CI and technical documentation.

**Project Status:** Locally implemented and verified; deployment intentionally not performed.

---

*WorkSphere was developed as a comprehensive full-stack engineering project demonstrating the design and implementation of a multi-tenant project and workflow management platform.*