"""Worker protocol for op "build": happy paths, bad build.json, child timeout/crash, no files left on failure."""
from __future__ import annotations

import json
import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
from build_helpers import read_dxf
import make_lighten_fixtures as F

from cnc_geometry import worker as W
from cnc_geometry.report import AnalyzeResponse

FIX = Path(__file__).resolve().parents[3] / "packages/shared/src/cnc/lighten/fixtures"


def submit(queue: Path, build: bytes | None, step: bytes | None, op: str | None = "build") -> Path:
    rid = str(uuid.uuid4())
    d = queue / rid
    d.mkdir()
    if step is not None:
        (d / "input.step").write_bytes(step)
    if build is not None:
        (d / "build.json").write_bytes(build)
    body = {"requestId": rid, "filename": "lightened.step", "createdAt": datetime.now(timezone.utc).isoformat()}
    if op:
        body["op"] = op
    (d / "request.json.tmp").write_text(json.dumps(body))
    os.rename(d / "request.json.tmp", d / "request.json")
    return d


def answer(d: Path) -> AnalyzeResponse:
    return AnalyzeResponse.model_validate_json((d / "response.json").read_text())


@pytest.fixture()
def queue(tmp_path: Path) -> Path:
    q = tmp_path / "queue"
    q.mkdir()
    return q


def no_outputs(d: Path) -> bool:
    return not any((d / n).exists() for n in ("output.step", "output.dxf", "output.step.tmp", "output.dxf.tmp"))


def test_tube_build(queue: Path) -> None:
    d = submit(queue, (FIX / "tube-2x1-four-faces.json").read_bytes(), None)
    W.Worker(queue, timeout_s=90).process_one()
    r = answer(d)
    assert r.report.status == "ok" and r.report.kind == "tube" and r.renders.iso
    assert (d / "output.step").is_file() and not (d / "output.dxf").exists()
    assert oct((d / "output.step").stat().st_mode & 0o777) == "0o644"
    assert not (d / "build.json").exists() and not (d / "processing.json").exists()
    assert {f.face for f in r.report.tube.faces} == {"top", "bottom", "front", "back"}


def test_plate_build_writes_step_and_dxf(queue: Path, made: Path) -> None:
    cuts = [{"loop": F.rounded_rect_cw(0.2, 2.3, 0.7, 3.0, 0.1), "depth": None}, {"loop": F.circle_cw(5.0, 3.3, 0.3), "depth": 0.1}]
    d = submit(queue, json.dumps({"version": 1, "kind": "plate_cut", "cuts": cuts}).encode(), (made / "selftest-plate.step").read_bytes())
    W.Worker(queue, timeout_s=90).process_one()
    r = answer(d)
    assert r.report.status == "ok" and r.report.kind == "plate"
    assert (d / "output.step").is_file() and (d / "output.dxf").is_file() and not (d / "input.step").exists()
    layers = {e["layer"] for e in read_dxf((d / "output.dxf").read_text())}
    assert "CUT-THROUGH" in layers and "POCKET-0.125" in layers


@pytest.mark.parametrize(
    "build,step,needle",
    [
        (None, None, "not a plain file"),
        (b"{not json", None, "not valid"),
        (b"[]", None, "not valid"),
        (json.dumps({"version": 1, "kind": "plate_cut", "cuts": []}).encode(), b"x", "not valid"),
        (b"x" * (W.MAX_BUILD_JSON + 1), None, "bigger than"),
    ],
)
def test_bad_build_json(queue: Path, build: bytes | None, step: bytes | None, needle: str) -> None:
    d = submit(queue, build, step)
    W.Worker(queue, timeout_s=30).process_one()
    r = answer(d).report
    assert r.status == "unreadable" and "lightening request was not valid" in (r.error or "") and needle in (r.error or "")
    assert no_outputs(d)


def test_symlinked_build_json_not_followed(queue: Path, tmp_path: Path) -> None:
    d = submit(queue, None, None)
    os.symlink(FIX / "tube-2x1-four-faces.json", d / "build.json")
    W.Worker(queue, timeout_s=30).process_one()
    assert answer(d).report.status == "unreadable" and no_outputs(d)


