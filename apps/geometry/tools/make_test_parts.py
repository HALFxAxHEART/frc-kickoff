"""Build the deliberately good / bad / odd test parts with CadQuery (nothing here is vendor CAD, so
the generated files are safe to commit). Usage:  python tools/make_test_parts.py <out_dir>

Every part is described in inches; CadQuery works in mm so `I` converts. The EXPECTED table at the bottom
is what tests/test_made_parts.py checks the analyzer against."""
from __future__ import annotations

import sys
from pathlib import Path

import cadquery as cq
from OCP.Interface import Interface_Static

I = 25.4


def box(x: float, y: float, z: float) -> cq.Workplane:
    """Plate lying flat: x by y, z thick, min corner at the origin, top face at z."""
    return cq.Workplane("XY").box(x * I, y * I, z * I, centered=False)


def holes(w: cq.Workplane, pts: list[tuple[float, float]], d: float, depth: float | None = None) -> cq.Workplane:
    """Drill from the top face. depth None = through."""
    top = w.faces(">Z").workplane(origin=(0, 0, w.val().BoundingBox().zmax))
    cyl = top.pushPoints([(x * I, y * I) for x, y in pts]).circle(d * I / 2).extrude(-(depth or 100) * I, combine=False)
    return w.cut(cyl)


def rounded_corners(w: cq.Workplane, r: float) -> cq.Workplane:
    return w.edges("|Z").fillet(r * I)


def cut_rect(w: cq.Workplane, x0: float, y0: float, x1: float, y1: float, depth: float | None, r: float = 0.0, from_top: bool = True) -> cq.Workplane:
    zt = w.val().BoundingBox().zmax
    zb = w.val().BoundingBox().zmin
    h = (depth if depth is not None else 100) * I
    sk = cq.Workplane("XY").workplane(offset=zt if from_top else zb).center((x0 + x1) / 2 * I, (y0 + y1) / 2 * I).rect((x1 - x0) * I, (y1 - y0) * I)
    tool = sk.extrude(-h if from_top else h)
    if r > 0:
        tool = tool.edges("|Z").fillet(r * I)
    return w.cut(tool)


def selftest_plate() -> cq.Workplane:
    """6 x 4 x 0.25, R0.25 corners; holes 0.201 x4 + 0.266; rounded-rect cutout (R0.125); hex 0.5 AF cutout;
    a 0.125 deep pocket (R0.125 corners) with an island; one hole inside the pocket floor."""
    w = rounded_corners(box(6, 4, 0.25), 0.25)
    w = holes(w, [(0.4, 0.4), (5.6, 0.4), (0.4, 3.6), (5.6, 3.6)], 0.201)
    w = holes(w, [(3.0, 0.45)], 0.266)
    w = cut_rect(w, 0.9, 0.9, 2.3, 2.1, None, 0.125)
    hexp = cq.Workplane("XY").workplane(offset=0.25 * I).center(1.6 * I, 3.2 * I).polygon(6, 0.5 / 0.8660254 * I).extrude(-100 * I)
    w = w.cut(hexp)
    pocket = cq.Workplane("XY").workplane(offset=0.25 * I).center(4.0 * I, 2.0 * I).rect(2.4 * I, 2.0 * I).extrude(-0.125 * I).edges("|Z").fillet(0.125 * I)
    island = cq.Workplane("XY").workplane(offset=0.25 * I).center(4.0 * I, 2.0 * I).rect(0.6 * I, 0.5 * I).extrude(-0.125 * I)
    w = w.cut(pocket.cut(island))
    w = holes(w, [(3.4, 1.4)], 0.201, depth=None)  # through the pocket floor
    return w


def side_hole() -> cq.Workplane:
    w = box(4, 3, 0.5)
    tool = cq.Workplane("XZ").workplane(offset=0).center(2 * I, 0.25 * I).circle(0.1 * I).extrude(-3 * I)  # along +Y
    return w.cut(tool)


