"""Streaming aggregators. Memory is O(#projects + #assignees + reservoir), not O(#rows)."""

from __future__ import annotations

import math
import random
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from .records import TaskRecord


class RunningStats:
    """Exact count/mean/min/max (Welford) + reservoir sample for percentiles.

    Percentiles are exact while ``count <= reservoir_size`` and a uniform-sample estimate beyond that.
    """

    __slots__ = ("_k", "_m2", "_rng", "_sample", "count", "max", "mean", "min")

    def __init__(self, reservoir_size: int = 10_000, seed: int = 7) -> None:
        self.count = 0
        self.mean = 0.0
        self._m2 = 0.0
        self.min = math.inf
        self.max = -math.inf
        self._sample: list[float] = []
        self._k = reservoir_size
        self._rng = random.Random(seed)

    def add(self, x: float) -> None:
        self.count += 1
        d = x - self.mean
        self.mean += d / self.count
        self._m2 += d * (x - self.mean)
        self.min = min(self.min, x)
        self.max = max(self.max, x)
        if len(self._sample) < self._k:
            self._sample.append(x)
        else:
            j = self._rng.randrange(self.count)
            if j < self._k:
                self._sample[j] = x

    @property
    def exact_percentiles(self) -> bool:
        return self.count <= self._k

    def percentile(self, p: float) -> float | None:
        if not self._sample:
            return None
        s = sorted(self._sample)
        idx = (len(s) - 1) * p
        lo, hi = math.floor(idx), math.ceil(idx)
        return s[lo] + (s[hi] - s[lo]) * (idx - lo)

    def summary(self) -> dict[str, float | None]:
        if self.count == 0:
            return {"count": 0, "mean": None, "median": None, "p90": None, "min": None, "max": None}

        def r(v: float | None) -> float | None:
            return None if v is None else round(v, 2)

        return {"count": self.count, "mean": r(self.mean), "median": r(self.percentile(0.5)), "p90": r(self.percentile(0.9)),
                "min": r(self.min), "max": r(self.max)}


@dataclass
class GroupStats:
    name: str = ""
    total: int = 0
    done: int = 0
    open: int = 0
    in_progress: int = 0
    blocked: int = 0
    overdue: int = 0
    urgent_open: int = 0
    completed_in_window: int = 0
    on_time: int = 0
    late: int = 0
    due_date: datetime | None = None
    cycle: RunningStats = field(default_factory=lambda: RunningStats(2000))


def iso_week(dt: datetime) -> str:
    monday = (dt - timedelta(days=dt.weekday())).date()
    return monday.isoformat()


