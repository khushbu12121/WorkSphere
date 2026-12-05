import json
import time
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from worksphere_analytics.api.main import app
from worksphere_analytics.api.security import sign
from worksphere_analytics.api.settings import get_settings

client = TestClient(app)
SECRET = get_settings().service_shared_secret


def signed_post(path: str, payload: dict, *, secret: str = SECRET, client_id: str = "worksphere-api", ts: int | None = None):
    body = json.dumps(payload).encode()
    t = str(ts if ts is not None else int(time.time()))
    return client.post(path, content=body, headers={"Content-Type": "application/json", "X-Service-Id": client_id, "X-Timestamp": t, "X-Signature": sign(secret, t, body)})


def iso(days: float) -> str:
    return (datetime.now(UTC) + timedelta(days=days)).isoformat()


TASKS = [
    {"id": "1", "project_id": "p1", "project_name": "Alpha", "assignee_id": "u1", "assignee_name": "Ann", "status": "DONE", "priority": "HIGH",
     "created_at": iso(-10), "started_at": iso(-9), "completed_at": iso(-8), "due_date": iso(-7)},
    {"id": "2", "project_id": "p1", "project_name": "Alpha", "assignee_id": "u1", "assignee_name": "Ann", "status": "IN_PROGRESS", "created_at": iso(-5), "due_date": iso(-1)},
    {"id": "3", "project_id": "p2", "project_name": "Beta", "assignee_id": "u2", "assignee_name": "Ben", "status": "TODO", "created_at": iso(-2), "due_date": iso(5)},
]


def test_health_and_ready_are_public():
    assert client.get("/health").json()["status"] == "ok"
    r = client.get("/ready")
    assert r.status_code == 200 and r.json()["checks"]["engine"] is True


def test_openapi_docs_available():
    spec = client.get("/openapi.json").json()
    assert "/v1/analytics/project-health" in spec["paths"]


def test_project_health_happy_path():
    r = signed_post("/v1/analytics/project-health", {"org_id": "org-1", "tasks": TASKS})
    assert r.status_code == 200
    body = r.json()
    assert body["summary"]["total_tasks"] == 3
    names = {p["project_name"]: p for p in body["projects"]}
    assert names["Alpha"]["overdue"] == 1 and names["Alpha"]["completed"] == 1
    assert r.headers.get("x-request-id")


def test_team_workload_and_productivity():
    w = signed_post("/v1/analytics/team-workload", {"org_id": "o", "tasks": TASKS}).json()
    assert {m["assignee_name"] for m in w["members"]} == {"Ann", "Ben"}
    p = signed_post("/v1/analytics/productivity", {"org_id": "o", "window_days": 28, "tasks": TASKS}).json()
    assert p["completed_in_window"] == 1
    assert p["cycle_time_hours"]["count"] == 1
    assert p["delivery"]["on_time"] == 1


@pytest.mark.parametrize("kwargs,detail", [
    ({"secret": "wrong-secret-wrong-secret"}, "invalid signature"),
    ({"client_id": "evil-service"}, "unknown service client"),
    ({"ts": int(time.time()) - 3600}, "timestamp outside allowed window"),
])
def test_rejects_unauthenticated_service_calls(kwargs, detail):
    r = signed_post("/v1/analytics/project-health", {"org_id": "o", "tasks": []}, **kwargs)
    assert r.status_code == 401
    assert r.json()["detail"] == detail


def test_rejects_missing_headers():
    r = client.post("/v1/analytics/productivity", json={"org_id": "o", "tasks": []})
    assert r.status_code == 401


def test_tampered_body_fails_signature():
    body = json.dumps({"org_id": "o", "tasks": []}).encode()
    t = str(int(time.time()))
    r = client.post("/v1/analytics/project-health", content=body.replace(b'"o"', b'"x"'),
                    headers={"Content-Type": "application/json", "X-Service-Id": "worksphere-api", "X-Timestamp": t, "X-Signature": sign(SECRET, t, body)})
    assert r.status_code == 401


def test_validation_errors_are_structured():
    bad = [{"id": "1", "project_id": "p", "status": "WRONG", "created_at": "nope"}]
    r = signed_post("/v1/analytics/project-health", {"org_id": "o", "tasks": bad})
    assert r.status_code == 422
    err = r.json()["error"]
    assert err["code"] == "VALIDATION_ERROR"
    assert any("status" in d["path"] for d in err["details"])
    r2 = signed_post("/v1/analytics/productivity", {"org_id": "o", "window_days": 1, "tasks": []})
    assert r2.status_code == 422


def test_completed_before_created_rejected():
    t = [{"id": "1", "project_id": "p", "status": "DONE", "created_at": iso(-1), "completed_at": iso(-3)}]
    assert signed_post("/v1/analytics/project-health", {"org_id": "o", "tasks": t}).status_code == 422


def test_activity_export_upload_uses_processing_package():
    csv_body = b"task_id,project_id,status,created_at,completed_at\n1,p,DONE,2026-11-01T00:00:00Z,2026-11-02T00:00:00Z\n2,p,BOGUS,2026-11-01T00:00:00Z,\n"
    t = str(int(time.time()))
    headers = {"Content-Type": "text/csv", "X-Service-Id": "worksphere-api", "X-Timestamp": t, "X-Signature": sign(SECRET, t, csv_body)}
    r = client.post("/v1/reports/activity-export", content=csv_body, headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["rows_valid"] == 1 and r.json()["rows_invalid"] == 1
    bad = b"foo,bar\n1,2\n"
    h2 = {**headers, "X-Signature": sign(SECRET, t, bad)}
    assert client.post("/v1/reports/activity-export", content=bad, headers=h2).status_code == 400
