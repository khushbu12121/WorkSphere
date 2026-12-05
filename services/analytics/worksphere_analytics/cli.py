"""Command line: python -m worksphere_analytics.cli samples/sample_activity.csv --out samples/output"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime

from .processing import InputFormatError, process_export


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description="Process a WorkSphere task-activity CSV export into CSV/JSON reports.")
    p.add_argument("input", help="CSV file path")
    p.add_argument("--out", default="reports", help="output directory")
    p.add_argument("--chunk-size", type=int, default=5000)
    p.add_argument("--window-days", type=int, default=56)
    p.add_argument("--no-dedupe", action="store_true", help="skip duplicate task_id detection (flat memory)")
    p.add_argument("--now", help="ISO timestamp to use as 'now' (reproducible reports)")
    a = p.parse_args(argv)
    try:
        now = datetime.fromisoformat(a.now.replace("Z", "+00:00")) if a.now else None
        rep = process_export(a.input, out_dir=a.out, chunk_size=a.chunk_size, now=now, window_days=a.window_days, dedupe=not a.no_dedupe)
    except (InputFormatError, FileNotFoundError) as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    print(json.dumps({k: rep.to_dict()[k] for k in ("rows_read", "rows_valid", "rows_invalid", "duplicates_skipped", "overdue_count", "seconds", "outputs")}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