def fillet_top() -> cq.Workplane:
    return box(4, 3, 0.5).faces(">Z").edges().fillet(0.15 * I)


def chamfer_edge() -> cq.Workplane:
    return box(4, 3, 0.25).faces(">Z").edges("|X").chamfer(0.08 * I)


def pocket_corner(r: float) -> cq.Workplane:
    w = box(4, 3, 0.25)
    return cut_rect(w, 1.0, 0.8, 3.0, 2.2, 0.125, r)


def thin_rib() -> cq.Workplane:
    w = box(5, 3, 0.25)
    w = cut_rect(w, 0.5, 0.5, 2.0, 2.5, None, 0.125)
    w = cut_rect(w, 2.08, 0.5, 3.58, 2.5, None, 0.125)  # 0.08 in rib between the two cutouts
    return w


def odd_holes() -> cq.Workplane:
    w = box(5, 2, 0.25)
    return holes(w, [(0.7, 1.0)], 0.19) if False else _odd(w)


def _odd(w: cq.Workplane) -> cq.Workplane:
    for x, d in ((0.8, 0.19), (1.9, 0.149), (3.0, 0.25), (4.1, 0.1)):
        w = holes(w, [(x, 1.0)], d)
    return w


def too_big() -> cq.Workplane:
    return holes(box(50, 30, 0.25), [(1, 1), (49, 29)], 0.201)


def two_sided() -> cq.Workplane:
    w = box(5, 3, 0.5)
    w = cut_rect(w, 0.5, 0.5, 2.0, 2.5, 0.2, 0.125, from_top=True)
    w = cut_rect(w, 3.0, 0.5, 4.5, 2.5, 0.2, 0.125, from_top=False)
    return w


def bottom_only_pocket() -> cq.Workplane:
    """Pocket only on the underside: still a plate (flip it over)."""
    return cut_rect(box(4, 3, 0.5), 1.0, 0.8, 3.0, 2.2, 0.2, 0.125, from_top=False)


def two_bodies() -> cq.Workplane:
    return box(2, 2, 0.25).add(box(2, 2, 0.25).translate((3 * I, 0, 0))).combine(glue=True) if False else cq.Workplane("XY").add(box(2, 2, 0.25).val()).add(box(2, 2, 0.25).translate((3 * I, 0, 0)).val())


def tube(w_in: float, h_in: float, wall: float, length: float, outer_r: float = 0.0625) -> cq.Workplane:
    """Tube along X; width (w_in) is the Y size, height (h_in) the Z size."""
    outer = cq.Workplane("YZ").rect(w_in * I, h_in * I).extrude(length * I)
    inner = cq.Workplane("YZ").rect((w_in - 2 * wall) * I, (h_in - 2 * wall) * I).extrude(length * I)
    if outer_r > 0:
        outer = outer.edges("|X").fillet(outer_r * I)
        inner = inner.edges("|X").fillet(max(outer_r - wall, 0.01) * I)
    return outer.cut(inner)  # centred on the X axis: y in +-w/2, z in +-h/2


def cyl(x: float, y: float, z: float, axis: tuple[float, float, float], d: float, length: float = 6.0) -> cq.Workplane:
    """A cutting cylinder centred on (x, y, z) inches, `length` long, along `axis`."""
    ax = cq.Vector(*axis).normalized()
    start = cq.Vector(x * I, y * I, z * I) - ax * (length / 2 * I)
    return cq.Workplane("XY").add(cq.Solid.makeCylinder(d * I / 2, length * I, start, ax))


def tube_2x1_holes() -> cq.Workplane:
    t = tube(2, 1, 0.0625, 12)
    for x in (0.5, 6.0, 11.5):  # 0.201 holes through BOTH 2 in faces (top and bottom), on the 1/2 grid
        t = t.cut(cyl(x, 0, 0, (0, 0, 1), 0.201))
    # one 0.266 hole through both 1 in faces (front and back)
    return t.cut(cyl(6.0, 0, 0, (0, 1, 0), 0.266, 4.0))


