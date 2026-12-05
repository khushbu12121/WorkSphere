from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    service_shared_secret: str
    allowed_clients: tuple[str, ...]
    max_clock_skew_seconds: int
    max_tasks_per_request: int
    max_upload_bytes: int


def get_settings() -> Settings:
    return Settings(
        service_shared_secret=os.getenv("SERVICE_SHARED_SECRET", "dev-service-secret-change-me"),
        allowed_clients=tuple(c.strip() for c in os.getenv("ALLOWED_CLIENTS", "worksphere-api").split(",") if c.strip()),
        max_clock_skew_seconds=int(os.getenv("MAX_CLOCK_SKEW_SECONDS", "300")),
        max_tasks_per_request=int(os.getenv("MAX_TASKS_PER_REQUEST", "50000")),
        max_upload_bytes=int(os.getenv("MAX_UPLOAD_BYTES", str(50 * 1024 * 1024))),
    )
