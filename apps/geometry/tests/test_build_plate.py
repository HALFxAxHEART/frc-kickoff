"""plate_cut: exact prisms cut from the original solid, in the STEP's own coordinates; DXF; real plates."""
from __future__ import annotations

import json
import math
from pathlib import Path

import pytest
import shapely
from shapely.ops import polylabel
from build_helpers import plate_req, read_dxf, reimport_volume, report_of
import make_lighten_fixtures as F
import make_test_parts as M
from shapely.geometry import Point, Polygon

from cnc_geometry import build as B
from cnc_geometry.dxf import plate_dxf
from cnc_geometry.occ import MM, bbox_mm, read_step, solids_of, volume_in3
from cnc_geometry.report import Report

REAL = Path("/workspace/frc-kickoff/.cnc-build/corpus/real")
REAL_OUT = Path("/workspace/frc-kickoff/.cnc-build/phase1/out/real")


def build_to(req, src: Path, dst: Path):
    built = B.build_plate_cut(req, src)
    B.write_step(built.shape, dst, built.unit)
    return built


def loop_poly(loop) -> Polygon:
    pts = []
    for s in loop.segments:
        pts.append(tuple(s.a))
        if s.kind == "arc":
            import numpy as np

            cx, cy = s.center
            r = math.dist(s.center, s.a)
            a0 = math.atan2(s.a[1] - cy, s.a[0] - cx)
            a1 = math.atan2(s.b[1] - cy, s.b[0] - cx)
            sw = (a1 - a0) % (2 * math.pi) if s.ccw else -((a0 - a1) % (2 * math.pi))
            for t in np.linspace(0, 1, 24)[1:-1]:
                pts.append((cx + r * math.cos(a0 + sw * t), cy + r * math.sin(a0 + sw * t)))
    return Polygon(pts)


def verify_plate_cut(orig: Report, out: Report, req, step: Path) -> dict:
    """The brief's checklist. Returns numbers for the proof tables."""
    assert out.status == "ok" and out.kind == "plate", (out.status, out.kind, out.error, out.blockers)
    o, n = orig.plate, out.plate
    assert abs(n.thickness - o.thickness) < 1e-4
    # same outline
    assert all(abs(a - b) < 5e-4 for a, b in zip(n.outline.bbox, o.outline.bbox))
    assert abs(n.outline.area - o.outline.area) < 1e-3 * o.outline.area + 1e-4
    # every original hole is still there (centre and diameter within 0.0005)
    for h in o.features.holes:
        assert any(math.dist(h.center, g.center) < 5e-4 and abs(h.diameter - g.diameter) < 5e-4 and h.through == g.through for g in n.features.holes), h
    # the new cutouts / pockets match the request (count and area within 0.5 %)
    thick = o.thickness
    removed = 0.0
    circles_through = circles_blind = 0
    new_cutouts = [c for c in n.features.cutouts if not any(abs(c.loop.area - d.loop.area) < 1e-4 and math.dist(c.loop.bbox[:2], d.loop.bbox[:2]) < 5e-4 for d in o.features.cutouts)]
    new_pockets = [p for p in n.features.pockets if not any(abs(p.boundary.area - d.boundary.area) < 1e-4 and math.dist(p.boundary.bbox[:2], d.boundary.bbox[:2]) < 5e-4 for d in o.features.pockets)]
    used_c, used_p = set(), set()
    areas = []
    for cut in req.cuts:
        lp = cut.loop
        poly = loop_poly(lp)
        area = abs(poly.area)
        cx, cy = poly.centroid.x, poly.centroid.y
        removed += area * (cut.depth if cut.depth is not None else thick)
        is_circle = len(lp.segments) == 2 and all(s.kind == "arc" for s in lp.segments)
        if is_circle:
            r = math.dist(lp.segments[0].center, lp.segments[0].a)
            hit = [g for g in n.features.holes if math.dist(g.center, lp.segments[0].center) < 5e-4 and abs(g.diameter - 2 * r) < 5e-4 and g.through == (cut.depth is None)]
            assert len(hit) == 1, ("circle", lp.segments[0].center)
            circles_through += cut.depth is None
            circles_blind += cut.depth is not None
            areas.append((area, area))
            continue
        pool = new_cutouts if cut.depth is None else new_pockets
        used = used_c if cut.depth is None else used_p
        found = None
        for i, c in enumerate(pool):
            lp2 = c.loop if cut.depth is None else c.boundary
            if i in used:
                continue
            if abs(lp2.area - area) <= 0.005 * area and math.hypot((lp2.bbox[0] + lp2.bbox[2]) / 2 - (poly.bounds[0] + poly.bounds[2]) / 2, (lp2.bbox[1] + lp2.bbox[3]) / 2 - (poly.bounds[1] + poly.bounds[3]) / 2) < 2e-3:
                found = i
                areas.append((area, lp2.area))
                break
        assert found is not None, f"no new {'cutout' if cut.depth is None else 'pocket'} matches the request at {cx:.3f},{cy:.3f} area {area:.4f}"
        used.add(found)
        if cut.depth is not None:
            assert abs(pool[found].depth - cut.depth) < 5e-4
    assert len(new_cutouts) == len(used_c), "extra through cutouts that were not asked for"
    assert len(new_pockets) == len(used_p), "extra pockets that were not asked for"
    # volume = original - sum(area x depth)
    expect = orig.volume - removed
    assert abs(out.volume - expect) <= 0.005 * orig.volume, (out.volume, expect)
    # re-import: one valid solid with the same volume
    count, vol = reimport_volume(step)
    assert count == 1 and abs(vol - out.volume) < 1e-3 * out.volume + 1e-4
    assert B.is_valid(solids_of(read_step(step))[0])
    return {"volume_orig": orig.volume, "volume_out": out.volume, "volume_expected": expect, "removed": removed, "cuts": len(req.cuts), "area_pairs": areas}


