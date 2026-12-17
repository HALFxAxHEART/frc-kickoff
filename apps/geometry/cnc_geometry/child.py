"""One analysis in its own process: python -m cnc_geometry.child <input.step> <filename> <out.json>
The parent (worker) sets the time and memory limits and reads out.json."""
from __future__ import annotations

import sys
from pathlib import Path


def main(argv: list[str]) -> int:
    from .analyze import analyze_file

    src, filename, out = Path(argv[1]), argv[2], Path(argv[3])
    result = analyze_file(src, filename)
    out.write_text(result.response.model_dump_json())
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
