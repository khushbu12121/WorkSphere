import csv
import io
import json
from datetime import UTC, datetime, timedelta

import pytest

from benchmarks.generate import NOW, generate
from worksphere_analytics.processing import InputFormatError, MetricsAccumulator, RecordError, parse_row, process_export, read_chunks
from worksphere_analytics.processing.metrics import RunningStats

H = "task_id,project_id,project_name,assignee_id,assignee_name,status,priority,created_at,started_at,completed_at,due_date\n"


def csv_text(*rows: str) -> io.StringIO:
    return io.StringIO(H + "\n".join(rows) + "\n")


def test_parse_row_valid_and_timezone_defaults_to_utc():
    r = parse_row({"task_id": "t1", "project_id": "p1", "status": "done", "created_at": "2026-11-01T10:00:00", "completed_at": "2026-11-02T10:00:00Z"})
    assert r.status == "DONE"
    assert r.created_at.tzinfo is not None
    assert r.cycle_time_hours() == 24.0


@pytest.mark.parametrize("row,msg", [
    ({"project_id": "p", "status": "TODO", "created_at": "2026-01-01"}, "task_id is required"),
    ({"task_id": "t", "status": "TODO", "created_at": "2026-01-01"}, "project_id is required"),
    ({"task_id": "t", "project_id": "p", "status": "NOPE", "created_at": "2026-01-01"}, "invalid status"),
    ({"task_id": "t", "project_id": "p", "status": "TODO", "created_at": "yesterday"}, "not an ISO-8601"),
    ({"task_id": "t", "project_id": "p", "status": "DONE", "created_at": "2026-01-01"}, "DONE task without completed_at"),
    ({"task_id": "t", "project_id": "p", "status": "DONE", "created_at": "2026-01-05", "completed_at": "2026-01-01"}, "before created_at"),
    ({"task_id": "t", "project_id": "p", "status": "TODO", "priority": "MEGA", "created_at": "2026-01-01"}, "invalid priority"),
])
def test_parse_row_rejects_malformed(row, msg):
    with pytest.raises(RecordError, match=msg):
        parse_row(row)


def test_reader_chunks_never_exceed_size():
    rows = [f"t{i},p1,P,u1,U,TODO,LOW,2026-11-01,,," for i in range(23)]
    chunks = list(read_chunks(csv_text(*rows), chunk_size=5))
    assert [len(c) for c in chunks] == [5, 5, 5, 5, 3]


def test_reader_rejects_missing_required_columns():
    with pytest.raises(InputFormatError, match="missing required column"):
        list(read_chunks(io.StringIO("foo,bar\n1,2\n")))
    with pytest.raises(InputFormatError, match="empty"):
        list(read_chunks(io.StringIO("")))


def test_pipeline_counts_invalid_rows_and_continues(tmp_path):
    src = csv_text(
        "t1,p1,Alpha,u1,Ann,DONE,HIGH,2026-11-01T00:00:00Z,2026-11-01T12:00:00Z,2026-11-02T00:00:00Z,2026-11-05",
        "t2,p1,Alpha,u1,Ann,TODO,LOW,2026-11-01T00:00:00Z,,,2026-11-10",
        "t3,,Alpha,u2,Ben,TODO,LOW,2026-11-01T00:00:00Z,,,",  # missing project
        "t4,p2,Beta,u2,Ben,BLOCKED,URGENT,garbage,,,",         # bad date
        "t1,p1,Alpha,u1,Ann,DONE,HIGH,2026-11-01T00:00:00Z,2026-11-01T12:00:00Z,2026-11-02T00:00:00Z,2026-11-05",  # duplicate
    )
    now = datetime(2026, 11, 20, tzinfo=UTC)
    rep = process_export(src, out_dir=tmp_path, now=now)
    assert (rep.rows_read, rep.rows_valid, rep.rows_invalid, rep.duplicates_skipped) == (5, 2, 2, 1)
    assert {e["line"] for e in rep.errors} == {4, 5}
    assert rep.overdue_count == 1
    overdue = list(csv.DictReader(open(tmp_path / "overdue_tasks.csv")))
    assert overdue[0]["task_id"] == "t2" and overdue[0]["days_overdue"] == "10"
    summary = json.loads((tmp_path / "summary.json").read_text())
    assert summary["summary"]["total_tasks"] == 2
    assert (tmp_path / "projects.csv").exists() and (tmp_path / "workload.csv").exists()
    assert rep.productivity["cycle_time_hours"]["mean"] == 12.0  # started→completed


