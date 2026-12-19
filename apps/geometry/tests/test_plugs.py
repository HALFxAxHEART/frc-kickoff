"""Tube plug holes (phase 8): the committed plug measurements match the WCP STEP files, and a tube generated with plug holes
on both ends comes back from the real worker + analyzer with those holes where the generator put them."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from build_helpers import TUBE_AXES, report_of

from cnc_geometry import build as B
from cnc_geometry.build_request import parse_build_request

ROOT = Path(__file__).resolve().parents[3]
FIX = ROOT / "packages/shared/src/cnc/lighten/fixtures/tube-2x1-plugs-text.json"
DATA = ROOT / "packages/shared/src/cnc/lighten/plugHoles.json"
STEP_DIR = Path("/workspace/frc-parts-library/vendor/wcp/tube-plugs")

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "tools"))


@pytest.mark.skipif(not STEP_DIR.exists(), reason="the WCP plug STEP files are not on this machine")
def test_committed_numbers_match_the_step_files() -> None:
    import measure_plugs as M

    measured = M.measure_all(str(STEP_DIR) + "/")
    committed = json.loads(DATA.read_text())
    assert measured == committed


def test_every_part_has_a_source_and_the_same_hole_depth() -> None:
    committed = json.loads(DATA.read_text())
    assert committed["units"] == "inches"
    for p in committed["parts"]:
        assert p["source"].endswith(f"{p['part']}.step")
        assert p["holeFromOuterFace"] == 0.5
        # holes sit on a 0.5 in pitch (a 1.5 in tube: +-0.25) centred on the face
        for face in (p["wideFace"], p["narrowFace"]):
            assert face == sorted(face)
            assert all(abs(b - a - 0.5) < 1e-9 for a, b in zip(face, face[1:]))
    assert all(s["holes"] == 0 for s in committed["sleeves"])


def test_plug_fixture_builds_and_reads_back(tmp_path: Path) -> None:
    req = parse_build_request(FIX.read_text())
    built = B.build_tube(req)
    out = tmp_path / "t.step"
    B.write_step(built.shape, out, built.unit)
    rep = report_of(out, tube_axes=TUBE_AXES)
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.kind, rep.error, rep.blockers)
    spec = json.loads(FIX.read_text())
    got = {f.face: f for f in rep.tube.faces}
    for face in spec["faces"]:
        want = sorted((round(h["center"][0], 3), round(h["center"][1], 3), round(h["diameter"], 3)) for h in face["holes"])
        have = sorted((round(h.center[0], 3), round(h.center[1], 3), round(h.diameter, 3)) for h in got[face["face"]].features.holes)
        assert len(have) == len(want)
        for a, b in zip(have, want):
            assert all(abs(p - q) <= 0.002 for p, q in zip(a, b)), (face["face"], a, b)
        # the plug holes themselves: 0.201 at 0.5 in from each end, 2 bolts at the start end, 1 at the far end
        plug = [h for h in have if h[2] == 0.201 and h[0] in (0.5, 29.5) and h[1] in (0.5, 1.5, 1.0)]
        assert (0.5, 0.5, 0.201) in plug and (0.5, 1.5, 0.201) in plug and (29.5, 1.0, 0.201) in plug
        assert (29.5, 0.5, 0.201) not in have
    assert len(got["top"].features.cutouts) >= 1  # the text letters