def tube_1x1() -> cq.Workplane:
    t = tube(1, 1, 0.0625, 8)
    t = t.cut(cyl(1.0, 0, 0, (0, 0, 1), 0.201))
    return t.cut(cyl(7.0, 0, 0, (0, 0, 1), 0.201))


def tube_angled_end() -> cq.Workplane:
    t = tube(2, 1, 0.0625, 12)
    cutter = cq.Workplane("XY").box(3 * I, 6 * I, 6 * I).translate((-1.5 * I + 0.0, 0, 0)).rotate((0, 0, 0), (0, 0, 1), 30).translate((1.0 * I, 0, 0))
    return t.cut(cutter)


def pocket_island() -> cq.Workplane:
    w = box(5, 4, 0.25)
    pocket = cq.Workplane("XY").workplane(offset=0.25 * I).center(2.5 * I, 2.0 * I).rect(3.5 * I, 2.6 * I).extrude(-0.125 * I).edges("|Z").fillet(0.125 * I)
    island = cq.Workplane("XY").workplane(offset=0.25 * I).center(2.5 * I, 2.0 * I).circle(0.6 * I).extrude(-0.125 * I)
    return w.cut(pocket.cut(island))


def hex_bore() -> cq.Workplane:
    w = box(2, 2, 0.25)
    hexp = cq.Workplane("XY").workplane(offset=0.25 * I).center(1 * I, 1 * I).polygon(6, 0.5 / 0.8660254 * I).extrude(-1 * I)
    return w.cut(hexp)


def polycarb() -> cq.Workplane:
    w = rounded_corners(box(6, 3, 0.0625), 0.25)
    return holes(w, [(0.5, 0.5), (5.5, 2.5)], 0.201)


def rabbet() -> cq.Workplane:
    """A step along one edge (a pocket that opens to the outline)."""
    w = box(4, 3, 0.25)
    return cut_rect(w, -0.1, -0.1, 4.1, 0.6, 0.125)


def counterbore() -> cq.Workplane:
    w = box(3, 2, 0.25)
    cb = cq.Workplane("XY").workplane(offset=0.25 * I).center(1.0 * I, 1.0 * I).circle(0.25 * I).extrude(-0.1 * I)
    thru = cq.Workplane("XY").workplane(offset=0.25 * I).center(1.0 * I, 1.0 * I).circle(0.1 * I).extrude(-1 * I)
    blind = cq.Workplane("XY").workplane(offset=0.25 * I).center(2.2 * I, 1.0 * I).circle(0.15 * I).extrude(-0.12 * I)
    return w.cut(cb).cut(thru).cut(blind)


def stepped_pocket() -> cq.Workplane:
    w = box(5, 4, 0.375)
    w = cut_rect(w, 0.8, 0.8, 4.2, 3.2, 0.1, 0.125)
    return cut_rect(w, 1.5, 1.5, 3.5, 2.5, 0.25, 0.125)


def tslot_undercut() -> cq.Workplane:
    w = box(4, 3, 0.5)
    w = cut_rect(w, 1.5, 0.5, 2.0, 2.5, 0.35, 0.0)
    inner = cq.Workplane("XY").workplane(offset=0.30 * I).center(1.75 * I, 1.5 * I).rect(1.2 * I, 1.0 * I).extrude(-0.15 * I)
    return w.cut(inner)


def rotated_plate() -> cq.Workplane:
    """The self-test style plate turned 37 degrees in the XY plane and lifted in the XZ plane."""
    return holes(rounded_corners(box(6, 3, 0.25), 0.25), [(0.5, 0.5), (5.5, 2.5)], 0.201).rotate((0, 0, 0), (0, 0, 1), 37)


def vertical_plate() -> cq.Workplane:
    """A plate standing on edge (normal along Y)."""
    return holes(box(5, 3, 0.25), [(1, 1.5), (4, 1.5)], 0.201).rotate((0, 0, 0), (1, 0, 0), 90).rotate((0, 0, 0), (0, 0, 1), 20)


