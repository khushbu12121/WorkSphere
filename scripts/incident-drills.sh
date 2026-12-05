#!/usr/bin/env bash
# Incident-response drills against a RUNNING stack started with CHAOS_ENABLED=true (never production).
# Writes evidence to docs/evidence/incident-drills.log. Requires: curl, node (for JSON parsing).
#   API=http://localhost:4000 scripts/incident-drills.sh
set -uo pipefail
API="${API:-http://localhost:4000}"
OUT="${OUT:-docs/evidence/incident-drills.log}"
mkdir -p "$(dirname "$OUT")"; : > "$OUT"
log() { echo "$*" | tee -a "$OUT"; }
j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const o=JSON.parse(s);console.log($1)}catch(e){console.log('<non-json>')}})"; }
login() { curl -s -X POST "$API/api/v1/auth/login" -H 'content-type: application/json' -d "{\"email\":\"$1\",\"password\":\"Password123!\"}" | j 'o.data.accessToken'; }
orgid() { curl -s "$API/api/v1/me" -H "authorization: Bearer $1" | j "o.data.organizations.find(x=>x.name==='$2').id"; }

ADMIN=$(login admin@worksphere.test); PM=$(login pm@acme.test); DEV=$(login dev1@acme.test); GLOBEX=$(login owner@globex.test)
ACME=$(orgid "$PM" "Acme Labs"); GORG=$(orgid "$GLOBEX" "Globex Corporation")
H_PM=(-H "authorization: Bearer $PM" -H "x-org-id: $ACME" -H 'content-type: application/json')
H_DEV=(-H "authorization: Bearer $DEV" -H "x-org-id: $ACME" -H 'content-type: application/json')
chaos() { curl -s -X POST "$API/api/v1/admin/chaos" -H "authorization: Bearer $ADMIN" -H 'content-type: application/json' -d "$1" > /dev/null; }
log "WorkSphere incident drills — $(date -u +%FT%TZ) — target $API"

log ""; log "── Drill 1: database latency ─────────────────────────────"
chaos '{"dbLatencyMs":12000}'
START=$(date +%s%N); R=$(curl -s -w ' HTTP%{http_code}' "$API/api/v1/projects" "${H_PM[@]}"); END=$(date +%s%N)
log "with 12s injected latency → $R  (answered in $(( (END-START)/1000000 )) ms, REQUEST_TIMEOUT_MS bound)"
log "readiness: $(curl -s -m 5 "$API/health/ready" || echo timeout)"
chaos '{"reset":true}'; sleep 13
log "after recovery → HTTP$(curl -s -o /dev/null -w '%{http_code}' "$API/api/v1/projects" "${H_PM[@]}")"

log ""; log "── Drill 2: Redis outage (job enqueue) ───────────────────"
PID=$(curl -s "$API/api/v1/projects?search=WEB" "${H_PM[@]}" | j 'o.data[0].id')
DEVID=$(curl -s "$API/api/v1/me" -H "authorization: Bearer $DEV" | j 'o.data.user.id')
chaos '{"redisDown":true}'
T=$(curl -s -X POST "$API/api/v1/tasks" "${H_PM[@]}" -d "{\"projectId\":\"$PID\",\"title\":\"Drill: created during Redis outage\",\"assigneeId\":\"$DEVID\"}" | j 'o.data.id')
log "task created during outage: $T (request succeeded)"
log "job ledger PENDING: $(curl -s "$API/api/v1/admin/jobs?status=PENDING" -H "authorization: Bearer $ADMIN" | j 'o.meta.total')"
chaos '{"redisDown":false}'
log "sweep after recovery: $(curl -s -X POST "$API/api/v1/admin/jobs/sweep" -H "authorization: Bearer $ADMIN" | j 'JSON.stringify(o.data)')"
sleep 3
log "dev1 notifications for that task: $(curl -s "$API/api/v1/notifications?pageSize=100" "${H_DEV[@]}" | j "o.data.filter(n=>n.link==='/tasks/$T').length") (expected 1)"

