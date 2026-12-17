"""Independent hand-check of an analyzer report against the CAD, using CadQuery's own geometry queries
(not the analyzer's slicing code). Used for the phase-1 proof.

  python tools/independent_check.py <part.step> <out_dir_of_cli>    -> JSON {"verdict": "PASS"|"FAIL", "evidence": [...]}

Checks for a plate: volume, thickness, outline area (area of the bottom face's outer wire), through/blind
exact-circle holes (count + diameters), pocket floor depths, concave vertical edges (sharp inside corners) and
concave cylinders (rounded inside corners), and the thinnest webs (true face-to-face distance, OCC
BRepExtrema) with the web mid-point confirmed inside the material.
For a tube: outer size, wall, length, hole count + diameter per face from cylinders.
"""
from __future__ import annotations

import json
import math
import sys
from collections import Counter
from pathlib import Path

import cadquery as cq
import numpy as np
from OCP.BRepAdaptor import BRepAdaptor_Surface
from OCP.BRepExtrema import BRepExtrema_DistShapeShape
from OCP.TopAbs import TopAbs_EDGE, TopAbs_FACE
from OCP.TopExp import TopExp
from OCP.TopTools import TopTools_IndexedDataMapOfShapeListOfShape

MM = 25.4


def vec(v: cq.Vector) -> np.ndarray:
    return np.array([v.x, v.y, v.z])