def slot_plate() -> cq.Workplane:
    w = box(5, 2, 0.25)
    slot = cq.Workplane("XY").workplane(offset=0.25 * I).center(2.5 * I, 1.0 * I).slot2D(2.0 * I, 0.3 * I).extrude(-1 * I)
    return w.cut(slot)


def faceted_fillet() -> cq.Workplane:
    """A cutout whose R0.25 corners are polylines of 8 short lines (like tessellated CAD exports), plus a sharp
    0.5 in square cutout."""
    import math

    x0, y0, x1, y1, r = 1.0, 0.8, 4.0, 2.2, 0.25
    pts: list[tuple[float, float]] = []
    for cx, cy, a0 in ((x1 - r, y0 + r, -90), (x1 - r, y1 - r, 0), (x0 + r, y1 - r, 90), (x0 + r, y0 + r, 180)):
        for k in range(9):
            a = math.radians(a0 + 90 * k / 8)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    cut = cq.Workplane("XY").workplane(offset=0.25 * I).polyline([(x * I, y * I) for x, y in pts]).close().extrude(-1 * I)
    w = box(5, 3, 0.25).cut(cut)
    return cut_rect(w, 4.3, 0.3, 4.8, 0.8, None, 0.0)


def tube_countersunk() -> cq.Workplane:
    """2x1x1/8 tube with a countersunk hole in the top wall (cone opening to 0.44 dia)."""
    t = tube(2, 1, 0.125, 8)
    cone = cq.Workplane("XY").workplane(offset=0.5 * I - 0.125 * I).circle(0.1 * I).workplane(offset=0.125 * I).circle(0.22 * I).loft().translate((4 * I, 0, 0))
    return t.cut(cone)


def tube_angled_hole() -> cq.Workplane:
    """A 0.2 hole drilled at 30 degrees through the top wall."""
    ang = cq.Workplane("XY").circle(0.1 * I).extrude(3 * I, both=True).rotate((0, 0, 0), (1, 0, 0), 30).translate((4 * I, 0, 0))
    return tube(2, 1, 0.125, 8).cut(ang)


def tube_blind_hole() -> cq.Workplane:
    """A 0.2 hole drilled only halfway into the top wall of a 1/8 wall tube (blind, not through)."""
    return tube(2, 1, 0.125, 8).cut(cyl(4.0, 0, 0.5 + 0.1, (0, 0, 1), 0.2, 0.2 + 0.0625 * 2).translate((0, 0, -0.0 * I)))


def tube_short() -> cq.Workplane:
    """2x1x1/16 tube only 3 in long (length < 2 x width)."""
    return tube(2, 1, 0.0625, 3).cut(cyl(1.5, 0, 0, (0, 0, 1), 0.201))


def block_with_bore() -> cq.Workplane:
    """1 x 1 x 0.5 block with a 0.9 bore: the side faces are bigger than the top."""
    return box(1, 1, 0.5).cut(cq.Workplane("XY").circle(0.45 * I).extrude(1 * I).translate((0.5 * I, 0.5 * I, -0.25 * I)))


def dodecagon() -> cq.Workplane:
    dg = cq.Workplane("XY").polygon(12, 1.0 * I).extrude(1 * I).translate((1.5 * I, 1.5 * I, -0.25 * I))
    return box(3, 3, 0.25).cut(dg)


def dogbone() -> cq.Workplane:
    sq = cq.Workplane("XY").rect(1 * I, 1 * I).extrude(0.25 * I)
    for sx in (-1, 1):
        for sy in (-1, 1):
            sq = sq.union(cq.Workplane("XY").circle(0.07 * I).extrude(0.25 * I).translate((sx * (0.5 - 0.0495) * I, sy * (0.5 - 0.0495) * I, 0)))
    return box(3, 3, 0.25).cut(sq.translate((1.5 * I, 1.5 * I, 0)))