def check_dxf(out: Report) -> dict:
    ents = read_dxf(plate_dxf(out.plate))
    f = out.plate.features
    count = lambda t, layer=None: sum(1 for e in ents if e["type"] == t and (layer is None or e["layer"] == layer))
    seg_lines = sum(1 for lp in [out.plate.outline, *[c.loop for c in f.cutouts]] for s in lp.segments if s.kind == "line")
    seg_arcs = sum(1 for lp in [out.plate.outline, *[c.loop for c in f.cutouts]] for s in lp.segments if s.kind == "arc")
    pk_lines = sum(1 for p in f.pockets for lp in [p.boundary, *p.islands] for s in lp.segments if s.kind == "line")
    pk_arcs = sum(1 for p in f.pockets for lp in [p.boundary, *p.islands] for s in lp.segments if s.kind == "arc")
    thru = [e for e in ents if e.get("layer") == "CUT-THROUGH"]
    assert sum(e["type"] == "CIRCLE" for e in thru) == sum(h.through for h in f.holes)
    assert sum(e["type"] == "LINE" for e in thru) == seg_lines and sum(e["type"] == "ARC" for e in thru) == seg_arcs
    pocket_layers = {e["layer"] for e in ents} - {"CUT-THROUGH"}
    assert all(l.startswith("POCKET-") for l in pocket_layers)
    pk = [e for e in ents if e["layer"] != "CUT-THROUGH"]
    assert sum(e["type"] == "LINE" for e in pk) == pk_lines and sum(e["type"] == "ARC" for e in pk) == pk_arcs
    assert sum(e["type"] == "CIRCLE" for e in pk) == sum(not h.through for h in f.holes)
    for p in f.pockets:
        assert any(e["layer"].startswith("POCKET-") and abs(float(e["layer"][7:]) - p.depth) < 1e-4 for e in pk)
    # a CIRCLE has the right centre / radius
    for h in f.holes:
        if h.through:
            assert any(e["type"] == "CIRCLE" and abs(e["10"] - h.center[0]) < 1e-5 and abs(e["20"] - h.center[1]) < 1e-5 and abs(e["40"] - h.diameter / 2) < 1e-5 for e in thru)
    return {"entities": len(ents), "layers": sorted({e["layer"] for e in ents})}


@pytest.fixture(scope="module")
def plate8(tmp_path_factory) -> Path:
    """8 x 6 x 0.25, R0.25 corners, 4 bolt holes, a 1 in bore, a cutout and a pocket: free space for new cuts."""
    p = tmp_path_factory.mktemp("p8") / "plate8.step"
    w = M.rounded_corners(M.box(8, 6, 0.25), 0.25)
    w = M.holes(w, [(0.5, 0.5), (7.5, 0.5), (0.5, 5.5), (7.5, 5.5)], 0.201)
    w = M.holes(w, [(4.0, 3.0)], 1.0)
    w = M.cut_rect(w, 5.5, 3.5, 6.5, 4.5, None, 0.1)
    w = M.cut_rect(w, 1.2, 3.8, 2.4, 4.8, 0.1, 0.1)
    M.export(w, p)
    return p


def cuts_8() -> list[dict]:
    return [
        {"loop": F.rounded_rect_cw(1.2, 1.2, 2.6, 2.2, 0.125), "depth": None},
        {"loop": F.triangle_cw(5.0, 1.0, 6.6, 1.0, 5.8, 2.2), "depth": None},
        {"loop": F.circle_cw(3.0, 5.0, 0.35), "depth": None},
        {"loop": F.circle_cw(6.5, 5.2, 0.3), "depth": 0.1},
        {"loop": F.rounded_rect_cw(3.2, 1.2, 4.6, 1.8, 0.1), "depth": 0.125},
    ]


