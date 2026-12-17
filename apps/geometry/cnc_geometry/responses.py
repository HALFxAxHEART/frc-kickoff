"""Light-weight response helpers (no OCC imports) so the queue worker can answer without loading the CAD kernel."""
from __future__ import annotations

import hashlib
import time
from pathlib import Path

from . import analyzer_version
from .report import AnalyzeResponse, Renders, Report, Source

ZERO_SIZE = (0.0, 0.0, 0.0)


def source_info(path: Path, filename: str, solids: int) -> Source:
    h = hashlib.sha256()
    n = 0
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
            n += len(chunk)
    return Source(filename=filename, sha256=h.hexdigest(), bytes=n, solids=solids)


def unreadable(path: Path | None, filename: str, message: str, started: float, version: str | None = None) -> AnalyzeResponse:
    if path is not None and path.is_file():
        src = source_info(path, filename, 0)
    else:
        src = Source(filename=filename, sha256="0" * 64, bytes=0, solids=0)
    report = Report(
        schemaVersion=1,
        status="unreadable",
        error=message,
        source=src,
        kind="unknown",
        size=ZERO_SIZE,
        volume=0.0,
        blockers=[],
        plate=None,
        tube=None,
        elapsed=round(time.monotonic() - started, 3),
        analyzerVersion=version or analyzer_version(),
    )
    return AnalyzeResponse(report=report, renders=Renders(iso=None, top=None))