def pocket_straddle_island() -> cq.Workplane:
    """Round island in a pocket, and a through hole straddling the pocket wall."""
    p = box(5, 4, 0.25)
    pk = cq.Workplane("XY").rect(2 * I, 2 * I).extrude(0.125 * I).translate((2.5 * I, 2 * I, 0.125 * I))
    isl = cq.Workplane("XY").circle(0.3 * I).extrude(0.125 * I).translate((2.5 * I, 2 * I, 0.125 * I))
    p = p.cut(pk.cut(isl))
    return p.cut(cq.Workplane("XY").circle(0.15 * I).extrude(0.25 * I).translate((3.5 * I, 2 * I, 0)))


def sphere() -> cq.Workplane:
    return cq.Workplane("XY").sphere(1.0 * I)


def many_holes() -> cq.Workplane:
    w = box(24, 12, 0.25)
    pts = [(0.75 + 0.75 * i, 0.75 + 0.75 * j) for i in range(30) for j in range(15)][:300]
    return holes(w, [(x, y) for x, y in pts if x < 23.5 and y < 11.5], 0.201)


def tube_end_hole() -> cq.Workplane:
    t = tube(2, 1, 0.0625, 12)
    # a 1/8 in hole drilled into the end face, into the wall, along the tube
    return t.cut(cyl(0.5, 0.0, 0.469, (1, 0, 0), 0.05, 1.0))


PARTS = {
    "selftest-plate": selftest_plate,
    "side-hole": side_hole,
    "fillet-top": fillet_top,
    "chamfer-edge": chamfer_edge,
    "pocket-corner-0p05": lambda: pocket_corner(0.05),
    "pocket-corner-0p10": lambda: pocket_corner(0.10),
    "thin-rib-0p08": thin_rib,
    "odd-holes": odd_holes,
    "too-big-50x30": too_big,
    "two-sided": two_sided,
    "bottom-only-pocket": bottom_only_pocket,
    "two-bodies": two_bodies,
    "tube-2x1-holes": tube_2x1_holes,
    "tube-1x1": tube_1x1,
    "tube-angled-end": tube_angled_end,
    "tube-end-hole": tube_end_hole,
    "pocket-island": pocket_island,
    "hex-bore-0p5": hex_bore,
    "polycarb-1-16": polycarb,
    "rabbet": rabbet,
    "counterbore": counterbore,
    "stepped-pocket": stepped_pocket,
    "tslot-undercut": tslot_undercut,
    "rotated-plate": rotated_plate,
    "vertical-plate": vertical_plate,
    "slot": slot_plate,
    "many-holes-300": many_holes,
    "sphere": sphere,
    "tube-countersunk": tube_countersunk,
    "tube-angled-hole": tube_angled_hole,
    "tube-short-L3": tube_short,
    "tube-blind-hole": tube_blind_hole,
    "block-bore-0p9": block_with_bore,
    "dodecagon": dodecagon,
    "dogbone": dogbone,
    "pocket-straddle-island": pocket_straddle_island,
    "faceted-fillet": faceted_fillet,
}


def export(w: cq.Workplane, path: Path, units: str = "MM") -> None:
    Interface_Static.SetCVal_s("write.step.unit", units)
    cq.exporters.export(w, str(path))
    Interface_Static.SetCVal_s("write.step.unit", "MM")


def main(out: Path) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, fn in PARTS.items():
        export(fn(), out / f"{name}.step")
    # the same plate in inch units and in mm units: the analyzer must give the same answer
    export(selftest_plate(), out / "units-inch.step", "IN")
    export(selftest_plate(), out / "units-mm.step", "MM")
    (out / "garbage.step").write_text("this is not a STEP file\n" * 20)
    (out / "empty.step").write_bytes(b"")
    (out / "truncated.step").write_bytes((out / "selftest-plate.step").read_bytes()[:1500])
    print(f"wrote {len(PARTS) + 5} files to {out}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "corpus-made"))
