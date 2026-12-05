from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Status = Literal["TODO", "IN_PROGRESS", "IN_REVIEW", "BLOCKED", "DONE"]
Priority = Literal["LOW", "MEDIUM", "HIGH", "URGENT"]


class TaskIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(min_length=1, max_length=64)
    project_id: str = Field(min_length=1, max_length=64)
    project_name: str = ""
    project_due_date: datetime | None = None
    assignee_id: str | None = None
    assignee_name: str | None = None
    status: Status
    priority: Priority = "MEDIUM"
    created_at: datetime
    started_at: datetime | None = None
    completed_at: datetime | None = None
    due_date: datetime | None = None

    @model_validator(mode="after")
    def _consistency(self) -> TaskIn:
        if self.completed_at and self.completed_at < self.created_at:
            raise ValueError("completed_at cannot be before created_at")
        return self


class AnalyticsRequest(BaseModel):
    org_id: str = Field(min_length=1, max_length=64)
    window_days: int = Field(default=56, ge=7, le=365)
    tasks: list[TaskIn] = Field(default_factory=list)
