"""One analysis in its own process: python -m cnc_geometry.child <input.step> <filename> <out.json>
The parent (worker) sets the time and memory limits and reads out.json. The report is written as soon as it
exists (renders null); if the renders then succeed, out.json is rewritten with them. So a render that runs out of
memory or time still leaves a valid answer behind."""
from __future__ import annotations

import os
import sys
from pathlib import Path

from .report import AnalyzeResponse


def write_atomic(path: Path, resp: AnalyzeResponse) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(resp.model_dump_json())
    os.replace(tmp, path)


def main(argv: list[str]) -> int:
    from .analyze import analyze_file

    src, filename, out = Path(argv[1]), argv[2], Path(argv[3])
    result = analyze_file(src, filename, on_report=lambda resp: write_atomic(out, resp))
    write_atomic(out, result.response)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
