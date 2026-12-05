"""FastAPI analytics service — independently deployable; owns calculations, not business data."""

from __future__ import annotations

import io
import logging
import time
import uuid
from datetime import UTC, datetime

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .. import __version__
from ..processing import InputFormatError, MetricsAccumulator, process_export
from ..processing.records import TaskRecord
from .models import AnalyticsRequest, TaskIn
from .security import require_service_auth
from .settings import get_settings

logging.basicConfig(level=logging.INFO, format='{"ts":"%(asctime)s","level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}')
log = logging.getLogger("worksphere.analytics")

app = FastAPI(
    title="WorkSphere Analytics Service",
    version=__version__,
    description="Project health, team workload, productivity, cycle-time and delivery analytics. "
                "All /v1 endpoints require HMAC service authentication (X-Service-Id, X-Timestamp, X-Signature).",
)
STARTED = time.time()


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = request.headers.get("x-request-id") or str(uuid.uuid4())
    t0 = time.perf_counter()
    response = await call_next(request)
    response.headers["X-Request-Id"] = rid
    if not request.url.path.startswith("/health"):
        log.info("%s %s %s %.1fms rid=%s", request.method, request.url.path, response.status_code, (time.perf_counter() - t0) * 1000, rid)
    return response


@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    details = [{"path": ".".join(str(p) for p in e["loc"][1:]), "message": e["msg"]} for e in exc.errors()[:50]]
    return JSONResponse(status_code=422, content={"error": {"code": "VALIDATION_ERROR", "message": "Invalid analytics payload", "details": details}})


@app.exception_handler(Exception)
async def unhandled(request: Request, exc: Exception):
    log.exception("unhandled error")
    return JSONResponse(status_code=500, content={"error": {"code": "INTERNAL_ERROR", "message": "Analytics computation failed"}})


@app.get("/health", tags=["health"])
def health():
    return {"status": "ok", "service": "worksphere-analytics", "version": __version__, "uptime_s": round(time.time() - STARTED)}


@app.get("/ready", tags=["health"])
def ready():
    s = get_settings()
    checks = {"secret_configured": len(s.service_shared_secret) >= 16}
    try:  # self-test of the computation engine
        acc = MetricsAccumulator()
        acc.add(TaskRecord(task_id="t", project_id="p", status="DONE", created_at=datetime.now(UTC), completed_at=datetime.now(UTC)))
        checks["engine"] = acc.total == 1
    except Exception:  # pragma: no cover
        checks["engine"] = False
    ok = all(checks.values())
    return JSONResponse(status_code=200 if ok else 503, content={"status": "ready" if ok else "not_ready", "checks": checks})


def _records(tasks: list[TaskIn]):
    for t in tasks:
        yield TaskRecord(
            task_id=t.id, project_id=t.project_id, project_name=t.project_name, project_due_date=_utc(t.project_due_date),
            assignee_id=t.assignee_id, assignee_name=t.assignee_name or "", status=t.status, priority=t.priority,
            created_at=_utc(t.created_at), started_at=_utc(t.started_at), completed_at=_utc(t.completed_at), due_date=_utc(t.due_date),  # type: ignore[arg-type]
        )


def _utc(d):
    if d is None:
        return None
    return d if d.tzinfo else d.replace(tzinfo=UTC)


def _accumulate(req: AnalyticsRequest) -> MetricsAccumulator:
    if len(req.tasks) > get_settings().max_tasks_per_request:
        raise HTTPException(413, "too many tasks in one request")
    acc = MetricsAccumulator(window_days=req.window_days)
    for r in _records(req.tasks):
        acc.add(r)
    return acc


@app.post("/v1/analytics/project-health", tags=["analytics"])
def project_health(req: AnalyticsRequest, _client: str = Depends(require_service_auth)):
    acc = _accumulate(req)
    return {"org_id": req.org_id, "summary": acc.summary(), "projects": acc.project_health()}


@app.post("/v1/analytics/team-workload", tags=["analytics"])
def team_workload(req: AnalyticsRequest, _client: str = Depends(require_service_auth)):
    acc = _accumulate(req)
    return {"org_id": req.org_id, "summary": acc.summary(), **acc.team_workload()}


@app.post("/v1/analytics/productivity", tags=["analytics"])
def productivity(req: AnalyticsRequest, _client: str = Depends(require_service_auth)):
    acc = _accumulate(req)
    return {"org_id": req.org_id, "summary": acc.summary(), **acc.productivity()}


@app.post("/v1/reports/activity-export", tags=["reports"], openapi_extra={"requestBody": {"content": {"text/csv": {"schema": {"type": "string"}}}, "required": True}})
async def activity_export(request: Request, _client: str = Depends(require_service_auth)):
    """Process a raw CSV export body (Content-Type: text/csv) with the streaming processing package.

    The body is signed byte-for-byte by the caller, so it is sent raw rather than as multipart.
    """
    raw = await request.body()  # already buffered by the signature check
    if len(raw) > get_settings().max_upload_bytes:
        raise HTTPException(413, "file too large")
    try:
        rep = process_export(io.StringIO(raw.decode("utf-8-sig", errors="replace")), out_dir=None)
    except InputFormatError as e:
        raise HTTPException(400, str(e)) from None
    d = rep.to_dict()
    d.pop("outputs", None)
    return d
