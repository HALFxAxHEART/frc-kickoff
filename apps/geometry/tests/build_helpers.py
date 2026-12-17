"""Shared helpers for the build tests (plain module: imported by test_build*.py)."""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

import make_lighten_fixtures as F
from cnc_geometry.analyze import analyze_file
from cnc_geometry.build_request import parse_build_request
from cnc_geometry.occ import read_step, solids_of, volume_in3
from cnc_geometry.report import Report

TUBE_AXES = (np.array([1.0, 0, 0]), np.array([0, 1.0, 0]))


def report_of(path: Path, **kw) -> Report:
    return analyze_file(path, path.name, render=False, **kw).response.report


def plate_req(cuts: list[dict]):
    return parse_build_request(json.dumps({"version": 1, "kind": "plate_cut", "cuts": cuts}))


def tube_req(width: float, height: float, faces: list[dict], wall: float = 0.0625, length: float = 12.0, r: float = 0.125):
    return parse_build_request(json.dumps({"version": 1, "kind": "tube", "width": width, "height": height, "wall": wall, "length": length, "outerRadius": r, "faces": faces}))


def reimport_volume(path: Path) -> tuple[int, float]:
    sols = solids_of(read_step(path))
    return len(sols), sum(volume_in3(s) for s in sols)


def read_dxf(text: str) -> list[dict]:
    """Entities of a DXF (code/value pairs): [{'type', 'layer', codes...}]."""
    lines = text.replace("\r\n", "\n").split("\n")
    pairs = [(lines[i].strip(), lines[i + 1].strip()) for i in range(0, len(lines) - 1, 2)]
    out: list[dict] = []
    in_entities = False
    cur: dict | None = None
    for i, (code, val) in enumerate(pairs):
        if code == "0" and val == "SECTION" and pairs[i + 1] == ("2", "ENTITIES"):
            in_entities = True
            continue
        if code == "0" and val == "ENDSEC":
            in_entities = False
        if not in_entities:
            continue
        if code == "0":
            cur = {"type": val}
            out.append(cur)
        elif cur is not None and code == "8":
            cur["layer"] = val
        elif cur is not None:
            cur[code] = float(val)
    return out


def loop_pts_bbox(loop) -> tuple[float, float, float, float]:
    return tuple(loop.bbox)  # type: ignore[return-value]


def holes_key(holes) -> list[tuple[float, float, float]]:
    return sorted((round(h.center[0], 3), round(h.center[1], 3), round(h.diameter, 3)) for h in holes)
