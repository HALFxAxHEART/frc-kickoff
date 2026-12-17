"""Proof run for the build op: build + analyse real/made parts through the real Worker, save renders and a timing table.
Usage: python tools/make_build_proof.py <out_dir>   (needs tests/ on the path and the private corpus for the real plates)"""
from __future__ import annotations

import base64
import json
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / "tests"), str(ROOT / "tools")]
import make_lighten_fixtures as F  # noqa: E402
import test_build_plate as TP  # noqa: E402
import test_build_tube as TT  # noqa: E402
from cnc_geometry import worker as W  # noqa: E402
from cnc_geometry.report import AnalyzeResponse, Report  # noqa: E402


def run(q: Path, name: str, build: dict, step: Path | None, out: Path, rows: list[dict]) -> None:
    rid = str(uuid.uuid4())
    d = q / rid
    d.mkdir()
    if step:
        (d / "input.step").write_bytes(step.read_bytes())
    (d / "build.json").write_text(json.dumps(build))
    (d / "request.json").write_text(json.dumps({"requestId": rid, "filename": f"{name}-lightened.step", "createdAt": datetime.now(timezone.utc).isoformat(), "op": "build"}))
    t = time.monotonic()
    W.Worker(q, timeout_s=150).process_one()
    secs = time.monotonic() - t
    r = AnalyzeResponse.model_validate_json((d / "response.json").read_text())
    for k in ("iso", "top"):
        b64 = getattr(r.renders, k)
        if b64:
            (out / f"{name}-{k}.png").write_bytes(base64.b64decode(b64.split(",")[-1]))
    for n in ("output.step", "output.dxf"):
        if (d / n).exists():
            (out / f"{name}.{n.split('.')[1]}").write_bytes((d / n).read_bytes())
    rows.append({"part": name, "kind": r.report.kind, "status": r.report.status, "cuts": len(build.get("cuts", [])) or sum(len(f["holes"]) + len(f["loops"]) for f in build.get("faces", [])), "seconds": round(secs, 2), "volume": r.report.volume, "error": r.report.error})
    print(rows[-1], flush=True)


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    q = out / "queue"
    q.mkdir(exist_ok=True)
    rows: list[dict] = []
    for name in TP.REAL_PLATES:
        src = TP.REAL / f"{name}.step"
        if not src.exists():
            continue
        rj = TP.REAL_OUT / name / "report.json"
        orig = Report.model_validate_json(rj.read_text())
        cuts = TP.real_cuts(orig)
        run(q, name, {"version": 1, "kind": "plate_cut", "cuts": cuts}, src, out, rows)
    for w, h, tag in ((2.0, 1.0, "tube-2x1"), (1.0, 1.0, "tube-1x1")):
        faces = TT.faces_for(w, h, ("top", "bottom", "front", "back"), True)
        run(q, tag, {"version": 1, "kind": "tube", "width": w, "height": h, "wall": 0.0625, "length": 12.0, "outerRadius": 0.125, "faces": faces}, None, out, rows)
    lines = ["| part | kind | status | features | build+analyse s | volume in3 |", "|---|---|---|---|---|---|"]
    lines += [f"| {r['part']} | {r['kind']} | {r['status']} | {r['cuts']} | {r['seconds']} | {r['volume']} |" for r in rows]
    (out / "speed.md").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
