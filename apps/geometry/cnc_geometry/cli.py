"""python -m cnc_geometry.cli part.step --out dir/ -> report.json, iso.png, top.png"""
from __future__ import annotations

import argparse
import base64
import sys
from pathlib import Path

from .analyze import analyze_file


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="cnc_geometry.cli")
    ap.add_argument("step", type=Path)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--no-render", action="store_true")
    args = ap.parse_args(argv)
    args.out.mkdir(parents=True, exist_ok=True)
    out = analyze_file(args.step, args.step.name, render=not args.no_render)
    resp = out.response
    (args.out / "report.json").write_text(resp.report.model_dump_json(indent=1))
    for name in ("iso", "top"):
        data = getattr(resp.renders, name)
        if data:
            (args.out / f"{name}.png").write_bytes(base64.b64decode(data))
    if out.plate is not None:  # debug aid for the independent proof checks: plate frame -> STEP mm
        import json

        x, y, z, o = out.plate.frame
        (args.out / "frame.json").write_text(json.dumps({"x": x.tolist(), "y": y.tolist(), "z": z.tolist(), "origin": o.tolist()}))
    r = resp.report
    print(f"{args.step.name}: status={r.status} kind={r.kind} blockers={[b.code for b in r.blockers]} elapsed={r.elapsed}s", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
