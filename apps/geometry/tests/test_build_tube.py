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


def _engraved_report(tmp_path: Path, depth: float, wall: float, width: float = 2.0, height: float = 1.0):
    """A tube with one engraved text piece (a rounded box with an uncut island, like the counter of an O) on the top face."""
    engraved = {"loop": F.rounded_rect_cw(2.0, 0.4, 3.4, 1.6, 0.0625), "depth": depth, "islands": [F.rounded_rect_cw(2.4, 0.7, 3.0, 1.3, 0.0625)]}
    faces = [{"face": "top", "holes": [], "loops": [], "texts": [engraved]}]
    built = B.build_tube(tube_req(width, height, faces, wall=wall, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    return report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)


@pytest.mark.parametrize("wall,depth", [(0.0625, 0.01), (0.0625, 0.02), (0.0625, 0.03), (0.125, 0.01), (0.125, 0.02), (0.125, 0.03)])
def test_tube_engraved_text_is_read_as_a_shallow_pocket(tmp_path: Path, wall: float, depth: float) -> None:
    """Phase 8: a blind pocket 0.01 to 0.03 deep on the OUTSIDE of a wall comes back as a pocket (with its island) at the
    right depth, opening on the outer skin; the through-wall reading of the same tube is unchanged."""
    rep = _engraved_report(tmp_path, depth, wall)
    assert rep.status == "ok" and rep.kind == "tube", (rep.status, rep.kind, [b.detail for b in rep.blockers])
    assert rep.tube is not None and abs(rep.tube.wall - wall) < 1e-3
    top = next(f for f in rep.tube.faces if f.face == "top")
    assert len(top.features.pockets) == 1 and not top.features.cutouts and not top.features.holes
    pk = top.features.pockets[0]
    assert abs(pk.depth - depth) < 1e-3 and pk.topDepth == 0.0
    assert len(pk.islands) == 1
    assert pk.boundary.bbox == pytest.approx((2.0, 0.4, 3.4, 1.6), abs=2e-3)  # same x, y as the request (face frame)
    assert pk.islands[0].bbox == pytest.approx((2.4, 0.7, 3.0, 1.3), abs=2e-3)


@pytest.mark.parametrize("wall,depth", [(0.125, 0.04), (0.125, 0.05), (0.0625, 0.04), (0.0625, 0.005), (0.125, 0.005)])
def test_tube_blind_pocket_outside_the_engraving_range_is_refused(tmp_path: Path, wall: float, depth: float) -> None:
    """Too deep (the floor would be thinner than 0.03 in, or the pocket deeper than 0.03) or too shallow: refused with a reason."""
    if depth >= wall - 0.01:
        pytest.skip("the builder itself refuses a pocket this close to the inner skin")
    rep = _engraved_report(tmp_path, depth, wall)
    assert rep.kind == "not_machinable" and rep.tube is None
    assert [b.code for b in rep.blockers] == ["non_planar_face"]
    assert "blind pocket" in rep.blockers[0].detail and "deep" in rep.blockers[0].detail


def test_tube_pocket_on_the_inside_of_a_wall_is_refused(tmp_path: Path) -> None:
    """A shallow pocket in the inner skin (opens into the hollow) can't be cut from the outside."""
    from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
    from OCP.gp import gp_Pnt

    req = tube_req(2.0, 1.0, [{"face": "top", "holes": [], "loops": []}], wall=0.125, length=12.0, r=0.125)
    body = B.build_tube_body(req)
    mm = B.MM
    # in the tube frame the top wall is Z from 0.875 to 1.0; cut 0.02 into its INNER side (Z 0.875 .. 0.895)
    box = BRepPrimAPI_MakeBox(gp_Pnt(3.0 * mm, 0.6 * mm, 0.85 * mm), 2.0 * mm, 0.6 * mm, (0.895 - 0.85) * mm).Shape()
    shape = B.cut_all(body, [box])
    B.write_step(shape, tmp_path / "t.step", "INCH")
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.kind == "not_machinable" and rep.tube is None
    assert rep.blockers and "inside" in rep.blockers[0].detail


def test_tube_engraved_text_and_a_through_hole_together(tmp_path: Path) -> None:
    """Pocket + plug-style through hole on one face, and a through slot on another: all three kinds in one read."""
    engraved = {"loop": F.rounded_rect_cw(2.0, 0.4, 3.4, 1.6, 0.0625), "depth": 0.02}
    faces = [
        {"face": "top", "holes": [{"center": [0.5, 1.0], "diameter": 0.201}], "loops": [], "texts": [engraved]},
        {"face": "front", "holes": [{"center": [6.0, 0.5], "diameter": 0.2}], "loops": []},
    ]
    built = B.build_tube(tube_req(2.0, 1.0, faces, wall=0.125, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.kind == "tube", [b.detail for b in rep.blockers]
    top = next(f for f in rep.tube.faces if f.face == "top")
    assert [(h.center, h.through) for h in top.features.holes] == [((0.5, 1.0), True)]
    assert len(top.features.pockets) == 1
    front = next(f for f in rep.tube.faces if f.face == "front")
    assert len(front.features.holes) == 1 and not front.features.pockets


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


def test_tube_pocket_that_breaks_out_at_the_face_edge_is_not_silently_dropped(tmp_path: Path) -> None:
    """The reader must never lose a pocket that reaches the edge of the face: refused (or read), never ignored."""
    edge = {"loop": F.rounded_rect_cw(2.0, 0.0, 3.4, 0.8, 0.0625), "depth": 0.02}
    faces = [{"face": "top", "holes": [], "loops": [], "texts": [edge]}]
    built = B.build_tube(tube_req(2.0, 1.0, faces, wall=0.125, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    rep = report_of(tmp_path / "t.step", tube_axes=TUBE_AXES)
    assert rep.kind == "not_machinable" and rep.blockers, rep.kind
    assert "edge of the face" in rep.blockers[0].detail


ENGRAVE_BOXES = {  # (x0, y0, x1, y1) in the face frame; the 1 in faces (front/back of a 2x1, every face of a 1x1) are only 1 in wide
    2.0: (2.0, 0.5, 3.4, 1.5),
    1.0: (2.0, 0.3, 3.4, 0.7),
}


def _engraved_on(tmp_path: Path, face: str, depth: float, width: float, height: float, wall: float):
    fw = width if face in ("top", "bottom") else height
    x0, y0, x1, y1 = ENGRAVE_BOXES[fw]
    text = {"loop": F.rounded_rect_cw(x0, y0, x1, y1, 0.0625), "depth": depth}
    faces = [{"face": face, "holes": [], "loops": [], "texts": [text]}]
    built = B.build_tube(tube_req(width, height, faces, wall=wall, length=12.0, r=0.125))
    B.write_step(built.shape, tmp_path / "t.step", built.unit)
    return report_of(tmp_path / "t.step", tube_axes=TUBE_AXES), (x0, y0, x1, y1)


@pytest.mark.parametrize("width,height,wall", [(2.0, 1.0, 0.125), (2.0, 1.0, 0.0625), (1.0, 1.0, 0.0625)])
@pytest.mark.parametrize("face", ["top", "bottom", "front", "back"])
def test_engraved_pocket_on_every_face_is_read_at_the_right_place_and_depth(tmp_path: Path, face: str, width: float, height: float, wall: float) -> None:
    """Phase 8 fix: the reader finds the pocket on each of the four faces, in that face's own frame (same x, y as asked), 0.02 deep."""
    rep, box = _engraved_on(tmp_path, face, 0.02, width, height, wall)
    assert rep.kind == "tube" and rep.tube is not None, [b.detail for b in rep.blockers]
    got = next(f for f in rep.tube.faces if f.face == face)
    assert len(got.features.pockets) == 1 and not got.features.holes and not got.features.cutouts
    pk = got.features.pockets[0]
    assert abs(pk.depth - 0.02) < 1e-3 and pk.topDepth == 0.0
    assert pk.boundary.bbox == pytest.approx(box, abs=2e-3)
    assert [f.face for f in rep.tube.faces] == [face]  # nothing leaked onto the other faces


@pytest.mark.parametrize("width,height,wall", [(2.0, 1.0, 0.125), (2.0, 1.0, 0.0625), (1.0, 1.0, 0.0625)])
@pytest.mark.parametrize("face", ["top", "bottom", "front", "back"])
def test_engraved_pocket_0p04_deep_is_refused_on_every_face(tmp_path: Path, face: str, width: float, height: float, wall: float) -> None:
    rep, _ = _engraved_on(tmp_path, face, 0.04, width, height, wall)
    assert rep.kind == "not_machinable" and rep.tube is None
    assert [b.code for b in rep.blockers] == ["non_planar_face"]
    assert f"in the {face} wall" in rep.blockers[0].detail and "0.040 in deep" in rep.blockers[0].detail
