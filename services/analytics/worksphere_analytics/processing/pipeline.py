"""End-to-end export processing: chunked read → validate → aggregate → CSV/JSON reports."""

from __future__ import annotations

import csv
import json
import logging
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path

from .metrics import MetricsAccumulator
from .reader import Source, read_chunks
from .records import RecordError, parse_row

log = logging.getLogger("worksphere.processing")
MAX_ERRORS_KEPT = 100
OVERDUE_FIELDS = ["task_id", "project_id", "project_name", "assignee_id", "assignee_name", "priority", "status", "due_date", "days_overdue"]


@dataclass
class ProcessingReport:
    rows_read: int = 0
    rows_valid: int = 0
    rows_invalid: int = 0
    duplicates_skipped: int = 0
    chunks: int = 0
    seconds: float = 0.0
    errors: list[dict[str, object]] = field(default_factory=list)
    summary: dict[str, object] = field(default_factory=dict)
    productivity: dict[str, object] = field(default_factory=dict)
    project_health: list[dict[str, object]] = field(default_factory=list)
    team_workload: dict[str, object] = field(default_factory=dict)
    overdue_count: int = 0
    outputs: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, object]:
        return {k: getattr(self, k) for k in self.__dataclass_fields__}


def process_export(
    src: Source,
    out_dir: str | Path | None = None,
    chunk_size: int = 5000,
    now: datetime | None = None,
    window_days: int = 56,
    dedupe: bool = True,
) -> ProcessingReport:
    """Process a task-activity export of any size.

    * Reads ``chunk_size`` rows at a time; invalid rows are counted and skipped (never abort the run).
    * Overdue tasks are streamed straight to ``overdue_tasks.csv`` (not kept in memory).
    * Writes ``summary.json``, ``projects.csv``, ``workload.csv``, ``overdue_tasks.csv`` when ``out_dir`` is given.
    * ``dedupe`` drops repeated task_ids (exports are often concatenated); uses a set of ids only.
    """
    t0 = time.perf_counter()
    acc = MetricsAccumulator(now=now, window_days=window_days)
    rep = ProcessingReport()
    seen: set[str] = set()
    out = Path(out_dir) if out_dir else None
    overdue_fh = overdue_writer = None
    if out:
        out.mkdir(parents=True, exist_ok=True)
        overdue_fh = open(out / "overdue_tasks.csv", "w", newline="", encoding="utf-8")
        overdue_writer = csv.DictWriter(overdue_fh, fieldnames=OVERDUE_FIELDS)
        overdue_writer.writeheader()
    try:
        line = 1  # header
        for chunk in read_chunks(src, chunk_size):
            rep.chunks += 1
            for raw in chunk:
                line += 1
                rep.rows_read += 1
                try:
                    rec = parse_row(raw)
                except RecordError as e:
                    rep.rows_invalid += 1
                    if len(rep.errors) < MAX_ERRORS_KEPT:
                        rep.errors.append({"line": line, "error": str(e)})
                    continue
                if dedupe:
                    if rec.task_id in seen:
                        rep.duplicates_skipped += 1
                        continue
                    seen.add(rec.task_id)
                rep.rows_valid += 1
                if acc.add(rec):
                    rep.overdue_count += 1
                    if overdue_writer and rec.due_date:
                        overdue_writer.writerow({
                            "task_id": rec.task_id, "project_id": rec.project_id, "project_name": rec.project_name,
                            "assignee_id": rec.assignee_id or "", "assignee_name": rec.assignee_name, "priority": rec.priority,
                            "status": rec.status, "due_date": rec.due_date.date().isoformat(),
                            "days_overdue": (acc.now - rec.due_date).days,
                        })
            log.debug("processed chunk %d (%d rows so far)", rep.chunks, rep.rows_read)
    finally:
        if overdue_fh:
            overdue_fh.close()

    rep.summary = acc.summary()
    rep.productivity = acc.productivity()
    rep.project_health = acc.project_health()
    rep.team_workload = acc.team_workload()
    rep.seconds = round(time.perf_counter() - t0, 4)

    if out:
        _write_csv(out / "projects.csv", rep.project_health, exclude=frozenset({"cycle_time_hours"}))
        _write_csv(out / "workload.csv", rep.team_workload.get("members", []))  # type: ignore[arg-type]
        rep.outputs = {k: str(out / f) for k, f in [("summary", "summary.json"), ("projects", "projects.csv"), ("workload", "workload.csv"), ("overdue", "overdue_tasks.csv")]}
        (out / "summary.json").write_text(json.dumps(rep.to_dict(), indent=2, default=str), encoding="utf-8")
    return rep


def _write_csv(path: Path, rows: list[dict[str, object]], exclude: frozenset[str] = frozenset()) -> None:
    with open(path, "w", newline="", encoding="utf-8") as fh:
        if not rows:
            fh.write("")
            return
        fields = [k for k in rows[0].keys() if k not in exclude]
        w = csv.DictWriter(fh, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
