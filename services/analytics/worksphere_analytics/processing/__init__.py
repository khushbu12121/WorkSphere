"""Streaming processing of large task-activity exports.

Public API::

    from worksphere_analytics.processing import process_export
    report = process_export("activity.csv", out_dir="reports/", chunk_size=5000)
"""

from .metrics import MetricsAccumulator
from .pipeline import ProcessingReport, process_export
from .reader import InputFormatError, read_chunks
from .records import REQUIRED_COLUMNS, RecordError, TaskRecord, parse_row

__all__ = [
    "REQUIRED_COLUMNS",
    "InputFormatError",
    "MetricsAccumulator",
    "ProcessingReport",
    "RecordError",
    "TaskRecord",
    "parse_row",
    "process_export",
    "read_chunks",
]
