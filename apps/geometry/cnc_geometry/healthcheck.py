"""Container health: the worker's heartbeat file must be less than 30 s old. Exit 0 = healthy."""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

MAX_AGE_S = 30.0


def main() -> int:
    path = Path(os.environ.get("GEOMETRY_QUEUE_DIR", "/data/cnc/queue")) / ".heartbeat.json"
    try:
        at = datetime.fromisoformat(json.loads(path.read_text())["at"])
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"no usable heartbeat at {path}: {e}", file=sys.stderr)
        return 1
    age = (datetime.now(timezone.utc) - at).total_seconds()
    if age > MAX_AGE_S:
        print(f"heartbeat is {age:.0f} s old", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
