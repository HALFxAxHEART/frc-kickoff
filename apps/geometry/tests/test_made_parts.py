"""Every generated part must classify the way it was designed (the geometry is known exactly)."""
from __future__ import annotations

from pathlib import Path

import pytest

import cadquery as cq
import make_test_parts as MTP
from cnc_geometry.analyze import analyze_file
from cnc_geometry.report import Report


def run(path: Path) -> Report:
    r = analyze_file(path, path.name, render=False).response.report
    # the Pydantic model is the contract: a round trip proves nothing is out of shape
    Report.model_validate_json(r.model_dump_json())
    return r


def codes(r: Report) -> set[str]:
    return {b.code for b in r.blockers}


@pytest.mark.parametrize(
    "name,code",
    [
        ("side-hole", "side_feature"),
        ("fillet-top", "non_planar_face"),
        ("chamfer-edge", "angled_face"),
        ("two-sided", "two_sided"),
        ("tslot-undercut", "undercut"),
        ("two-bodies", "multiple_bodies"),
    ],
)
def test_blockers(made: Path, name: str, code: str) -> None:
    r = run(made / f"{name}.step")
    assert r.kind == "not_machinable"
    assert code in codes(r)
    assert r.plate is None and r.tube is None


@pytest.mark.parametrize("name", ["garbage", "empty", "truncated"])
def test_unreadable(made: Path, name: str) -> None:
    r = run(made / f"{name}.step")
    assert r.status == "unreadable" and r.kind == "unknown" and r.error


def test_selftest_plate(made: Path) -> None:
    r = run(made / "selftest-plate.step")
    p = r.plate
    assert r.kind == "plate" and p is not None
    assert r.size == (6.0, 4.0, 0.25) and p.thickness == 0.25
    f = p.features
    through = sorted((h.diameter, h.topDepth) for h in f.holes if h.through)
    assert through == [(0.201, 0.0)] * 4 + [(0.201, 0.125), (0.266, 0.0)]
    hints = sorted((c.hint, c.size) for c in f.cutouts)
    assert hints == [("hex", 0.5), ("rect", None)]
    assert len(f.pockets) == 1 and f.pockets[0].depth == 0.125 and len(f.pockets[0].islands) == 1
    radii = sorted({c.radius for c in f.insideCorners})
    assert radii == [0.0, 0.125]


def test_pocket_corner_radius(made: Path) -> None:
    for name, radius in (("pocket-corner-0p05", 0.05), ("pocket-corner-0p10", 0.10)):
        r = run(made / f"{name}.step")
        assert r.plate is not None
        corners = r.plate.features.insideCorners
        assert len(corners) == 4 and all(abs(c.radius - radius) < 1e-3 and abs(c.angleDeg - 90) < 0.1 for c in corners)


def test_thin_rib(made: Path) -> None:
    r = run(made / "thin-rib-0p08.step")
    assert r.plate is not None
    webs = r.plate.features.webs
    rib = [w for w in webs if set(w.between) == {"c1", "c2"}]
    assert len(rib) == 1 and abs(rib[0].width - 0.08) < 1e-3


def test_odd_holes(made: Path) -> None:
    r = run(made / "odd-holes.step")
    assert r.plate is not None
    assert sorted(h.diameter for h in r.plate.features.holes) == [0.1, 0.149, 0.19, 0.25]


def test_too_big_is_still_a_plate(made: Path) -> None:
    r = run(made / "too-big-50x30.step")
    assert r.kind == "plate" and r.size == (50.0, 30.0, 0.25)


def test_bottom_only_pocket_is_flipped(made: Path) -> None:
    r = run(made / "bottom-only-pocket.step")
    assert r.kind == "plate" and r.plate is not None
    assert len(r.plate.features.pockets) == 1 and r.plate.features.pockets[0].depth == 0.2
    assert r.plate.topNormal[2] < -0.99  # the bit comes from the original underside


def test_pocket_island(made: Path) -> None:
    r = run(made / "pocket-island.step")
    assert r.plate is not None
    (p,) = r.plate.features.pockets
    assert p.depth == 0.125 and len(p.islands) == 1


