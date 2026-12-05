# Git & engineering collaboration (Assessment 10)

> **Honest status:** per the project instructions no Git repository was initialised, no commits/branches were created and nothing was pushed. This assessment's *history-based* evidence (meaningful commit history, PRs, resolved conflicts, branch protection screenshots) must be produced by you when you put the code into the designated GitHub repository. Everything that can be prepared as files is included and ready.

## Prepared in this repository
| File | Purpose |
|---|---|
| `.github/CODEOWNERS` | Area owners (replace `@your-org/*` teams) → required reviews |
| `.github/pull_request_template.md` | Review checklist (authZ server-side, tenancy, validation, transactions/outbox, indexes, secrets, docs) |
| `.github/ISSUE_TEMPLATE/*` | Bug & feature templates with acceptance criteria / tenancy section |
| `.github/dependabot.yml` | Weekly dependency PRs |
| `.github/workflows/ci.yml` | Required status checks |
| `.gitignore` | Excludes `.env`, build output, backups, test artefacts |

## Suggested branching model
* `main` — protected, always deployable; releases are tags `vX.Y.Z`.
* Short-lived branches: `feat/<area>-<topic>`, `fix/<issue>-<topic>`, `chore/…`, `docs/…`.
* Conventional commits: `feat(tasks): optimistic concurrency with version column`, `fix(jobs): dedupe notifications by idempotency key`, `test(tenancy): cross-tenant attack suite`.

## Suggested commit sequence (one PR each) to build a readable history
1. `chore: scaffold monorepo (api, web, analytics) + tooling`
2. `feat(db): schema, constraints, indexes, initial migration, seed`
3. `feat(auth): login, refresh rotation with reuse detection, logout, RBAC`
4. `feat(orgs): organizations, members, roles, teams, invitations`
5. `feat(projects): projects, members, milestones, activity`
6. `feat(tasks): tasks, subtasks, comments, attachments, filters`
7. `feat(tasks): optimistic concurrency control + conflict UI` *(capstone)*
8. `feat(jobs): outbox, BullMQ worker, idempotent notifications, dead-letter`
9. `feat(workflows): rule engine + defaults`
10. `feat(realtime): Socket.IO org/user rooms`
11. `feat(analytics): python processing package + FastAPI service + HMAC client`
12. `feat(integrations): email adapter, S3 storage, webhooks, sandbox billing, ICS`
13. `feat(web): app shell, dashboard, boards, task detail, admin`
14. `test: API, Python, component and Playwright suites`
15. `ci: GitHub Actions CI + release pipeline`
16. `chore(docker): images, compose, nginx, backups`
17. `docs: architecture, API, incidents, deployment, coverage matrix`

## Branch protection to enable on `main`
Require PR + 1 approval (CODEOWNERS), dismiss stale approvals, require status checks `API`, `Web`, `Analytics`, `End-to-end`, `Docker`, `Dependency & secret scanning`, require branches up to date, require linear history, block force pushes/deletions, require signed commits (optional).

## Conflict resolution procedure
`git fetch origin && git rebase origin/main` → resolve file by file (schema conflicts: regenerate migration with `npm run db:generate` instead of hand-merging SQL; lockfiles: re-run `npm install`) → run `npm test`/`pytest` → `git push --force-with-lease`. Document non-trivial resolutions in the PR description.