def test_plate_cut_on_a_made_plate(plate8: Path, tmp_path: Path) -> None:
    req = plate_req(cuts_8())
    built = build_to(req, plate8, tmp_path / "out.step")
    orig, out = report_of(plate8), report_of(tmp_path / "out.step")
    nums = verify_plate_cut(orig, out, req, tmp_path / "out.step")
    assert abs(built.cut_volume - nums["removed"]) < 0.005 * nums["removed"]
    check_dxf(out)


def test_output_sits_on_top_of_the_original(tmp_path: Path, made: Path) -> None:
    """Turned and tilted plates: the output must be the original solid with material removed, in its coordinates."""
    from OCP.BRepAlgoAPI import BRepAlgoAPI_Common

    for name, cuts in [
        ("rotated-plate", [{"loop": F.rounded_rect_cw(2.0, 1.0, 3.0, 1.8, 0.1), "depth": None}, {"loop": F.circle_cw(3.6, 1.4, 0.25), "depth": 0.1}]),
        ("vertical-plate", [{"loop": F.rounded_rect_cw(1.8, 0.9, 3.0, 2.0, 0.1), "depth": None}]),
    ]:
        src = made / f"{name}.step"
        rep = report_of(src)
        assert rep.kind == "plate", name
        built = build_to(plate_req(cuts), src, tmp_path / f"{name}-out.step")
        orig = solids_of(read_step(src))[0]
        out = solids_of(read_step(tmp_path / f"{name}-out.step"))[0]
        common = BRepAlgoAPI_Common(orig, out).Shape()
        assert abs(volume_in3(common) - volume_in3(out)) < 1e-4 * volume_in3(out)  # out lies inside orig
        assert volume_in3(orig) - volume_in3(out) > 0.05
        a, b = bbox_mm(orig), bbox_mm(out)
        assert max(abs(p - q) for p, q in zip(a, b)) < 1e-3  # same place


@pytest.mark.parametrize("units", ["INCH", "MM"])
def test_step_unit_is_kept(units: str, tmp_path: Path, made: Path) -> None:
    src = tmp_path / "in.step"
    B.write_step(read_step(made / "units-mm.step"), src, units)
    assert B.detect_step_unit(src) == units
    built = build_to(plate_req([{"loop": F.circle_cw(5.0, 3.0, 0.2), "depth": None}]), src, tmp_path / "o.step")
    assert built.unit == units and B.detect_step_unit(tmp_path / "o.step") == units
    assert report_of(tmp_path / "o.step").plate.features.holes


def test_errors_are_plain_and_leave_nothing(plate8: Path, tmp_path: Path) -> None:
    cases = {
        "sticks out": [{"loop": F.rounded_rect_cw(7.0, 5.0, 9.0, 6.5, 0.1), "depth": None}],
        "all the way": [{"loop": F.circle_cw(3.0, 5.0, 0.35), "depth": 0.25}],
        "split": [{"loop": F.finish([F.line(F.p(-0.001, 2.4), F.p(-0.001, 3.0)), F.line(F.p(-0.001, 3.0), F.p(8.001, 3.0)), F.line(F.p(8.001, 3.0), F.p(8.001, 2.4)), F.line(F.p(8.001, 2.4), F.p(-0.001, 2.4))]), "depth": None}],
    }
    for key, cuts in cases.items():
        with pytest.raises(B.BuildError) as e:
            B.build_plate_cut(plate_req(cuts), plate8)
        assert e.value.args[0] and "Traceback" not in e.value.args[0], key
    # a cut that lies entirely in empty space (inside the bore) removes nothing
    with pytest.raises(B.BuildError, match="did not remove|separate|stick"):
        B.build_plate_cut(plate_req([{"loop": F.circle_cw(4.0, 3.0, 0.2), "depth": None}]), plate8)


def test_not_a_plate(made: Path) -> None:
    with pytest.raises(B.BuildError, match="flat plate"):
        B.build_plate_cut(plate_req([{"loop": F.circle_cw(1.0, 1.0, 0.2), "depth": None}]), made / "sphere.step")


def test_overlapping_cuts_are_fine(plate8: Path, tmp_path: Path) -> None:
    cuts = [{"loop": F.rounded_rect_cw(1.2, 1.2, 2.6, 2.2, 0.125), "depth": None}, {"loop": F.circle_cw(2.0, 1.7, 0.3), "depth": 0.1}]
    build_to(plate_req(cuts), plate8, tmp_path / "o.step")
    assert report_of(tmp_path / "o.step").kind == "plate"