def test_streaming_equals_in_memory_on_generated_data(tmp_path):
    f = tmp_path / "gen.csv"
    generate(f, 3000, seed=5)
    a = process_export(f, chunk_size=97, now=NOW)
    b = process_export(f, chunk_size=10_000, now=NOW)
    assert a.summary == b.summary
    assert a.productivity == b.productivity
    assert a.project_health == b.project_health


def test_running_stats_exact_and_reservoir():
    s = RunningStats(reservoir_size=1000)
    for x in range(1, 101):
        s.add(float(x))
    assert s.summary()["median"] == 50.5
    assert s.summary()["min"] == 1 and s.summary()["max"] == 100
    assert s.exact_percentiles
    big = RunningStats(reservoir_size=500)
    for x in range(100_000):
        big.add(float(x))
    assert not big.exact_percentiles
    assert abs(big.mean - 49_999.5) < 1e-6  # mean stays exact
    assert 40_000 < big.percentile(0.5) < 60_000  # estimate


def _rec(**kw):
    base = {"task_id": "t", "project_id": "p", "project_name": "P", "status": "TODO", "created_at": "2026-11-01T00:00:00Z"}
    base.update(kw)
    return parse_row(base)


def test_health_classification_and_workload_overload():
    now = datetime(2026, 12, 1, tzinfo=UTC)
    acc = MetricsAccumulator(now=now)
    # Healthy project: everything done on time
    for i in range(5):
        acc.add(_rec(task_id=f"h{i}", project_id="good", status="DONE", completed_at="2026-11-10T00:00:00Z", due_date="2026-11-20"))
    # Unhealthy: all open & overdue, blocked
    for i in range(5):
        acc.add(_rec(task_id=f"b{i}", project_id="bad", status="BLOCKED", due_date="2026-11-15", assignee_id="busy", assignee_name="Busy"))
    for i in range(3):
        acc.add(_rec(task_id=f"x{i}", project_id="bad", status="TODO", assignee_id="busy", assignee_name="Busy"))
    acc.add(_rec(task_id="y", project_id="good", status="TODO", assignee_id="calm", assignee_name="Calm"))
    acc.add(_rec(task_id="z", project_id="good", status="TODO", assignee_id="calm2", assignee_name="Calm2"))
    health = {p["project_id"]: p for p in acc.project_health()}
    assert health["good"]["health"] == "on_track"
    assert health["bad"]["health"] == "off_track"
    assert health["bad"]["overdue"] == 5
    wl = {m["assignee_id"]: m for m in acc.team_workload()["members"]}
    assert wl["busy"]["overloaded"] is True
    assert wl["calm"]["overloaded"] is False


def test_on_time_delivery_and_weekly_throughput():
    now = datetime(2026, 12, 1, tzinfo=UTC)
    acc = MetricsAccumulator(now=now, window_days=28)
    acc.add(_rec(task_id="a", status="DONE", completed_at="2026-11-20T18:00:00Z", due_date="2026-11-20"))  # same day → on time
    acc.add(_rec(task_id="b", status="DONE", completed_at="2026-11-25T00:00:00Z", due_date="2026-11-20"))  # late
    acc.add(_rec(task_id="c", status="DONE", created_at="2026-08-01T00:00:00Z", completed_at="2026-09-01T00:00:00Z"))  # outside window
    p = acc.productivity()
    assert p["delivery"] == {"on_time": 1, "late": 1, "on_time_rate": 50.0}
    assert p["completed_in_window"] == 2
    assert sum(w["completed"] for w in p["weekly"]) == 2
    assert acc.summary()["completion_rate"] == 100.0


def test_cli_returns_error_code_for_bad_input(tmp_path, capsys):
    from worksphere_analytics.cli import main
    bad = tmp_path / "bad.csv"
    bad.write_text("a,b\n1,2\n")
    assert main([str(bad), "--out", str(tmp_path / "o")]) == 2
    assert "missing required column" in capsys.readouterr().err
    assert main([str(tmp_path / "missing.csv")]) == 2


def test_is_overdue_respects_done():
    now = datetime(2026, 12, 1, tzinfo=UTC)
    assert _rec(due_date=(now - timedelta(days=1)).isoformat()).is_overdue(now)
    assert not _rec(status="DONE", completed_at="2026-11-30T00:00:00Z", due_date="2026-11-01").is_overdue(now)
