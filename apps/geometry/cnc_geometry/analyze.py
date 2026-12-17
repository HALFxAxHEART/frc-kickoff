"""STEP file -> AnalyzeResponse. Facts only: the TypeScript rules decide what is acceptable."""
from __future__ import annotations

import base64
import hashlib
import time
import traceback
from dataclasses import dataclass
from pathlib import Path
from typing import Callable

import numpy as np
from OCP.TopAbs import TopAbs_FACE, TopAbs_SHELL
from OCP.TopoDS import TopoDS_Shape

from . import analyzer_version
from .errors import AnalysisError
from .occ import MM, bbox_mm, explore, face_info, faces_of, read_step, solids_of, volume_in3
from .plate import PlateResult, analyze_plate
from .report import AnalyzeResponse, Blocker, Renders, Report, Source
from .responses import ZERO_SIZE, source_info as _source, unreadable
from .tube import TubeResult, try_tube

@dataclass
class Outcome:
    response: AnalyzeResponse
    plate: PlateResult | None = None
    tube: TubeResult | None = None
    shape: TopoDS_Shape | None = None


def analyze_file(
    path: Path,
    filename: str,
    render: bool = True,
    on_report: Callable[[AnalyzeResponse], None] | None = None,
    tube_axes: tuple[np.ndarray, np.ndarray] | None = None,
) -> Outcome:
    """`on_report` is called with the finished report (renders null) BEFORE rendering starts, so a caller can
    save it: a render that runs out of memory must not lose the analysis.
    `tube_axes` is for the build child only (see try_tube): it reads a tube we generated in its design frame."""
    started = time.monotonic()
    try:
        return _analyze(path, filename, started, render, on_report, tube_axes)
    except AnalysisError as e:
        return Outcome(unreadable(path, filename, str(e), started))
    except MemoryError:
        return Outcome(unreadable(path, filename, "This file is too complex to analyse with the memory available.", started))
    except Exception as e:  # unexpected geometry failure: report it, don't crash the service
        traceback.print_exc()
        return Outcome(unreadable(path, filename, f"The analyzer could not make sense of this file ({type(e).__name__}).", started))


def _analyze(path: Path, filename: str, started: float, render: bool, on_report: Callable[[AnalyzeResponse], None] | None, tube_axes: tuple[np.ndarray, np.ndarray] | None = None) -> Outcome:
    shape = read_step(path)
    solids = solids_of(shape)
    n_solids = len(solids)
    bb = bbox_mm(shape)
    size_world = ((bb[3] - bb[0]) / MM, (bb[4] - bb[1]) / MM, (bb[5] - bb[2]) / MM)
    src = _source(path, filename, n_solids)

    def finish(kind, blockers, plate=None, tube=None, size=size_world, volume=0.0, pr=None, tr=None) -> Outcome:
        report = Report(
            schemaVersion=1,
            status="ok",
            error=None,
            source=src,
            kind=kind,
            size=(round(size[0], 4), round(size[1], 4), round(size[2], 4)),
            volume=round(volume, 4),
            blockers=blockers,
            plate=plate,
            tube=tube,
            elapsed=0.0,
            analyzerVersion=analyzer_version(),
        )
        renders = Renders(iso=None, top=None)
        out = Outcome(AnalyzeResponse(report=report, renders=renders), pr, tr, shape)

        def stamp() -> None:
            rep = out.response.report.model_copy(update={"elapsed": round(time.monotonic() - started, 3)})
            out.response = out.response.model_copy(update={"report": rep})

        stamp()
        if on_report is not None:
            on_report(out.response)
        if render:
            from .render import render_outcome

            try:
                out.response = out.response.model_copy(update={"renders": render_outcome(out)})
            except Exception:  # a render failure must not lose the report
                traceback.print_exc()
            stamp()
        return out

    if n_solids == 0:
        has_surface = bool(explore(shape, TopAbs_FACE) or explore(shape, TopAbs_SHELL))
        if not has_surface:
            raise AnalysisError("The STEP file has no 3D solid in it.")
        return finish("not_machinable", [Blocker(code="no_solid", detail="the file holds surfaces only, not a closed solid body to cut", at=None)])  # type: ignore[arg-type]
    if n_solids > 1:
        return finish(
            "not_machinable",
            [Blocker(code="multiple_bodies", detail=f"the file has {n_solids} separate solid bodies; upload one part per file", at=None)],  # type: ignore[arg-type]
            volume=sum(volume_in3(s) for s in solids),
        )
    solid = solids[0]
    volume = volume_in3(solid)
    infos = [face_info(f) for f in faces_of(solid)]
    tube, tube_blockers = try_tube(solid, infos, tube_axes)
    if tube is not None:
        return finish("tube", [], tube=tube.tube, size=tube.size, volume=volume, tr=tube)
    if tube_blockers:
        return finish("not_machinable", tube_blockers, volume=volume)
    plate, blockers = analyze_plate(solid, infos)
    if plate is not None:
        return finish("plate", [], plate=plate.plate, size=plate.size, volume=volume, pr=plate)
    if not blockers:
        blockers = [Blocker(code="not_plate_or_tube", detail="not a flat plate or a rectangular tube", at=None)]  # type: ignore[arg-type]
    return finish("not_machinable", blockers, volume=volume)
