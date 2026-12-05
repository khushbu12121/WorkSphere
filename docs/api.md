# WorkSphere API guide

* **Swagger UI:** http://localhost:4016/api/docs · **OpenAPI JSON:** http://localhost:4016/api/openapi.json (source `apps/api/src/docs/openapi.yaml`)
* **FastAPI docs:** http://localhost:8016/docs (local host access; Docker internal URL: http://analytics:8000/docs)
* **Postman:** import `postman/WorkSphere.postman_collection.json` + `postman/WorkSphere.local.postman_environment.json`. The *Login* request stores `accessToken` and `orgId` automatically.

## Versioning
All business endpoints are under `/api/v1`. Breaking changes ship as `/api/v2` side-by-side; additive fields are non-breaking.

## Authentication
```bash
curl -s -c cookies.txt -X POST http://localhost:4016/api/v1/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"pm@acme.test","password":"Password123!"}'
# → {"data":{"user":{...},"accessToken":"eyJ…","expiresIn":900}}   + Set-Cookie: ws_refresh=…; HttpOnly; Path=/api/v1/auth

TOKEN=eyJ…
curl -s http://localhost:4016/api/v1/me -H "Authorization: Bearer $TOKEN"        # organizations + roles
ORG=<organization id>
curl -s http://localhost:4016/api/v1/projects -H "Authorization: Bearer $TOKEN" -H "X-Org-Id: $ORG"

curl -s -b cookies.txt -c cookies.txt -X POST http://localhost:4016/api/v1/auth/refresh   # rotate
curl -s -b cookies.txt -X POST http://localhost:4016/api/v1/auth/logout                   # revoke
```
Access tokens: HS256 JWT, 15 minutes. Refresh tokens: 14 days, single use; re-presenting a rotated token returns `401 TOKEN_REUSED` and revokes the whole family.

## Roles
| Capability | Owner | Project Manager | Member | Auditor | Platform admin |
|---|---|---|---|---|---|
| Read projects / tasks / analytics | ✔ | ✔ | ✔ | ✔ (read-only) | via own org membership |
| Create projects | ✔ | ✔ | – | – | |
| Edit/delete project | ✔ any | ✔ projects they manage | – | – | |
| Create / update tasks | ✔ | ✔ | ✔ (own projects) | – | |
| Delete tasks | ✔ | ✔ | – | – | |
| Invite members | ✔ (any role) | ✔ (not owners) | – | – | |
| Change roles / remove members | ✔ | – | – | – | |
| Workflow rules toggle | ✔ | ✔ | view | – | |
| Audit log | ✔ | – | – | ✔ | |
| `/admin/*` (tenants, jobs, drills) | – | – | – | – | ✔ |

## Error format
```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed",
             "details": [{ "path": "title", "message": "String must contain at least 2 character(s)" }],
             "requestId": "5d0c…" } }
```
| HTTP | code(s) |
|---|---|
| 400 | `BAD_REQUEST`, `INVALID_JSON` |
| 401 | `UNAUTHORIZED`, `TOKEN_REUSED`, `INVALID_SIGNATURE` |
| 403 | `FORBIDDEN` (role / not a member of `X-Org-Id`) |
| 404 | `NOT_FOUND` (also for other tenants' ids), `ROUTE_NOT_FOUND` |
| 409 | `CONFLICT`, `DUPLICATE`, **`STALE_UPDATE`** |
| 413 | `FILE_TOO_LARGE` |
| 422 | `VALIDATION_ERROR` |
| 429 | `RATE_LIMITED` |
| 503 | `REQUEST_TIMEOUT`, `DATABASE_UNAVAILABLE`, `ANALYTICS_UNAVAILABLE` |
Stack traces are never returned; every response carries `X-Request-Id`.

## Pagination, filtering, sorting
`GET /api/v1/tasks?projectId=…&status=IN_PROGRESS&priority=HIGH&assigneeId=me&label=frontend&search=login&overdue=true&sort=-priority&page=2&pageSize=25`
```json
{ "data": [ … ], "meta": { "page": 2, "pageSize": 25, "total": 61, "totalPages": 3 } }
```
`pageSize` max 100. Sort keys: `dueDate, priority, createdAt, updatedAt, position` (prefix `-` for descending).

## Optimistic concurrency
```bash
curl -X PATCH …/api/v1/tasks/$ID -H "Authorization: Bearer $T" -H "X-Org-Id: $ORG" \
  -H 'Content-Type: application/json' -d '{"version":3,"status":"DONE"}'      # or header If-Match: "3"
# 200 → {"data":{…,"version":4}}  ETag: "4"
# 409 → {"error":{"code":"STALE_UPDATE","details":{"yourVersion":3,"currentVersion":4,"current":{…}}}}
```

## Webhooks (inbound)
`POST /api/v1/webhooks/{billing-sandbox|generic}` with header
`X-WorkSphere-Signature: t=<unix>,v1=<hex HMAC-SHA256(WEBHOOK_SECRET, "<t>.<raw body>")>`; timestamps older than 5 min are rejected (replay protection).
Body `{ "id": "evt_123", "type": "subscription.updated", "data": { "orgId": "…", "plan": "PRO" } }`. The event is persisted with `UNIQUE(provider, event_id)`; a redelivery answers `200 {"duplicate": true}` without side effects.
Node example: `apps/api/src/integrations/webhookSignature.ts → signWebhook(secret, rawBody)`.

## Rate limits
* Auth endpoints: 20 **failed** attempts / minute / IP (successful requests don't count).
* All `/api`: 600 requests / minute / IP. Production nginx adds 20 r/s per IP for `/api` and 10 r/min for `/api/v1/auth`.
* Responses include `RateLimit-*` headers (IETF draft-7).

## Service-to-service (Express → FastAPI)
Headers: `X-Service-Id: worksphere-api`, `X-Timestamp`, `X-Signature = HMAC-SHA256(SERVICE_SHARED_SECRET, "<ts>.<raw body>")`, `X-Request-Id`. Unknown client, bad signature, or >300 s skew → 401. Timeout 5 s, one retry on network/5xx, never on 4xx; failure → `503 ANALYTICS_UNAVAILABLE` (core features unaffected).