def test_hex_bore(made: Path) -> None:
    r = run(made / "hex-bore-0p5.step")
    assert r.plate is not None
    (c,) = r.plate.features.cutouts
    assert c.hint == "hex" and c.size == 0.5


def test_polycarb(made: Path) -> None:
    r = run(made / "polycarb-1-16.step")
    assert r.plate is not None and r.plate.thickness == 0.0625


def test_inch_and_mm_files_agree(made: Path) -> None:
    a = run(made / "units-inch.step")
    b = run(made / "units-mm.step")
    assert a.size == b.size == (6.0, 4.0, 0.25)
    assert a.plate == b.plate and abs(a.volume - b.volume) < 1e-3


def test_rabbet_is_a_pocket_touching_the_outline(made: Path) -> None:
    r = run(made / "rabbet.step")
    assert r.plate is not None
    (p,) = r.plate.features.pockets
    assert p.depth == 0.125 and p.boundary.bbox == (0.0, 0.0, 4.0, 0.6)
    assert r.plate.features.insideCorners == []  # open to the outside: the bit can reach every corner


def test_counterbore_and_blind_hole(made: Path) -> None:
    r = run(made / "counterbore.step")
    assert r.plate is not None
    hs = sorted((h.diameter, h.topDepth, h.bottomDepth, h.through) for h in r.plate.features.holes)
    assert hs == [(0.2, 0.1, 0.25, True), (0.3, 0.0, 0.12, False), (0.5, 0.0, 0.1, False)]


def test_stepped_pocket(made: Path) -> None:
    r = run(made / "stepped-pocket.step")
    assert r.plate is not None
    ps = sorted((p.depth, p.topDepth) for p in r.plate.features.pockets)
    assert ps == [(0.1, 0.0), (0.25, 0.1)]


def test_rotated_and_vertical_plates_are_put_flat(made: Path) -> None:
    for name in ("rotated-plate", "vertical-plate"):
        r = run(made / f"{name}.step")
        assert r.kind == "plate" and r.plate is not None
        x, y, z = r.size
        assert z == 0.25 and r.plate.outline.bbox[:2] == (0.0, 0.0)
        assert len(r.plate.features.holes) == 2
    rr = run(made / "rotated-plate.step")
    assert rr.size[:2] == (6.0, 3.0)  # turned back square by the min-area rectangle


def test_slot(made: Path) -> None:
    r = run(made / "slot.step")
    assert r.plate is not None
    (c,) = r.plate.features.cutouts
    assert c.hint == "slot" and c.size == 0.3


def test_many_holes_is_fast(made: Path) -> None:
    r = run(made / "many-holes-300.step")
    assert r.plate is not None and len(r.plate.features.holes) == 300
    assert r.elapsed < 15


def test_tube_2x1(made: Path) -> None:
    r = run(made / "tube-2x1-holes.step")
    t = r.tube
    assert r.kind == "tube" and t is not None
    assert (t.width, t.height, t.wall, t.length) == (2.0, 1.0, 0.0625, 12.0)
    assert t.ends == "square" and t.endFeatures == 0
    faces = {f.face: f for f in t.faces}
    assert set(faces) == {"top", "bottom", "front", "back"}
    assert sorted(h.center for h in faces["top"].features.holes) == [(0.5, 1.0), (6.0, 1.0), (11.5, 1.0)]
    assert all(h.diameter == 0.201 and h.through and h.bottomDepth == 0.0625 for h in faces["top"].features.holes)
    assert [(h.center, h.diameter) for h in faces["front"].features.holes] == [((6.0, 0.5), 0.266)]


def test_tube_1x1(made: Path) -> None:
    r = run(made / "tube-1x1.step")
    assert r.tube is not None and (r.tube.width, r.tube.height) == (1.0, 1.0)


def test_tube_angled_end(made: Path) -> None:
    r = run(made / "tube-angled-end.step")
    assert r.tube is not None and r.tube.ends == "angled"