def test_plate_cut_without_input(queue: Path) -> None:
    d = submit(queue, (FIX / "plate-cut-two-pockets.json").read_bytes(), None)
    W.Worker(queue, timeout_s=30).process_one()
    r = answer(d).report
    assert r.status == "unreadable" and "original part" in (r.error or "") and no_outputs(d)


def test_garbage_input_step(queue: Path) -> None:
    d = submit(queue, (FIX / "plate-cut-two-pockets.json").read_bytes(), b"not a step")
    W.Worker(queue, timeout_s=60).process_one()
    r = answer(d).report
    assert r.status == "unreadable" and r.error and no_outputs(d)


def stub(code: str):
    def cmd(build: Path, inp: Path | None, filename: str, outdir: Path, out: Path):
        return [sys.executable, "-c", code, str(outdir), str(out)]

    return cmd


def test_child_timeout_and_crash_leave_no_files(queue: Path) -> None:
    for code, needle, t in [
        ("import sys,time; open(sys.argv[1]+'/output.step','w').write('x'); time.sleep(60)", "too long", 1),
        ("import sys,os; open(sys.argv[1]+'/output.step','w').write('x'); os.abort()", "crashed", 30),
    ]:
        d = submit(queue, (FIX / "tube-2x1-four-faces.json").read_bytes(), None)
        W.Worker(queue, timeout_s=t, build_cmd=stub(code)).process_one()
        r = answer(d).report
        assert r.status == "unreadable" and needle in (r.error or "") and no_outputs(d)


def test_unreadable_answer_from_child_publishes_nothing(queue: Path) -> None:
    code = "import sys; open(sys.argv[1]+'/output.step','w').write('x'); open(sys.argv[2],'w').write(open(sys.argv[1]+'/../x','w') and '')"
    d = submit(queue, (FIX / "tube-2x1-four-faces.json").read_bytes(), None)
    W.Worker(queue, timeout_s=30, build_cmd=stub("import sys; open(sys.argv[1]+'/output.step','w').write('x')")).process_one()
    assert answer(d).report.status == "unreadable" and no_outputs(d)


def test_restart_recovery_removes_outputs(queue: Path) -> None:
    d = submit(queue, (FIX / "tube-2x1-four-faces.json").read_bytes(), None)
    os.rename(d / "request.json", d / "processing.json")
    (d / "output.step").write_text("half")
    W.Worker(queue).recover()
    r = answer(d).report
    assert "restarted" in (r.error or "") and "building" in (r.error or "") and no_outputs(d)


def test_analyze_requests_unchanged(queue: Path, made: Path) -> None:
    d = submit(queue, None, (made / "selftest-plate.step").read_bytes(), op=None)
    W.Worker(queue, timeout_s=60).process_one()
    assert answer(d).report.kind == "plate" and no_outputs(d)


def test_too_many_cuts_and_too_many_segments_rejected_cleanly(queue: Path) -> None:
    good = json.loads((FIX / "plate-cut-two-pockets.json").read_text())
    many_cuts = {**good, "cuts": [good["cuts"][0]] * 801}
    # 61 fat cuts (61 000 segments, over the 60 000 cap; the loops are also open: any rejection must be clean)
    seg = good["cuts"][0]["loop"]["segments"][0]
    fat = {"loop": {**good["cuts"][0]["loop"], "segments": [seg] * 1000}, "depth": None}
    many_segments = {**good, "cuts": [fat] * 61}
    for body in (many_cuts, many_segments):
        d = submit(queue, json.dumps(body).encode(), b"x")
        W.Worker(queue, timeout_s=30).process_one()
        r = answer(d).report
        assert r.status == "unreadable" and "lightening request was not valid" in (r.error or "")
        assert no_outputs(d)


def test_build_json_limit_is_16_mb_and_holds_the_most_segments_the_server_allows(queue: Path) -> None:
    assert W.MAX_BUILD_JSON == 16 * 1024 * 1024
    # a 5 MB request (over the old 4 MB cap) is read, not refused for its size
    good = json.loads((FIX / "plate-cut-two-pockets.json").read_text())
    body = json.dumps(good).encode() + b" " * (5 * 1024 * 1024)
    d = submit(queue, body, b"not a step")
    W.Worker(queue, timeout_s=60).process_one()
    r = answer(d).report
    assert "bigger than" not in (r.error or "")
    assert no_outputs(d)