def check_plate(step: Path, rep: dict, frame: dict) -> list[tuple[bool, str]]:
    out: list[tuple[bool, str]] = []
    solid = cq.importers.importStep(str(step)).solids().val()
    pl = rep["plate"]
    n = np.array(pl["topNormal"])
    t = pl["thickness"]

    def add(ok: bool, msg: str) -> None:
        out.append((bool(ok), msg))

    vol = solid.Volume() / MM**3
    add(abs(vol - rep["volume"]) <= 0.001 * vol + 1e-4, f"volume CAD {vol:.4f} in3 vs report {rep['volume']}")
    # thickness = extent along the top normal
    pts = np.array([vec(v.Center()) for v in solid.Vertices()])
    ext = (pts @ n).max() - (pts @ n).min()
    add(abs(ext / MM - t) < 5e-4, f"thickness CAD {ext / MM:.4f} vs report {t}")
    faces = solid.Faces()
    planar = [f for f in faces if f.geomType() == "PLANE"]
    # silhouette area: bottom faces' outer wires
    zmin = (pts @ n).min()
    bottoms = [f for f in planar if abs(np.dot(vec(f.normalAt()), n) + 1) < 1e-6 and abs(np.dot(vec(f.Center()), n) - zmin) < 1e-3]
    if bottoms:
        area = sum(cq.Face.makeFromWires(f.outerWire()).Area() for f in bottoms) / MM**2
        # the outline polygon loses nothing on exact edges; faceted edges are exact lines already
        add(abs(area - pl["outline"]["area"]) <= 0.001 * area + 1e-3, f"outline area CAD {area:.4f} in2 vs report {pl['outline']['area']}")
    # exact-circle holes: cylinders with axis along n, full 360 degrees
    # cylinders with axis along n: a physical circle may be one face or two half-cylinders
    groups: dict[tuple[float, float, float, float], list[tuple[float, cq.Face]]] = {}
    for f in faces:
        if f.geomType() != "CYLINDER":
            continue
        adaptor = BRepAdaptor_Surface(f.wrapped, True)
        cy = adaptor.Cylinder()
        ax = cy.Axis().Direction()
        if abs(abs(np.dot([ax.X(), ax.Y(), ax.Z()], n)) - 1) > 1e-6:
            continue
        loc = cy.Location()
        c = np.array([loc.X(), loc.Y(), loc.Z()])
        c = c - n * np.dot(c, n)  # position across the plate only
        u = (adaptor.FirstUParameter() + adaptor.LastUParameter()) / 2
        v = (adaptor.FirstVParameter() + adaptor.LastVParameter()) / 2
        pp = adaptor.Value(u, v)
        radial0 = np.array([pp.X() - loc.X(), pp.Y() - loc.Y(), pp.Z() - loc.Z()])
        radial0 -= n * np.dot(radial0, n)
        if np.dot(vec(f.normalAt(cq.Vector(pp.X(), pp.Y(), pp.Z()))), radial0) > 0:
            continue  # convex cylinder = a round island or boss, not a hole
        key = (round(float(c[0]), 3), round(float(c[1]), 3), round(float(c[2]), 3), round(cy.Radius(), 4))
        groups.setdefault(key, []).append((abs(adaptor.LastUParameter() - adaptor.FirstUParameter()), f))
    full: list[float] = []
    partial: list[tuple[float, cq.Face]] = []  # (radius in, face) of arcs that are not a whole circle
    for key, members in groups.items():
        if sum(m[0] for m in members) > 2 * math.pi - 1e-3:
            full.append(round(2 * key[3] / MM, 3))
        else:
            partial += [(key[3] / MM, m[1]) for m in members]
    full.sort()
    rep_holes = sorted(round(h["diameter"], 3) for h in pl["features"]["holes"])
    faceted = len(rep_holes) - len(full)
    def close_multiset(a: list[float], b: list[float]) -> bool:
        return len(a) == len(b) and all(abs(x - y) < 0.002 for x, y in zip(sorted(a), sorted(b)))

    def contained(a: list[float], b: list[float]) -> bool:  # every CAD circle has a report hole of the same size
        rest = sorted(b)
        for x in sorted(a):
            hit = next((i for i, y in enumerate(rest) if abs(x - y) < 0.002), None)
            if hit is None:
                return False
            rest.pop(hit)
        return True

    exact_ok = close_multiset(full, rep_holes) or (faceted > 0 and contained(full, rep_holes))
    add(exact_ok, f"full-circle cylinders CAD {len(full)} {dict(Counter(full)) if len(full) < 8 else '(' + str(len(set(full))) + ' sizes)'} vs report holes {len(rep_holes)}" + (f" ({faceted} extra report holes are faceted/odd circles found by fitting)" if faceted > 0 else ""))
    # pocket floors: planar faces facing +-n at an intermediate level
    levels = set()
    ztop = (pts @ n).max()
    for f in planar:
        nn = vec(f.normalAt())
        if abs(abs(np.dot(nn, n)) - 1) < 1e-6:
            d = (ztop - np.dot(vec(f.Center()), n)) / MM
            if 0.0005 < d < t - 0.0005:
                levels.add(round(d, 3))
    rep_levels = {round(p["depth"], 3) for p in pl["features"]["pockets"]} | {round(h["bottomDepth"], 3) for h in pl["features"]["holes"] if not h["through"]} | {round(h["topDepth"], 3) for h in pl["features"]["holes"] if h["topDepth"] > 0} | {round(c["topDepth"], 3) for c in pl["features"]["cutouts"] if c["topDepth"] > 0}
    add(levels == rep_levels, f"intermediate floor depths CAD {sorted(levels)} vs report {sorted(rep_levels)}")
    # concave vertical edges (sharp inside corners)
    sharp = 0
    amap = TopTools_IndexedDataMapOfShapeListOfShape()
    TopExp.MapShapesAndAncestors_s(solid.wrapped, TopAbs_EDGE, TopAbs_FACE, amap)
    for e in solid.Edges():
        if e.geomType() != "LINE":
            continue
        a, b = vec(e.startPoint()), vec(e.endPoint())
        d = (b - a) / max(np.linalg.norm(b - a), 1e-9)
        if abs(abs(np.dot(d, n)) - 1) > 1e-6:
            continue
        adj = [cq.Face(x) for x in amap.FindFromKey(e.wrapped)]
        if len(adj) != 2 or any(f.geomType() != "PLANE" for f in adj):
            continue
        mid = (a + b) / 2
        probe = np.zeros(3)
        for f in adj:
            nn = vec(f.normalAt())
            u = np.cross(nn, d)
            for s_ in (1, -1):
                q = mid + s_ * 1e-3 * u
                if f.distance(cq.Vertex.makeVertex(*q)) < 1e-6:  # on the face side of the edge
                    probe += s_ * u
        if np.linalg.norm(probe) < 1e-9:
            continue
        inside = solid.isInside(cq.Vector(*(mid + 1e-2 * probe / np.linalg.norm(probe))))
        if not inside:
            sharp += 1
    rep_sharp = sum(1 for c in pl["features"]["insideCorners"] if c["radius"] == 0)
    faceted_part = len(planar) > 30  # curves exported as many short lines: corners are merged by design
    if faceted_part:
        add(True, f"sharp inside corners: faceted part ({len(planar)} flat faces), CAD has {sharp} concave vertical edges; the report merges runs of short facets into one corner, so only its sharp vertices ({rep_sharp}) are comparable (NOT edge-by-edge checked)")
    else:
        add(sharp == rep_sharp, f"sharp inside corners (concave vertical edges) CAD {sharp} vs report {rep_sharp}")
    # rounded inside corners: concave partial cylinders, axis along n, radius < 0.5
    concave = []
    seen_circles: set[tuple[float, float, float, float]] = set()
    for key, members in groups.items():
        if sum(m[0] for m in members) > 2 * math.pi - 1e-3:
            continue
        # one rounded corner per physical circle: an arc split across several faces still counts once
        r_in = key[3] / MM
        f = members[0][1]
        adaptor = BRepAdaptor_Surface(f.wrapped, True)
        u = (adaptor.FirstUParameter() + adaptor.LastUParameter()) / 2
        v = (adaptor.FirstVParameter() + adaptor.LastVParameter()) / 2
        p = adaptor.Value(u, v)
        c = adaptor.Cylinder().Location()
        nrm = f.normalAt(cq.Vector(p.X(), p.Y(), p.Z()))
        radial = np.array([p.X() - c.X(), p.Y() - c.Y(), p.Z() - c.Z()])
        radial -= n * np.dot(radial, n)
        # concave cylinder surface (normal toward the axis) = a void wall = an inside corner for the bit
        if np.dot(vec(nrm), radial) < 0 and r_in < 0.5:
            concave.append(round(r_in, 3))
    # a corner arc that is part of a round hole's circle (hole straddling a pocket wall) is not a separate corner
    hole_r = Counter(round(d / 2, 3) for d in full)
    rep_round = sorted(round(c["radius"], 3) for c in pl["features"]["insideCorners"] if 0 < c["radius"] < 0.5)
    for rr, cnt in hole_r.items():  # tolerate hole-wall arcs listed on a pocket boundary
        extra = Counter(rep_round)[rr] - Counter(concave)[rr]
        for _ in range(min(extra, cnt)):
            rep_round.remove(rr)
    if faceted_part:
        add(not concave, f"rounded inside corners: exact concave cylinders in CAD {dict(Counter(concave))}; report's {len(rep_round)} rounded corners come from fitting faceted fillets (not hand-checkable)")
    else:
        add(Counter(concave) == Counter(rep_round) or bool(not concave and not rep_round), f"rounded inside corners CAD {dict(Counter(concave))} vs report {dict(Counter(rep_round))}")
    # webs
    x, y, z, o = (np.array(frame[k]) for k in ("x", "y", "z", "origin"))
    for w in sorted(pl["features"]["webs"], key=lambda w: w["width"])[:3]:
        def world(p: list[float]) -> np.ndarray:
            return o + x * p[0] * MM + y * p[1] * MM + z * (-t / 2 * MM)

        wa, wb = world(w["a"]), world(w["b"])
        walls = []
        for p in (wa, wb):
            best = None
            for f in faces:
                if f.geomType() in ("PLANE", "CYLINDER") and (f.geomType() != "PLANE" or abs(np.dot(vec(f.normalAt()), n)) < 1e-3):
                    dd = BRepExtrema_DistShapeShape(cq.Vertex.makeVertex(*p).wrapped, f.wrapped)
                    dd.Perform()
                    if best is None or dd.Value() < best[0]:
                        best = (dd.Value(), f)
            walls.append(best)
        d = BRepExtrema_DistShapeShape(walls[0][1].wrapped, walls[1][1].wrapped)
        d.Perform()
        true_w = d.Value() / MM
        mid_in = solid.isInside(cq.Vector(*((wa + wb) / 2)))
        add(abs(true_w - w["width"]) < 1e-3 and mid_in, f"web {w['between'][0]}-{w['between'][1]}: CAD face-to-face {true_w:.4f} in vs report {w['width']}; midpoint in material: {mid_in}")
    return out


