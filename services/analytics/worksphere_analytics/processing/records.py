"""Typed, validated task record parsed from one CSV row (or one JSON object)."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime

STATUSES = frozenset({"TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE"})
PRIORITIES = frozenset({"LOW", "MEDIUM", "HIGH", "URGENT"})
REQUIRED_COLUMNS = ("task_id", "project_id", "status", "created_at")
OPTIONAL_COLUMNS = ("project_name", "project_due_date", "assignee_id", "assignee_name", "priority", "started_at", "completed_at", "due_date")


class RecordError(ValueError):
    """Raised when a single row is invalid. Carries a short, user-safe reason."""


@dataclass(frozen=True, slots=True)
class TaskRecord:
    task_id: str
    project_id: str
    status: str
    created_at: datetime
    project_name: str = ""
    project_due_date: datetime | None = None
    assignee_id: str | None = None
    assignee_name: str = ""
    priority: str = "MEDIUM"
    started_at: datetime | None = None
    completed_at: datetime | None = None
    due_date: datetime | None = None

    @property
    def is_done(self) -> bool:
        return self.status == "DONE"

    def is_overdue(self, now: datetime) -> bool:
        return not self.is_done and self.due_date is not None and self.due_date < now

    def cycle_time_hours(self) -> float | None:
        """Started → completed (falls back to created → completed when never marked started)."""
        if self.completed_at is None:
            return None
        start = self.started_at or self.created_at
        return max(0.0, (self.completed_at - start).total_seconds() / 3600)

    def lead_time_hours(self) -> float | None:
        if self.completed_at is None:
            return None
        return max(0.0, (self.completed_at - self.created_at).total_seconds() / 3600)

    def delivered_on_time(self) -> bool | None:
        if self.completed_at is None or self.due_date is None:
            return None
        # A task due on a date is on time if completed by the end of that (UTC) day.
        end_of_due_day = self.due_date.replace(hour=23, minute=59, second=59)
        return self.completed_at <= end_of_due_day


def parse_dt(value: object, field: str, required: bool = False) -> datetime | None:
    if value is None or (isinstance(value, str) and value.strip() == ""):
        if required:
            raise RecordError(f"{field} is required")
        return None
    if isinstance(value, datetime):
        dt = value
    else:
        s = str(value).strip().replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(s)
        except ValueError as exc:
            raise RecordError(f"{field} is not an ISO-8601 date") from exc
    return dt if dt.tzinfo else dt.replace(tzinfo=UTC)


def _s(row: Mapping[str, object], k: str) -> str:
    v = row.get(k)
    return "" if v is None else str(v).strip()


def parse_row(row: Mapping[str, object]) -> TaskRecord:
    """Validate and convert a raw mapping into a TaskRecord. Raises RecordError."""
    task_id = _s(row, "task_id") or _s(row, "id")
    if not task_id:
        raise RecordError("task_id is required")
    project_id = _s(row, "project_id")
    if not project_id:
        raise RecordError("project_id is required")
    status = _s(row, "status").upper()
    if status not in STATUSES:
        raise RecordError(f"invalid status '{status[:20]}'")
    priority = (_s(row, "priority") or "MEDIUM").upper()
    if priority not in PRIORITIES:
        raise RecordError(f"invalid priority '{priority[:20]}'")
    created = parse_dt(row.get("created_at"), "created_at", required=True)
    started = parse_dt(row.get("started_at"), "started_at")
    completed = parse_dt(row.get("completed_at"), "completed_at")
    assert created is not None
    if completed and completed < created:
        raise RecordError("completed_at is before created_at")
    if status == "DONE" and completed is None:
        raise RecordError("DONE task without completed_at")
    return TaskRecord(
        task_id=task_id, project_id=project_id, status=status, created_at=created,
        project_name=_s(row, "project_name"), project_due_date=parse_dt(row.get("project_due_date"), "project_due_date"),
        assignee_id=_s(row, "assignee_id") or None, assignee_name=_s(row, "assignee_name"), priority=priority,
        started_at=started, completed_at=completed, due_date=parse_dt(row.get("due_date"), "due_date"),
    )