class MetricsAccumulator:
    """Feed TaskRecords one at a time; ask for a result at the end."""

    def __init__(self, now: datetime | None = None, window_days: int = 56) -> None:
        self.now = now or datetime.now(UTC)
        self.window_start = self.now - timedelta(days=window_days)
        self.window_days = window_days
        self.total = 0
        self.status_counts: dict[str, int] = defaultdict(int)
        self.cycle = RunningStats()
        self.lead = RunningStats()
        self.on_time = 0
        self.late = 0
        self.projects: dict[str, GroupStats] = {}
        self.assignees: dict[str, GroupStats] = {}
        self.weekly_completed: dict[str, int] = defaultdict(int)
        self.weekly_created: dict[str, int] = defaultdict(int)

    def _group(self, table: dict[str, GroupStats], key: str, name: str) -> GroupStats:
        g = table.get(key)
        if g is None:
            g = table[key] = GroupStats(name=name or key)
        return g

    def add(self, r: TaskRecord) -> bool:
        """Adds a record. Returns True if the task is overdue (handy for streaming overdue exports)."""
        self.total += 1
        self.status_counts[r.status] += 1
        overdue = r.is_overdue(self.now)
        groups = [self._group(self.projects, r.project_id, r.project_name)]
        if r.project_due_date:
            groups[0].due_date = r.project_due_date
        if r.assignee_id:
            groups.append(self._group(self.assignees, r.assignee_id, r.assignee_name))
        ct = r.cycle_time_hours()
        ontime = r.delivered_on_time()
        in_window = r.completed_at is not None and r.completed_at >= self.window_start
        for g in groups:
            g.total += 1
            if r.is_done:
                g.done += 1
            else:
                g.open += 1
                g.in_progress += r.status in ("IN_PROGRESS", "IN_REVIEW")
                g.blocked += r.status == "BLOCKED"
                g.urgent_open += r.priority == "URGENT"
            g.overdue += overdue
            if in_window:
                g.completed_in_window += 1
            if ontime is not None:
                g.on_time += ontime
                g.late += not ontime
            if ct is not None:
                g.cycle.add(ct)
        if ct is not None:
            self.cycle.add(ct)
        lt = r.lead_time_hours()
        if lt is not None:
            self.lead.add(lt)
        if ontime is not None:
            self.on_time += ontime
            self.late += not ontime
        if in_window and r.completed_at:
            self.weekly_completed[iso_week(r.completed_at)] += 1
        if r.created_at >= self.window_start:
            self.weekly_created[iso_week(r.created_at)] += 1
        return overdue

    # ── Results ─────────────────────────────────────────────
    @staticmethod
    def _rate(a: int, b: int) -> float | None:
        return round(100 * a / b, 1) if b else None

    def health(self, g: GroupStats) -> dict[str, object]:
        """Health score 0–100: completion, overdue load, blocked work and schedule pressure."""
        completion = g.done / g.total if g.total else 0.0
        overdue_ratio = g.overdue / g.open if g.open else 0.0
        blocked_ratio = g.blocked / g.open if g.open else 0.0
        schedule_penalty = 0.0
        if g.due_date is not None and g.open:
            days_left = (g.due_date - self.now).total_seconds() / 86400
            if days_left < 0:
                schedule_penalty = 1.0
            elif days_left < 14:
                schedule_penalty = max(0.0, (1 - completion) - days_left / 14)
        score = 100 - 45 * overdue_ratio - 20 * blocked_ratio - 25 * schedule_penalty - 10 * (1 - completion)
        score = max(0, min(100, round(score)))
        status = "on_track" if score >= 75 else "at_risk" if score >= 50 else "off_track"
        return {"health_score": score, "health": status}

    def project_health(self) -> list[dict[str, object]]:
        out = []
        for pid, g in self.projects.items():
            out.append({
                "project_id": pid, "project_name": g.name, "total_tasks": g.total, "completed": g.done, "open": g.open,
                "blocked": g.blocked, "overdue": g.overdue, "completion_rate": self._rate(g.done, g.total),
                "on_time_rate": self._rate(g.on_time, g.on_time + g.late),
                "cycle_time_hours": g.cycle.summary(), **self.health(g),
            })
        return sorted(out, key=lambda p: (p["health_score"], p["project_name"]))  # type: ignore[arg-type,return-value]

    def team_workload(self) -> dict[str, object]:
        rows = []
        opens = [g.open for g in self.assignees.values()]
        avg_open = sum(opens) / len(opens) if opens else 0.0
        for uid, g in self.assignees.items():
            load = g.open + g.overdue * 0.5 + g.urgent_open * 0.5
            rows.append({
                "assignee_id": uid, "assignee_name": g.name, "open": g.open, "in_progress": g.in_progress, "blocked": g.blocked,
                "overdue": g.overdue, "urgent_open": g.urgent_open, "completed_in_window": g.completed_in_window,
                "load_score": round(load, 1), "overloaded": avg_open > 0 and g.open > 1.5 * avg_open and g.open >= 4,
            })
        rows.sort(key=lambda r: -r["load_score"])  # type: ignore[operator]
        return {"average_open_per_person": round(avg_open, 2), "members": rows}

    def productivity(self) -> dict[str, object]:
        weeks = []
        start = self.window_start - timedelta(days=self.window_start.weekday())
        cur = datetime(start.year, start.month, start.day, tzinfo=UTC)
        while cur <= self.now:
            w = cur.date().isoformat()
            weeks.append({"week": w, "completed": self.weekly_completed.get(w, 0), "created": self.weekly_created.get(w, 0)})
            cur += timedelta(days=7)
        completed_window = sum(self.weekly_completed.values())
        return {
            "window_days": self.window_days,
            "completed_in_window": completed_window,
            "throughput_per_week": round(completed_window / max(1, self.window_days / 7), 2),
            "weekly": weeks,
            "cycle_time_hours": self.cycle.summary(),
            "lead_time_hours": self.lead.summary(),
            "percentiles_exact": self.cycle.exact_percentiles,
            "delivery": {"on_time": self.on_time, "late": self.late, "on_time_rate": self._rate(self.on_time, self.on_time + self.late)},
            "completion_rate": self._rate(self.status_counts.get("DONE", 0), self.total),
            "by_assignee": sorted(
                [{"assignee_id": k, "assignee_name": g.name, "completed_in_window": g.completed_in_window, "median_cycle_time_hours": g.cycle.summary()["median"]}
                 for k, g in self.assignees.items()], key=lambda r: -r["completed_in_window"]),  # type: ignore[operator]
        }

    def summary(self) -> dict[str, object]:
        return {
            "total_tasks": self.total,
            "status_counts": dict(self.status_counts),
            "overdue": sum(g.overdue for g in self.projects.values()),
            "completion_rate": self._rate(self.status_counts.get("DONE", 0), self.total),
            "generated_at": self.now.isoformat(),
        }