log ""; log "── Drill 3: duplicate background jobs ────────────────────"
log "re-sweeping the same outbox twice more…"
curl -s -X POST "$API/api/v1/admin/jobs/sweep" -H "authorization: Bearer $ADMIN" > /dev/null; curl -s -X POST "$API/api/v1/admin/jobs/sweep" -H "authorization: Bearer $ADMIN" > /dev/null; sleep 2
log "dev1 notifications for that task: $(curl -s "$API/api/v1/notifications?pageSize=100" "${H_DEV[@]}" | j "o.data.filter(n=>n.link==='/tasks/$T').length") (expected still 1)"

log ""; log "── Drill 4: external email failure ───────────────────────"
chaos '{"emailFailure":true}'; sleep 3   # let the worker pick up the shared drill state
INV=$(curl -s -X POST "$API/api/v1/org/invitations" "${H_PM[@]}" -d "{\"email\":\"drill-$(date +%s)@acme.test\",\"role\":\"MEMBER\"}" | j 'o.data.id')
log "invitation created while email provider is down: $INV (API unaffected)"
log "waiting for retries with exponential backoff (2s,4s,8s,16s)…"; sleep 35
DEAD=$(curl -s "$API/api/v1/admin/jobs?status=DEAD" -H "authorization: Bearer $ADMIN" | j "JSON.stringify(o.data.filter(x=>x.idempotencyKey==='invite:$INV:email').map(x=>({id:x.id,status:x.status,attempts:x.attempts,lastError:x.lastError})))")
log "dead-lettered: $DEAD"
chaos '{"emailFailure":false}'; sleep 3   # provider recovered; worker picks up the state
JID=$(echo "$DEAD" | j 'o[0]&&o[0].id')
[ -n "$JID" ] && [ "$JID" != "undefined" ] && log "manual retry after recovery: $(curl -s -X POST "$API/api/v1/admin/jobs/$JID/retry" -H "authorization: Bearer $ADMIN" | j 'JSON.stringify(o.data)')"
sleep 3
log "final job status: $(curl -s "$API/api/v1/admin/jobs?pageSize=100" -H "authorization: Bearer $ADMIN" | j "JSON.stringify(o.data.filter(x=>x.idempotencyKey==='invite:$INV:email').map(x=>x.status))")"

log ""; log "── Drill 5+7: stale update / simultaneous edits ──────────"
V=$(curl -s "$API/api/v1/tasks/$T" "${H_PM[@]}" | j 'o.data.version')
TMP=$(mktemp -d)
curl -s -o "$TMP/a" -w '%{http_code}' -X PATCH "$API/api/v1/tasks/$T" "${H_PM[@]}" -d "{\"version\":$V,\"status\":\"IN_REVIEW\"}" > "$TMP/a.code" &
curl -s -o "$TMP/b" -w '%{http_code}' -X PATCH "$API/api/v1/tasks/$T" "${H_DEV[@]}" -d "{\"version\":$V,\"status\":\"BLOCKED\"}" > "$TMP/b.code" &
wait
for who in a b; do
  name=$([ $who = a ] && echo "PM " || echo "DEV")
  log "$name (sent version $V) → HTTP$(cat "$TMP/$who.code") $(j 'o.error?o.error.code+" (currentVersion "+o.error.details.currentVersion+")":"saved as v"+o.data.version+" status "+o.data.status' < "$TMP/$who")"
done
log "activity entries: $(curl -s "$API/api/v1/tasks/$T/activity" "${H_PM[@]}" | j "o.data.map(a=>a.type).join(', ')")"

log ""; log "── Drill 6: cross-tenant access attempt ──────────────────"
log "Globex token + Acme org header → HTTP$(curl -s -o /dev/null -w '%{http_code}' "$API/api/v1/projects" -H "authorization: Bearer $GLOBEX" -H "x-org-id: $ACME")"
log "Globex token + own org, Acme task id → HTTP$(curl -s -o /dev/null -w '%{http_code}' "$API/api/v1/tasks/$T" -H "authorization: Bearer $GLOBEX" -H "x-org-id: $GORG")"
log "Globex PATCH of Acme task → HTTP$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$API/api/v1/tasks/$T" -H "authorization: Bearer $GLOBEX" -H "x-org-id: $GORG" -H 'content-type: application/json' -d '{"version":1,"title":"pwned"}')"
chaos '{"reset":true}'
log ""; log "done."
