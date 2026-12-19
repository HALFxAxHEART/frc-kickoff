"""Measure the WCP tube plug STEP files (phase 8) and write the one data file the app uses.

    .venv/bin/python tools/measure_plugs.py [--write] [step_dir]

Prints the measurements as JSON; with --write it replaces packages/shared/src/cnc/lighten/plugHoles.json (read by plugData.ts).
Units: the STEP files are millimetres; everything written is inches. The plug frame: y is the insertion axis, the plug's
outer face is y = -0.375 (the plug is 0.75 deep), x runs across the tube's wide side, z across the narrow side.
What is measured, per aluminium plug: the body size, the side-hole positions (tapped #10-32 holes through the plug's side
walls) across each face and along y. The tube size and wall each plug is for come from the WCP catalogue title (CATALOGUE below);
the body size is checked against it (body = tube - 2 x wall - 0.015 clearance, within 0.01 in) so a wrong table entry fails loudly.
The plastic sleeves are measured too (body size, and that they have no holes).
"""
import json
import sys
from pathlib import Path

import cadquery as cq

IN = 25.4
DEFAULT_DIR = "/workspace/frc-parts-library/vendor/wcp/tube-plugs/"
OUT = Path(__file__).resolve().parents[3] / "packages/shared/src/cnc/lighten/plugHoles.json"
# part, tube width, tube height, wall (from the catalogue title, e.g. '2"x1"x.125" Aluminum Tube Plug (#10-32 Tapped)')
CATALOGUE = [
    ("WCP-0373", 2, 2, 0.125), ("WCP-0374", 2, 1, 0.125), ("WCP-0375", 1.5, 1.5, 0.125),
    ("WCP-2064", 1, 1, 0.125), ("WCP-2065", 1, 1, 0.093), ("WCP-2066", 1, 1, 0.062),
    ("WCP-2070", 1.5, 1.5, 0.125), ("WCP-2071", 1.5, 1.5, 0.062),
    ("WCP-2107", 2, 2, 0.125), ("WCP-2108", 2, 2, 0.093), ("WCP-2109", 2, 2, 0.062),
]
SLEEVES = ["WCP-0377", "WCP-0378", "WCP-0379", "WCP-0380", "WCP-0381", "WCP-0382", "WCP-0383"]
TAP_DIA = 0.159


def r3(v: float) -> float:
    return round(v + 0.0, 3) + 0.0


def load(step_dir: str, part: str):
    shape = cq.importers.importStep(f"{step_dir}{part}.step")
    return shape, shape.val().BoundingBox()


def side_holes(shape):
    """{(axis, other-coordinates): y} for every tapped hole whose axis is perpendicular to the insertion axis."""
    found = {}
    for fc in shape.faces().vals():
        if fc.geomType() != "CYLINDER":
            continue
        cy = fc._geomAdaptor().Cylinder()
        if abs(cy.Radius() * 2 / IN - TAP_DIA) > 0.002:
            continue
        ax = cy.Axis().Direction()
        a = (round(abs(ax.X())), round(abs(ax.Y())), round(abs(ax.Z())))
        loc = cy.Axis().Location()
        if a == (0, 0, 1):  # through the walls facing +-z: the holes are spread along x
            found[("z", r3(loc.X() / IN))] = r3(loc.Y() / IN)
        elif a == (1, 0, 0):  # through the walls facing +-x: spread along z
            found[("x", r3(loc.Z() / IN))] = r3(loc.Y() / IN)
    return found


def measure_all(step_dir: str = DEFAULT_DIR) -> dict:
    parts = []
    for part, tw, th, wall in CATALOGUE:
        shape, bb = load(step_dir, part)
        bx, by, bz = bb.xlen / IN, bb.ylen / IN, bb.zlen / IN
        for got, want, what in ((bx, tw - 2 * wall - 0.015, "x"), (bz, th - 2 * wall - 0.015, "z")):
            if abs(got - want) > 0.01:
                raise SystemExit(f"{part}: body {what} is {got:.4f} in but a {tw}x{th} tube with {wall} wall needs about {want:.4f}")
        holes = side_holes(shape)
        wide = sorted(c for (axis, c) in holes if axis == "z")
        narrow = sorted(c for (axis, c) in holes if axis == "x")
        ys = sorted(set(holes.values()))
        if len(ys) != 1:
            raise SystemExit(f"{part}: side holes at several depths {ys}")
        # y of the hole measured from the plug's outer face (y = -depth/2)
        from_outer = r3(ys[0] + by / 2)
        parts.append({
            "part": part, "tube": {"width": tw, "height": th}, "wall": wall,
            "body": {"x": r3(bx), "y": r3(by), "z": r3(bz)},
            "wideFace": wide, "narrowFace": narrow, "holeFromOuterFace": from_outer,
            "source": f"frc-parts-library/vendor/wcp/tube-plugs/{part}.step",
        })
    sleeves = []
    for part in SLEEVES:
        shape, bb = load(step_dir, part)
        sleeves.append({"part": part, "body": {"x": r3(bb.xlen / IN), "y": r3(bb.ylen / IN), "z": r3(bb.zlen / IN)}, "holes": len(side_holes(shape)), "source": f"frc-parts-library/vendor/wcp/tube-plugs/{part}.step"})
    return {"units": "inches", "tapDiameter": TAP_DIA, "generatedBy": "apps/geometry/tools/measure_plugs.py --write", "parts": parts, "sleeves": sleeves}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    data = measure_all(args[0] if args else DEFAULT_DIR)
    text = json.dumps(data, indent=1) + "\n"
    if "--write" in sys.argv:
        OUT.write_text(text)
        print(f"wrote {OUT}")
    else:
        print(text)
