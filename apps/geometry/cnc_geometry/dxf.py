"""A tiny DXF R12 (AC1009) writer for the plate top view: lines, arcs, circles on named layers. No dependencies.

R12 on purpose: every CAD / CAM tool reads it, and the format is simple enough to write by hand and read back in
a test. Units are inches ($INSUNITS is not part of R12, the file says so in a comment on the first line: group 999).
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

from .report import ArcSegment, Loop, Plate

LAYER_CUT = "CUT-THROUGH"


@dataclass
class Dxf:
    layers: dict[str, int] = field(default_factory=dict)  # name -> AutoCAD colour index
    entities: list[str] = field(default_factory=list)

    def _layer(self, name: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9_$-][A-Za-z0-9_.$-]*", name):
            raise ValueError(f"bad DXF layer name {name!r}")
        self.layers.setdefault(name, 1 if name == LAYER_CUT else 5)
        return name

    @staticmethod
    def _n(v: float) -> str:
        return f"{v:.6f}".rstrip("0").rstrip(".") if v != 0 else "0"

    def line(self, layer: str, a: tuple[float, float], b: tuple[float, float]) -> None:
        n = self._n
        self.entities += ["0", "LINE", "8", self._layer(layer), "10", n(a[0]), "20", n(a[1]), "30", "0", "11", n(b[0]), "21", n(b[1]), "31", "0"]

    def circle(self, layer: str, c: tuple[float, float], r: float) -> None:
        n = self._n
        self.entities += ["0", "CIRCLE", "8", self._layer(layer), "10", n(c[0]), "20", n(c[1]), "30", "0", "40", n(r)]

    def arc(self, layer: str, c: tuple[float, float], r: float, a0_deg: float, a1_deg: float) -> None:
        """Counter-clockwise from a0 to a1 (DXF's only direction)."""
        n = self._n
        self.entities += ["0", "ARC", "8", self._layer(layer), "10", n(c[0]), "20", n(c[1]), "30", "0", "40", n(r), "50", n(a0_deg % 360), "51", n(a1_deg % 360)]

    def loop(self, layer: str, lp: Loop) -> None:
        for s in lp.segments:
            if isinstance(s, ArcSegment):
                r = (math.dist(s.center, s.a) + math.dist(s.center, s.b)) / 2
                ang_a = math.degrees(math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]))
                ang_b = math.degrees(math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]))
                if s.ccw:
                    self.arc(layer, s.center, r, ang_a, ang_b)
                else:
                    self.arc(layer, s.center, r, ang_b, ang_a)
            else:
                self.line(layer, s.a, s.b)

    def text(self) -> str:
        out = ["999", "FRC Kickoff CNC lightening: plate top view, inches", "0", "SECTION", "2", "HEADER", "9", "$ACADVER", "1", "AC1009", "0", "ENDSEC"]
        out += ["0", "SECTION", "2", "TABLES", "0", "TABLE", "2", "LAYER", "70", str(len(self.layers) + 1)]
        for name, colour in [("0", 7), *self.layers.items()]:
            out += ["0", "LAYER", "2", name, "70", "0", "62", str(colour), "6", "CONTINUOUS"]
        out += ["0", "ENDTAB", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES", *self.entities, "0", "ENDSEC", "0", "EOF"]
        return "\r\n".join(out) + "\r\n"


def depth_layer(depth: float) -> str:
    return "POCKET-" + (f"{depth:.4f}".rstrip("0").rstrip("."))


def plate_dxf(plate: Plate) -> str:
    """Top view of a plate in its own frame: outline, through holes and cutouts on CUT-THROUGH; blind pocket
    boundaries (and their islands) and blind round holes on POCKET-<depth>."""
    d = Dxf()
    d.loop(LAYER_CUT, plate.outline)
    f = plate.features
    for h in f.holes:
        d.circle(LAYER_CUT if h.through else depth_layer(h.bottomDepth), h.center, h.diameter / 2)
    for c in f.cutouts:
        d.loop(LAYER_CUT, c.loop)
    for p in f.pockets:
        layer = depth_layer(p.depth)
        d.loop(layer, p.boundary)
        for isl in p.islands:
            d.loop(layer, isl)
    return d.text()
