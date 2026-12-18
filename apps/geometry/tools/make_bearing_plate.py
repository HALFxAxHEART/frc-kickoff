"""Bearing plate for the CAM sweep (same numbers as lighten/testPlates.ts mkPlate("bearing")).
python tools/make_bearing_plate.py out.step"""
from __future__ import annotations

import math
import sys
from pathlib import Path

import make_test_parts as m


def main(out: Path) -> None:
    w = m.holes(m.box(8, 8, 0.125), [(4, 4)], 1.125)
    pts = [(4 + 1.5 * math.cos(i * math.pi / 3 + 0.3), 4 + 1.5 * math.sin(i * math.pi / 3 + 0.3)) for i in range(6)]
    pts += [(0.75, 0.75), (7.25, 0.75), (0.75, 7.25), (7.25, 7.25)]
    m.export(m.holes(w, pts, 0.201), out)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
