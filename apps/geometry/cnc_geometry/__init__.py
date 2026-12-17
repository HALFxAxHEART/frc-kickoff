"""STEP geometry analyzer for the FRC Kickoff CNC part checker."""
from __future__ import annotations

import os
import subprocess
from pathlib import Path

ANALYZER_BASE_VERSION = "0.1.0"


def analyzer_version() -> str:
    """"0.1.0+<git short sha>"; the sha comes from env ANALYZER_BUILD (set at image build), else
    from git when run from a checkout, else 'dev'."""
    build = os.environ.get("ANALYZER_BUILD", "").strip()
    if not build:
        try:
            out = subprocess.run(
                ["git", "rev-parse", "--short", "HEAD"],
                cwd=Path(__file__).resolve().parent,
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
            )
            build = out.stdout.strip() if out.returncode == 0 else ""
        except (OSError, subprocess.SubprocessError):
            build = ""
    return f"{ANALYZER_BASE_VERSION}+{build or 'dev'}"
