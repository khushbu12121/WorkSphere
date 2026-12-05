"""Correctness + performance benchmark for the streaming processor.

    python -m benchmarks.benchmark --rows 200000

1. Correctness: on a 5k-row file the streaming result must equal a naive in-memory computation.
2. Performance: rows/second and peak traced memory for a large file at several chunk sizes —
   peak memory must stay roughly flat as the file grows (constant-memory claim).
"""

from __future__ import annotations

import argparse
import csv
import statistics
import tempfile
import time
import tracemalloc
from datetime import datetime
from pathlib import Path

from benchmarks.generate import NOW, generate
from worksphere_analytics.processing import process_export


def naive(path: Path) -> dict:
    rows = list(csv.DictReader(open(path, encoding="utf-8")))
    done = [r for r in rows if r["status"] == "DONE"]
    cycle = []
    for r in done:
        s = datetime.fromisoformat(r["started_at"] or r["created_at"])
        c = datetime.fromisoformat(r["completed_at"])
        cycle.append(max(0.0, (c - s).total_seconds() / 3600))
    overdue = sum(1 for r in rows if r["status"] != "DONE" and datetime.fromisoformat(r["due_date"]).replace(tzinfo=NOW.tzinfo) < NOW)
    return {"total": len(rows), "done": len(done), "overdue": overdue, "median_cycle": round(statistics.median(cycle), 2), "mean_cycle": round(statistics.mean(cycle), 2)}


def check_correctness(tmp: Path) -> None:
    f = tmp / "small.csv"
    generate(f, 5000, seed=3)
    rep = process_export(f, now=NOW)
    exp = naive(f)
    got = {"total": rep.summary["total_tasks"], "done": rep.summary["status_counts"]["DONE"], "overdue": rep.overdue_count,
           "median_cycle": rep.productivity["cycle_time_hours"]["median"], "mean_cycle": rep.productivity["cycle_time_hours"]["mean"]}
    assert got == exp, f"mismatch: {got} != {exp}"
    print(f"✔ correctness: streaming == in-memory on 5,000 rows {got}")


def bench(tmp: Path, rows: int) -> None:
    f = tmp / "big.csv"
    t = time.perf_counter()
    generate(f, rows, seed=9, malformed_every=997)
    print(f"generated {rows:,} rows ({f.stat().st_size / 1e6:.1f} MB) in {time.perf_counter() - t:.1f}s")
    print("(timings measured under tracemalloc, which slows Python ~2-3x)")
    print(f"{'chunk':>8} {'dedupe':>7} {'rows/s':>12} {'seconds':>9} {'peak MB':>9} {'invalid':>8}")
    for chunk, dedupe in ((1000, True), (5000, True), (20000, True), (5000, False)):
        tracemalloc.start()
        rep = process_export(f, out_dir=tmp / f"out{chunk}", chunk_size=chunk, now=NOW, dedupe=dedupe)
        _, peak = tracemalloc.get_traced_memory()
        tracemalloc.stop()
        print(f"{chunk:>8} {dedupe!s:>7} {rep.rows_read / rep.seconds:>12,.0f} {rep.seconds:>9.2f} {peak / 1e6:>9.1f} {rep.rows_invalid:>8}")
    t = time.perf_counter()
    rep = process_export(f, chunk_size=5000, now=NOW, dedupe=False)
    print(f"without tracemalloc: {rows / (time.perf_counter() - t):,.0f} rows/s")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--rows", type=int, default=200_000)
    a = ap.parse_args()
    with tempfile.TemporaryDirectory() as d:
        check_correctness(Path(d))
        bench(Path(d), a.rows)
