"""Write the BuildRequest fixtures (packages/shared/src/cnc/lighten/fixtures/*.json). Usage: python tools/make_lighten_fixtures.py
Plain Python, no CAD: the loops are computed by hand. The JSON is committed; bun test and pytest both read it."""
from __future__ import annotations

import copy
import json
import math
from pathlib import Path

OUT = Path(__file__).resolve().parents[3] / "packages/shared/src/cnc/lighten/fixtures"
R = 4  # decimals, like the analyzer


def p(x: float, y: float) -> list[float]:
    return [round(x, R) + 0.0, round(y, R) + 0.0]


def line(a, b):
    return {"kind": "line", "a": a, "b": b}


def arc(a, b, c, ccw):
    return {"kind": "arc", "a": a, "b": b, "center": c, "ccw": ccw}


def finish(segs):
    xs = [q for s in segs for q in (s["a"][0], s["b"][0])]
    ys = [q for s in segs for q in (s["a"][1], s["b"][1])]
    # bbox/area of the fixture loops are approximate on purpose for arcs: the worker ignores both
    return {"segments": segs, "area": 0.0, "bbox": [min(xs), min(ys), max(xs), max(ys)]}


def rounded_rect_cw(x0, y0, x1, y1, r):
    """Pocket boundary: material on the left, so the void runs CLOCKWISE."""
    segs = [
        line(p(x0, y0 + r), p(x0, y1 - r)),
        arc(p(x0, y1 - r), p(x0 + r, y1), p(x0 + r, y1 - r), False),
        line(p(x0 + r, y1), p(x1 - r, y1)),
        arc(p(x1 - r, y1), p(x1, y1 - r), p(x1 - r, y1 - r), False),
        line(p(x1, y1 - r), p(x1, y0 + r)),
        arc(p(x1, y0 + r), p(x1 - r, y0), p(x1 - r, y0 + r), False),
        line(p(x1 - r, y0), p(x0 + r, y0)),
        arc(p(x0 + r, y0), p(x0, y0 + r), p(x0 + r, y0 + r), False),
    ]
    out = finish(segs)
    out["area"] = round((x1 - x0) * (y1 - y0) - (4 - math.pi) * r * r, R)
    return out


def rounded_rect_ccw(x0, y0, x1, y1, r):
    segs = [
        line(p(x0 + r, y0), p(x1 - r, y0)),
        arc(p(x1 - r, y0), p(x1, y0 + r), p(x1 - r, y0 + r), True),
        line(p(x1, y0 + r), p(x1, y1 - r)),
        arc(p(x1, y1 - r), p(x1 - r, y1), p(x1 - r, y1 - r), True),
        line(p(x1 - r, y1), p(x0 + r, y1)),
        arc(p(x0 + r, y1), p(x0, y1 - r), p(x0 + r, y1 - r), True),
        line(p(x0, y1 - r), p(x0, y0 + r)),
        arc(p(x0, y0 + r), p(x0 + r, y0), p(x0 + r, y0 + r), True),
    ]
    out = finish(segs)
    out["area"] = round((x1 - x0) * (y1 - y0) - (4 - math.pi) * r * r, R)
    return out


def slot_ccw(ax, ay, bx, by, w):
    """Obround: end-arc centres a and b, full width w, counter-clockwise (a loop in a tube face)."""
    ang = math.atan2(by - ay, bx - ax)
    nx, ny = -math.sin(ang) * w / 2, math.cos(ang) * w / 2
    a_r, a_l = p(ax - nx, ay - ny), p(ax + nx, ay + ny)
    b_r, b_l = p(bx - nx, by - ny), p(bx + nx, by + ny)
    segs = [
        line(a_r, b_r),
        arc(b_r, b_l, p(bx, by), True),
        line(b_l, a_l),
        arc(a_l, a_r, p(ax, ay), True),
    ]
    out = finish(segs)
    out["area"] = round(math.dist((ax, ay), (bx, by)) * w + math.pi * (w / 2) ** 2, R)
    out["bbox"] = [round(min(ax, bx) - w / 2, R), round(min(ay, by) - w / 2, R), round(max(ax, bx) + w / 2, R), round(max(ay, by) + w / 2, R)]
    return out