def test_tube_end_feature(made: Path) -> None:
    r = run(made / "tube-end-hole.step")
    assert r.tube is not None and r.tube.endFeatures >= 1


def test_sphere_is_not_plate_or_tube(made: Path) -> None:
    r = run(made / "sphere.step")
    assert r.kind == "not_machinable" and "not_plate_or_tube" in codes(r)


def test_faceted_fillets_are_one_corner_each(made: Path) -> None:
    r = run(made / "faceted-fillet.step")
    assert r.plate is not None
    corners = r.plate.features.insideCorners
    rounded = [c for c in corners if c.radius > 0]
    sharp = [c for c in corners if c.radius == 0]
    assert len(rounded) == 4 and all(abs(c.radius - 0.25) < 0.03 and abs(c.angleDeg - 90) < 8 for c in rounded)
    assert len(sharp) == 4 and all(abs(c.angleDeg - 90) < 0.5 for c in sharp)  # the square cutout


# ---------------------------------------------------------------- review fixes (phase 1 review)

def test_tube_countersink_is_blocked(made: Path) -> None:
    r = run(made / "tube-countersunk.step")
    assert r.kind == "not_machinable" and "non_planar_face" in codes(r) and r.tube is None


def test_tube_angled_hole_is_blocked(made: Path) -> None:
    r = run(made / "tube-angled-hole.step")
    assert r.kind == "not_machinable" and "angled_face" in codes(r)


def test_tube_blind_hole_is_blocked(made: Path) -> None:
    r = run(made / "tube-blind-hole.step")
    assert r.kind == "not_machinable" and codes(r) & {"non_planar_face", "undercut"}


def test_short_tube_is_still_a_tube(made: Path) -> None:
    r = run(made / "tube-short-L3.step")
    assert r.kind == "tube" and r.tube is not None and r.tube.length == 3.0
    assert [(h.center, h.diameter) for h in r.tube.faces[0].features.holes] == [((1.5, 1.0), 0.201)]


def test_block_with_bore_is_a_plate_not_a_side_hole(made: Path) -> None:
    r = run(made / "block-bore-0p9.step")
    assert r.kind == "plate" and r.plate is not None
    assert r.plate.thickness == 0.5 and [(h.diameter, h.center) for h in r.plate.features.holes] == [(0.9, (0.5, 0.5))]


def test_side_hole_still_blocked_despite_other_directions(made: Path) -> None:
    assert "side_feature" in codes(run(made / "side-hole.step"))


def test_dodecagon_is_not_a_round_hole(made: Path) -> None:
    r = run(made / "dodecagon.step")
    assert r.plate is not None and r.plate.features.holes == [] and len(r.plate.features.cutouts) == 1


def test_dogbone_corners_are_not_split(made: Path) -> None:
    r = run(made / "dogbone.step")
    assert r.plate is not None
    radii = [c.radius for c in r.plate.features.insideCorners]
    assert radii == [0.07] * 4
    assert r.plate.features.cutouts[0].hint == "rect"


def test_hole_straddling_a_pocket_wall_is_exact(made: Path) -> None:
    r = run(made / "pocket-straddle-island.step")
    assert r.plate is not None
    (h,) = r.plate.features.holes
    assert h.diameter == 0.3 and h.center == (3.5, 2.0)


def all_loops(r: Report):
    if r.plate:
        yield "outline", r.plate.outline, True
        feats = [r.plate.features]
    else:
        feats = [f.features for f in r.tube.faces] if r.tube else []
    for f in feats:
        for c in f.cutouts:
            yield c.id, c.loop, False
        for p in f.pockets:
            yield p.id, p.boundary, False
            for i, isl in enumerate(p.islands):
                yield f"{p.id}/island{i}", isl, True


def signed_area(loop) -> float:
    import math

    total = 0.0
    for s in loop.segments:
        (ax, ay), (bx, by) = s.a, s.b
        total += (ax * by - bx * ay) / 2
        if s.kind == "arc":
            cx, cy = s.center
            r = math.hypot(ax - cx, ay - cy)
            sweep = (math.atan2(by - cy, bx - cx) - math.atan2(ay - cy, ax - cx)) % (2 * math.pi)
            sweep = sweep if s.ccw else -((2 * math.pi - sweep) % (2 * math.pi))
            total += r * r * (sweep - math.sin(sweep)) / 2
    return total


