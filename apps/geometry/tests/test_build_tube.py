"""Tube builds: the ORIENTATION test (every feature comes back on the same face at the same x, y and size) and the
basic geometry of a generated tube."""
from __future__ import annotations

import itertools
from pathlib import Path

import pytest
from build_helpers import TUBE_AXES, holes_key, report_of, reimport_volume, tube_req
import make_lighten_fixtures as F

from cnc_geometry import build as B

# deliberately asymmetric: different spots on every face, near the start end for some
HOLES = {
    "top": [(1.5, 0.5, 0.201), (5.2, 0.65, 0.3)],
    "bottom": [(2.5, 0.4, 0.375), (9.1, 0.6, 0.3)],
    "front": [(1.0, 0.4, 0.2), (7.5, 0.6, 0.3)],
    "back": [(3.3, 0.65, 0.25), (10.0, 0.45, 0.2)],
}
SLOTS = {  # (ax, ay, bx, by, width): centres of the end arcs
    "top": (7.0, 1.3, 8.5, 1.3, 0.3),
    "bottom": (4.0, 0.35, 4.0, 0.65, 0.2),  # not used for 1x1 (see below)
    "front": (3.0, 0.5, 4.0, 0.5, 0.25),
    "back": (6.0, 0.5, 7.0, 0.5, 0.25),
}


def faces_for(width: float, height: float, names: tuple[str, ...], with_slots: bool) -> list[dict]:
    out = []
    for n in names:
        fw = width if n in ("top", "bottom") else height
        holes = [{"center": [x, y], "diameter": d} for x, y, d in HOLES[n]]
        loops = []
        if with_slots and not (n == "bottom"):
            ax, ay, bx, by, w = SLOTS[n]
            if fw > 1.2 or n in ("front", "back"):
                loops.append(F.slot_ccw(ax, min(ay, fw - 0.4), bx, min(by, fw - 0.4), w))
        out.append({"face": n, "holes": holes, "loops": loops})
    return out


def check_same(req_faces: list[dict], rep) -> None:
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.kind, rep.error, rep.blockers)
    got = {f.face: f for f in rep.tube.faces}
    for rf in req_faces:
        f = got.pop(rf["face"])  # KeyError = the face came back under another name
        want = sorted((round(h["center"][0], 3), round(h["center"][1], 3), round(h["diameter"], 3)) for h in rf["holes"])
        have = holes_key(f.features.holes)
        assert len(have) == len(want)
        for a, b in zip(have, want):
            assert all(abs(p - q) <= 0.001 for p, q in zip(a, b)), (rf["face"], have, want)
        assert len(f.features.cutouts) == len(rf["loops"]), rf["face"]
        for lp, cut in zip(sorted(rf["loops"], key=lambda l: l["bbox"][0]), sorted(f.features.cutouts, key=lambda c: c.loop.bbox[0])):
            assert all(abs(p - q) <= 0.001 for p, q in zip(lp["bbox"], cut.loop.bbox)), (rf["face"], lp["bbox"], cut.loop.bbox)
            assert abs(cut.loop.area - lp["area"]) <= 0.005 * lp["area"] + 1e-3
    assert not got, f"faces that should have no features came back with some: {list(got)}"


@pytest.mark.parametrize("size", [(2.0, 1.0), (1.0, 1.0)], ids=["2x1", "1x1"])
def test_all_four_faces_orientation(size: tuple[float, float], tmp_path: Path) -> None:
    w, h = size
    faces = faces_for(w, h, ("top", "bottom", "front", "back"), with_slots=True)
    built = B.build_tube(tube_req(w, h, faces))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    check_same(faces, report_of(tmp_path / "t.step", tube_axes=TUBE_AXES))


SUBSETS = [c for n in (1, 2, 3) for c in itertools.combinations(("top", "bottom", "front", "back"), n)]


@pytest.mark.parametrize("names", SUBSETS, ids=lambda c: "+".join(c))
@pytest.mark.parametrize("size", [(2.0, 1.0), (1.0, 1.0)], ids=["2x1", "1x1"])
def test_every_face_subset_orientation(size: tuple[float, float], names: tuple[str, ...], tmp_path: Path) -> None:
    """Which wall carries the most features changes the analyzer's own frame choice: the pinned frame must not care."""
    w, h = size
    faces = faces_for(w, h, names, with_slots=False)
    built = B.build_tube(tube_req(w, h, faces))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    check_same(faces, report_of(tmp_path / "t.step", tube_axes=TUBE_AXES))


def test_the_analyzers_own_frame_would_flip_this_tube(tmp_path: Path) -> None:
    """Why the pin exists (documentation): with features on the top wall only, the analyzer's own choice of frame
    mirrors the tube end to end. If this ever stops flipping, the pin may no longer be needed."""
    faces = faces_for(2.0, 1.0, ("top",), with_slots=False)
    built = B.build_tube(tube_req(2.0, 1.0, faces))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step")  # no pin
    xs = sorted(round(h.center[0], 2) for h in rep.tube.faces[0].features.holes)
    assert xs != [1.5, 5.2]


