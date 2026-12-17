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
        hb = json.loads(path.read_text())
        at = datetime.fromisoformat(hb["at"])
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"no usable heartbeat at {path}: {e}", file=sys.stderr)
        return 1
    age = (datetime.now(timezone.utc) - at).total_seconds()
    if age > MAX_AGE_S:
        print(f"heartbeat is {age:.0f} s old", file=sys.stderr)
        return 1
    loop_age, loop_max = hb.get("loopAgeS"), hb.get("maxLoopAgeS")
    if isinstance(loop_age, (int, float)) and isinstance(loop_max, (int, float)) and loop_age > loop_max:
        print(f"worker main loop silent for {loop_age:.0f}s (limit {loop_max:.0f}s)", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