def test_loop_invariants_on_every_part(made: Path) -> None:
    """Closure, no single full-circle arc, and the material-on-the-left orientation, on every generated part."""
    checked = 0
    for step in sorted(made.glob("*.step")):
        r = run(step)
        for name, loop, ccw in all_loops(r):
            checked += 1
            segs = loop.segments
            for i, s in enumerate(segs):
                assert s.b == segs[(i + 1) % len(segs)].a, f"{step.name} {name}: gap after segment {i}"
                assert s.a != s.b, f"{step.name} {name}: full-circle or zero-length segment"
            area = signed_area(loop)
            assert (area > 0) == ccw, f"{step.name} {name}: wrong orientation"
            assert abs(abs(area) - loop.area) < max(2e-3, 2e-3 * loop.area), f"{step.name} {name}: area {abs(area)} vs {loop.area}"
    assert checked > 40


def test_round_island_is_two_half_arcs(made: Path) -> None:
    r = run(made / "pocket-island.step")
    assert r.plate is not None
    (isl,) = r.plate.features.pockets[0].islands
    assert [s.kind for s in isl.segments] == ["arc", "arc"] and isl.segments[0].b == isl.segments[1].a


def test_pydantic_rejects_a_full_circle_arc() -> None:
    from cnc_geometry.report import ArcSegment

    with pytest.raises(ValueError):
        ArcSegment(kind="arc", a=(1.0, 0.0), b=(1.0, 0.0), center=(0.0, 0.0), ccw=True)


# ---------------------------------------------------------------- phase 7 review: the relaxed tube reader still refuses these

def _tube_refused(part: "cq.Workplane", tmp_path: Path) -> Report:
    path = tmp_path / "part.step"
    MTP.export(part, path)
    r = run(path)
    assert r.kind == "not_machinable" and r.tube is None, (r.kind, codes(r))
    return r


def _t8() -> "cq.Workplane":
    return MTP.tube(2, 1, 0.125, 8)


def test_tube_through_wall_cut_with_a_small_tilt_is_refused(tmp_path: Path) -> None:
    I = MTP.I
    slot = cq.Workplane("XY").box(1 * I, 0.5 * I, 2 * I).rotate((0, 0, 0), (0, 1, 0), 3).translate((4 * I, 0, 0.44 * I))
    assert codes(_tube_refused(_t8().cut(slot), tmp_path)) & {"angled_face", "non_planar_face"}


def test_tube_face_poking_outside_the_wall_is_refused(tmp_path: Path) -> None:
    I = MTP.I
    boss = cq.Workplane("XY").box(0.5 * I, 0.5 * I, 0.15 * I).translate((4 * I, 0, 0.5 * I + 0.075 * I))
    assert codes(_tube_refused(_t8().union(boss), tmp_path)) & {"angled_face", "non_planar_face"}


def test_tube_with_a_tilted_cylinder_across_the_wall_is_refused(tmp_path: Path) -> None:
    I = MTP.I
    cyl = cq.Workplane("XY").circle(0.1 * I).extrude(3 * I, both=True).rotate((0, 0, 0), (1, 0, 0), 5).translate((4 * I, 0, 0))
    assert codes(_tube_refused(_t8().cut(cyl), tmp_path)) & {"angled_face", "non_planar_face"}


def test_tapered_wall_is_refused(tmp_path: Path) -> None:
    I = MTP.I
    length = 8 * I
    outer = cq.Workplane("YZ").rect(2 * I, 1 * I).extrude(length).edges("|X").fillet(0.0625 * I)
    inner = cq.Workplane("YZ").rect(1.75 * I, 0.75 * I).workplane(offset=length).rect(1.71 * I, 0.71 * I).loft()
    assert codes(_tube_refused(outer.cut(inner), tmp_path)) & {"angled_face", "non_planar_face"}