def test_dxf_arc_direction(tmp_path: Path) -> None:
    """A clockwise arc must come out counter-clockwise from its far end: the quarter circle (1,0)->(0,1) about 0,0."""
    from cnc_geometry.dxf import Dxf
    from cnc_geometry.report import ArcSegment, Loop

    d = Dxf()
    seg_cw = ArcSegment(kind="arc", a=(0.0, 1.0), b=(1.0, 0.0), center=(0.0, 0.0), ccw=False)
    d.loop("CUT-THROUGH", Loop(segments=[seg_cw], area=0.0, bbox=(0, 0, 1, 1)))
    e = read_dxf(d.text())[0]
    assert e["type"] == "ARC" and abs(e["50"] - 0) < 1e-6 and abs(e["51"] - 90) < 1e-6 and e["40"] == 1


# ------------------------------------------------------------------------------------ real plates (private)
def free_spots(report: Report, n: int) -> list[tuple[float, float, float]]:
    """(x, y, clearance radius) of n well separated free spots in the plate's report frame."""
    plate = report.plate
    region = loop_poly(plate.outline).buffer(-0.25)
    for h in plate.features.holes:
        region = region.difference(Point(h.center).buffer(h.diameter / 2 + 0.3))
    for c in plate.features.cutouts:
        region = region.difference(loop_poly(c.loop).buffer(0.3))
    for p in plate.features.pockets:
        region = region.difference(loop_poly(p.boundary).buffer(0.3))
    out = []
    for _ in range(n):
        if region.is_empty:
            break
        polys = [g for g in (region.geoms if hasattr(region, "geoms") else [region]) if g.geom_type == "Polygon" and g.area > 0.05]
        if not polys:
            break
        best = max(((polylabel(g, 0.01), g) for g in polys), key=lambda t: t[0].distance(t[1].boundary))
        pt, g = best
        r = pt.distance(g.boundary)
        out.append((pt.x, pt.y, r))
        region = region.difference(Point(pt).buffer(r + 0.3))
    return out


def real_cuts(report: Report) -> list[dict]:
    spots = free_spots(report, 3)
    thick = report.plate.thickness
    cuts = []
    for i, (x, y, r) in enumerate(spots):
        s = min(r * 0.85, 0.6)
        if i == 0 and s > 0.15:
            cuts.append({"loop": F.rounded_rect_cw(x - s, y - s * 0.7, x + s, y + s * 0.7, min(0.1, s * 0.5)), "depth": None})
        elif i == 1 and s > 0.15:
            cuts.append({"loop": F.circle_cw(x, y, s * 0.8), "depth": round(thick * 0.5, 3)})
        elif s > 0.2:
            cuts.append({"loop": F.triangle_cw(x - s, y - s * 0.8, x + s, y - s * 0.8, x, y + s), "depth": None})
    return cuts


REAL_PLATES = ["5090-Elevator-Gearbox-Plate-HolesOnly", "P305_gearbox_plate", "am-4159-quad-gusset"]


@pytest.mark.parametrize("name", REAL_PLATES)
def test_real_plate(name: str, tmp_path: Path) -> None:
    src = REAL / f"{name}.step"
    if not src.exists():
        pytest.skip("private corpus not available")
    rj = REAL_OUT / name / "report.json"
    orig = Report.model_validate_json(rj.read_text()) if rj.exists() else report_of(src)
    cuts = real_cuts(orig)
    assert len(cuts) >= 2, "could not find free spots for hand-made pockets"
    req = plate_req(cuts)
    build_to(req, src, tmp_path / "out.step")
    out = report_of(tmp_path / "out.step")
    nums = verify_plate_cut(orig, out, req, tmp_path / "out.step")
    check_dxf(out)
    (tmp_path / "nums.json").write_text(json.dumps(nums))


def test_engraved_pocket_keeps_its_island(plate8: Path, tmp_path: Path) -> None:
    """Phase 7 text: a blind cut with an uncut island (the counter of an O) comes back as ONE pocket with ONE island."""
    outer = F.rounded_rect_cw(1.0, 1.0, 2.4, 2.2, 0.0625)
    island = F.rounded_rect_cw(1.4, 1.4, 2.0, 1.8, 0.0625)
    req = plate_req([{"loop": outer, "depth": 0.02, "islands": [island]}])
    built = build_to(req, plate8, tmp_path / "out.step")
    out = report_of(tmp_path / "out.step")
    new = [p for p in out.plate.features.pockets if abs(p.depth - 0.02) < 1e-3]
    assert len(new) == 1 and len(new[0].islands) == 1
    want = (outer["area"] - island["area"]) * 0.02
    assert abs(built.cut_volume - want) < 0.01 * want