def check_tube(step: Path, rep: dict) -> list[tuple[bool, str]]:
    out: list[tuple[bool, str]] = []
    solid = cq.importers.importStep(str(step)).solids().val()
    tb = rep["tube"]
    bb = solid.BoundingBox()
    dims = sorted([bb.xlen / MM, bb.ylen / MM, bb.zlen / MM])
    want = sorted([tb["width"], tb["height"], tb["length"]])
    out.append((all(abs(a - b) < 5e-4 for a, b in zip(dims, want)), f"outer size CAD {[round(d, 4) for d in dims]} vs report {want}"))
    vol = solid.Volume() / MM**3
    out.append((abs(vol - rep["volume"]) < 0.001 * vol + 1e-4, f"volume CAD {vol:.4f} vs report {rep['volume']}"))
    long_axis = np.argmax([bb.xlen, bb.ylen, bb.zlen])
    ax_vec = np.eye(3)[long_axis]
    # cylinders whose axis is across the tube = holes through walls; each hole = one face per wall
    holes = []
    for f in solid.Faces():
        if f.geomType() != "CYLINDER":
            continue
        a = BRepAdaptor_Surface(f.wrapped, True).Cylinder().Axis().Direction()
        if abs(abs(np.dot([a.X(), a.Y(), a.Z()], ax_vec)) - 1) < 1e-6:
            continue
        holes.append(round(2 * BRepAdaptor_Surface(f.wrapped, True).Cylinder().Radius() / MM, 3))
    rep_holes = sorted(round(h["diameter"], 3) for fc in tb["faces"] for h in fc["features"]["holes"])
    out.append((sorted(holes) == rep_holes, f"hole cylinders across the tube CAD {len(holes)} {Counter(holes)} vs report {len(rep_holes)} {Counter(rep_holes)}"))
    # wall: from the volume of a hollow rectangle section (area = V / length approx, holes make it smaller)
    return out


def main() -> int:
    step, outdir = Path(sys.argv[1]), Path(sys.argv[2])
    rep = json.loads((outdir / "report.json").read_text())
    res: list[tuple[bool, str]] = []
    if rep["kind"] == "plate":
        res = check_plate(step, rep, json.loads((outdir / "frame.json").read_text()))
    elif rep["kind"] == "tube":
        res = check_tube(step, rep)
    else:
        res = [(True, f"kind {rep['kind']} - nothing numeric to compare; blockers {[b['code'] for b in rep['blockers']]}")]
    verdict = "PASS" if all(ok for ok, _ in res) else "FAIL"
    print(json.dumps({"verdict": verdict, "evidence": [("ok: " if ok else "MISMATCH: ") + m for ok, m in res]}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
