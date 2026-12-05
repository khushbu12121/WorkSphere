"""Chunked CSV reader — constant memory regardless of file size."""

from __future__ import annotations

import csv
import io
from collections.abc import Iterator
from pathlib import Path
from typing import IO, Union

from .records import REQUIRED_COLUMNS

csv.field_size_limit(1_000_000)


class InputFormatError(ValueError):
    """The file as a whole is unusable (e.g. missing required columns)."""


Source = Union[str, Path, IO[str]]


def _open(src: Source) -> IO[str]:
    if isinstance(src, (str, Path)):
        # errors="replace": a stray invalid byte becomes U+FFFD instead of aborting the whole run
        return open(src, "r", encoding="utf-8-sig", errors="replace", newline="")
    return src


def read_chunks(src: Source, chunk_size: int = 5000) -> Iterator[list[dict[str, str]]]:
    """Yield lists of at most ``chunk_size`` raw row dicts. Never holds more than one chunk."""
    if chunk_size < 1:
        raise ValueError("chunk_size must be >= 1")
    fh = _open(src)
    close = isinstance(src, (str, Path))
    try:
        reader = csv.DictReader(fh)
        header = [h.strip().lower() for h in (reader.fieldnames or [])]
        if not header:
            raise InputFormatError("input is empty or has no header row")
        missing = [c for c in REQUIRED_COLUMNS if c not in header and not (c == "task_id" and "id" in header)]
        if missing:
            raise InputFormatError(f"missing required column(s): {', '.join(missing)}")
        reader.fieldnames = header
        chunk: list[dict[str, str]] = []
        for row in reader:
            chunk.append(row)
            if len(chunk) >= chunk_size:
                yield chunk
                chunk = []
        if chunk:
            yield chunk
    finally:
        if close:
            fh.close()


def text_source(text: str) -> io.StringIO:
    return io.StringIO(text)