def circle_cw(cx, cy, r):
    """Round pocket as two half arcs, clockwise."""
    a, b = p(cx - r, cy), p(cx + r, cy)
    out = finish([arc(a, b, p(cx, cy), False), arc(b, a, p(cx, cy), False)])
    out["bbox"] = [round(cx - r, R), round(cy - r, R), round(cx + r, R), round(cy + r, R)]
    out["area"] = round(math.pi * r * r, R)
    return out


def triangle_cw(x0, y0, x1, y1, x2, y2):
    out = finish([line(p(x0, y0), p(x1, y1)), line(p(x1, y1), p(x2, y2)), line(p(x2, y2), p(x0, y0))])
    out["area"] = round(abs((x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)) / 2, R)
    return out


def write(name: str, data) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(data, indent=2) + "\n")


def main() -> None:
    plate = {
        "version": 1,
        "kind": "plate_cut",
        "cuts": [
            {"loop": rounded_rect_cw(1.0, 1.0, 2.5, 2.0, 0.125), "depth": None},
            {"loop": circle_cw(4.0, 1.5, 0.4), "depth": 0.125},
            {"loop": triangle_cw(1.2, 3.0, 2.8, 3.0, 2.0, 3.8), "depth": None},
        ],
    }
    write("plate-cut-two-pockets.json", plate)

    tube = {
        "version": 1,
        "kind": "tube",
        "width": 2.0,
        "height": 1.0,
        "wall": 0.0625,
        "length": 12.0,
        "outerRadius": 0.125,
        "faces": [
            {"face": "top", "holes": [{"center": p(1.5, 0.5), "diameter": 0.201}, {"center": p(3.0, 1.5), "diameter": 0.5}], "loops": [slot_ccw(5.0, 1.0, 7.0, 1.0, 0.5)]},
            {"face": "bottom", "holes": [{"center": p(2.5, 1.2), "diameter": 0.375}], "loops": []},
            {"face": "front", "holes": [], "loops": [slot_ccw(1.0, 0.3, 2.0, 0.3, 0.25)]},
            {"face": "back", "holes": [{"center": p(8.0, 0.7), "diameter": 0.25}], "loops": []},
        ],
    }
    write("tube-2x1-four-faces.json", tube)

    def bad(name: str, base, fn) -> None:
        d = copy.deepcopy(base)
        fn(d)
        write(name, d)

    bad("bad-no-cuts.json", plate, lambda d: d.update(cuts=[]))
    bad("bad-depth-zero.json", plate, lambda d: d["cuts"][1].update(depth=0))
    bad("bad-depth-negative.json", plate, lambda d: d["cuts"][1].update(depth=-0.1))
    bad("bad-version.json", plate, lambda d: d.update(version=2))
    bad("bad-unknown-kind.json", plate, lambda d: d.update(kind="mill_everything"))
    bad("bad-arc-no-center.json", plate, lambda d: d["cuts"][0]["loop"]["segments"][1].pop("center"))
    bad("bad-segment-kind.json", plate, lambda d: d["cuts"][0]["loop"]["segments"][0].update(kind="spline"))
    bad("bad-tube-face-name.json", tube, lambda d: d["faces"][0].update(face="left"))
    bad("bad-tube-hole-diameter.json", tube, lambda d: d["faces"][0]["holes"][0].update(diameter=-0.2))
    bad("bad-tube-wall-zero.json", tube, lambda d: d.update(wall=0))
    bad("bad-tube-five-faces.json", tube, lambda d: d.update(faces=d["faces"] + [d["faces"][0]]))


if __name__ == "__main__":
    main()