def test_tube_geometry(tmp_path: Path) -> None:
    for (w, h, wall, r) in [(2.0, 1.0, 0.0625, 0.125), (1.0, 1.0, 0.0625, 0.0625), (2.0, 1.0, 0.125, 0.0)]:
        built = B.build_tube(tube_req(w, h, [], wall=wall, r=r))
        B.write_step(built.shape, tmp_path / "t.step", built.unit)
        rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
        assert rep.kind == "tube" and rep.tube is not None
        t = rep.tube
        assert (t.width, t.height, t.length) == (w, h, 12.0) and abs(t.wall - wall) < 0.001 and t.ends == "square"
        ri = max(r - wall, 0.0)
        outer = w * h - (4 - 3.14159265) * r * r
        inner = (w - 2 * wall) * (h - 2 * wall) - (4 - 3.14159265) * ri * ri
        assert abs(rep.volume - (outer - inner) * 12.0) < 0.002 * rep.volume
        n, vol = reimport_volume(tmp_path / "t.step")
        assert n == 1 and abs(vol - rep.volume) < 1e-3


def test_tube_is_written_in_inches(tmp_path: Path) -> None:
    built = B.build_tube(tube_req(2.0, 1.0, []))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    assert B.detect_step_unit(tmp_path / "t.step") == "INCH"


def test_hole_through_one_wall_only(tmp_path: Path) -> None:
    """A hole in the top face must not touch the bottom wall of a thin-cavity tube."""
    faces = [{"face": "top", "holes": [{"center": [3.0, 0.5], "diameter": 0.3}], "loops": []}]
    built = B.build_tube(tube_req(1.0, 0.5, faces, wall=0.2, length=6.0, r=0.0))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert [f.face for f in rep.tube.faces] == ["top"]


def test_tube_text_through_wall(tmp_path: Path) -> None:
    """Phase 7 text on a tube face: a through-the-wall letter piece comes back as a cutout on that face."""
    through = {"loop": F.rounded_rect_cw(5.0, 0.4, 6.0, 1.6, 0.0625), "depth": None}
    faces = [{"face": "top", "holes": [], "loops": [], "texts": [through]}]
    built = B.build_tube(tube_req(2.0, 1.0, faces, wall=0.0625, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.error)
    top = next(f for f in rep.tube.faces if f.face == "top")
    assert len(top.features.cutouts) == 1


def test_tube_engraved_text_builds_but_the_reader_refuses_it(tmp_path: Path) -> None:
    """Known limit (phase 7): blind features in a tube wall are not machinable (tube.py reads through-wall cuts only), so
    the generator refuses engraved tube text; the worker can still build the shape."""
    engraved = {"loop": F.rounded_rect_cw(2.0, 0.4, 3.4, 1.6, 0.0625), "depth": 0.02, "islands": [F.rounded_rect_cw(2.4, 0.7, 3.0, 1.3, 0.0625)]}
    faces = [{"face": "top", "holes": [], "loops": [], "texts": [engraved]}]
    built = B.build_tube(tube_req(2.0, 1.0, faces, wall=0.0625, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.kind == "not_machinable"


def test_tube_text_too_deep_is_refused() -> None:
    faces = [{"face": "top", "holes": [], "loops": [], "texts": [{"loop": F.rounded_rect_cw(2.0, 0.4, 3.4, 1.6, 0.0625), "depth": 0.0625}]}]
    with pytest.raises(B.BuildError):
        B.build_tube(tube_req(2.0, 1.0, faces, wall=0.0625))


def _poly_loop(segs: list[dict]) -> dict:
    xs = [p for s in segs for p in (s["a"][0], s["b"][0])]
    ys = [p for s in segs for p in (s["a"][1], s["b"][1])]
    return {"segments": segs, "area": 1.0, "bbox": [min(xs), min(ys), max(xs), max(ys)]}


def test_diagonal_and_reflex_round_cuts_through_a_wall_are_machinable(tmp_path: Path) -> None:
    """Phase 7: triangle / diagonal rib patterns and text have slanted side walls and rounded reflex corners (convex
    material round) inside a cut straight through the wall. The tube reader must accept those (it refused them before)."""
    tri = F.triangle_cw(2.0, 0.4, 3.4, 0.4, 2.7, 1.6)
    line = lambda a, b: {"kind": "line", "a": list(a), "b": list(b)}  # noqa: E731
    ell = _poly_loop([
        line((6.0, 0.4), (8.0, 0.4)), line((8.0, 0.4), (8.0, 1.6)), line((8.0, 1.6), (7.4, 1.6)), line((7.4, 1.6), (7.4, 1.0)),
        {"kind": "arc", "a": [7.4, 1.0], "b": [7.3, 0.9], "center": [7.3, 1.0], "ccw": False},
        line((7.3, 0.9), (6.0, 0.9)), line((6.0, 0.9), (6.0, 0.4)),
    ])
    faces = [{"face": "top", "holes": [], "loops": [tri, ell]}]
    built = B.build_tube(tube_req(2.0, 1.0, faces, wall=0.0625, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.kind, [b.detail for b in rep.blockers])
    assert len(next(f for f in rep.tube.faces if f.face == "top").features.cutouts) == 2


def test_a_grid_drilled_tube_is_read_even_when_every_round_station_hits_a_hole(tmp_path: Path) -> None:
    """Holes on the 1/2 in grid along the whole face (phase 7: no clamp gaps): the cross-section stations at round
    fractions of the length all cut through holes; the off-round stations find a clean section."""
    holes = [{"center": [0.5 * k, 1.0], "diameter": 0.201} for k in range(2, 59)]
    built = B.build_tube(tube_req(2.0, 1.0, [{"face": "top", "holes": holes, "loops": []}], wall=0.125, length=30.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.kind, [b.detail for b in rep.blockers])
    assert len(next(f for f in rep.tube.faces if f.face == "top").features.holes) == len(holes)
