## What & why
<!-- Link the issue: Closes #123 -->

## How was this tested?
- [ ] Unit / API tests added or updated (`npm test`, `pytest`)
- [ ] E2E impact considered (`npx playwright test`)
- [ ] Manually verified in the UI

## Review checklist
- [ ] Authorization enforced on the server (role + tenant `orgId` scoping) — not only hidden in the UI
- [ ] Inputs validated with Zod / Pydantic; errors use the standard `{ error: { code, message, requestId } }` format
- [ ] Multi-step writes wrapped in a transaction; side effects go through the job outbox with an idempotency key
- [ ] New DB access patterns are indexed; migration generated with `npm run db:generate`
- [ ] No secrets, personal data or stack traces in code, logs or responses
- [ ] OpenAPI spec / Postman collection / docs updated
- [ ] Backwards compatible, or migration/rollback notes included
