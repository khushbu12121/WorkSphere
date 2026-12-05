"""Deterministic synthetic export generator (used by the sample, tests and benchmark)."""

from __future__ import annotations

import csv
import random
from datetime import UTC, datetime, timedelta
from pathlib import Path

HEADER = ["task_id", "project_id", "project_name", "project_due_date", "assignee_id", "assignee_name", "status", "priority",
          "created_at", "started_at", "completed_at", "due_date"]
NOW = datetime(2026, 12, 1, 12, 0, tzinfo=UTC)


def generate(path: Path, rows: int, seed: int = 1, malformed_every: int = 0) -> None:
    rng = random.Random(seed)
    projects = [(f"p{i}", f"Project {i}", NOW + timedelta(days=rng.randint(-10, 90))) for i in range(1, 21)]
    people = [(f"u{i}", f"User {i}") for i in range(1, 41)]
    with open(path, "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(HEADER)
        for i in range(rows):
            if malformed_every and i and i % malformed_every == 0:
                w.writerow([f"bad{i}", "", "x", "", "", "", "WHATEVER", "LOW", "not-a-date", "", "", ""])
                continue
            pid, pname, pdue = rng.choice(projects)
            uid, uname = rng.choice(people) if rng.random() < 0.9 else ("", "")
            created = NOW - timedelta(days=rng.uniform(0, 120))
            status = rng.choices(["DONE", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "TODO"], [45, 20, 10, 5, 20])[0]
            started = created + timedelta(hours=rng.uniform(1, 72)) if status != "TODO" else None
            completed = (started or created) + timedelta(hours=rng.uniform(2, 300)) if status == "DONE" else None
            if completed and completed > NOW:
                completed = NOW
            due = created + timedelta(days=rng.uniform(2, 40))
            w.writerow([f"t{i}", pid, pname, pdue.isoformat(), uid, uname, status, rng.choice(["LOW", "MEDIUM", "HIGH", "URGENT"]),
                        created.isoformat(), started.isoformat() if started else "", completed.isoformat() if completed else "", due.date().isoformat()])


if __name__ == "__main__":
    import sys
    generate(Path(sys.argv[1]), int(sys.argv[2]) if len(sys.argv) > 2 else 1000, malformed_every=int(sys.argv[3]) if len(sys.argv) > 3 else 0)
