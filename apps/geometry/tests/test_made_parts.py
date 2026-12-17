"""Every generated part must classify the way it was designed (the geometry is known exactly)."""
from __future__ import annotations

from pathlib import Path

import pytest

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
