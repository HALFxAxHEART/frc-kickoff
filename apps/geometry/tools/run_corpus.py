"""Run every .step in one or more corpus dirs through the analyzer. Writes <out>/<name>/{report.json,iso.png,top.png}
and <out>/reports/<name>.json (the flat folder the Zod validator reads).
Usage: python tools/run_corpus.py OUT DIR [DIR ...]"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from cnc_geometry.cli import main as cli_main  # noqa: E402


def main() -> int:
    out = Path(sys.argv[1])
    (out / "reports").mkdir(parents=True, exist_ok=True)
    for d in sys.argv[2:]:
        for p in sorted(Path(d).glob("*.step")):
            sub = out / p.stem
            cli_main([str(p), "--out", str(sub)])
            (out / "reports" / f"{p.stem}.json").write_text((sub / "report.json").read_text())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
