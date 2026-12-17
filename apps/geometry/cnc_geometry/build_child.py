"""One build in its own process:
    python -m cnc_geometry.build_child <build.json> <input.step | -> <filename> <outdir> <out.json>

Builds the part, writes <outdir>/output.step (and output.dxf for a plate), then analyses output.step with the normal
analyzer code path and saves the AnalyzeResponse as out.json (first without renders, then with them, exactly like
child.py). The worker (parent) sets the time and memory limits, never imports the CAD kernel, and is the one that
publishes the files into the request directory, and only when the answer is a good one.

A problem we can explain (BuildError) becomes an `unreadable` answer with that plain sentence; nothing else
is left in outdir then. The worker treats a crash or timeout of this process the same way.
"""
from __future__ import annotations

import os
import sys
import time
import traceback
from pathlib import Path

import numpy as np

from .child import write_atomic
from .report import AnalyzeResponse
from .responses import unreadable

# The generated tube is read back in the frame it was designed in (see tube.try_tube): first axes = X (along the
# tube) then Y (across the width), so Z is the height.
TUBE_AXES = (np.array([1.0, 0.0, 0.0]), np.array([0.0, 1.0, 0.0]))


def fail(out: Path, outdir: Path, filename: str, started: float, message: str) -> int:
    for n in ("output.step", "output.dxf"):
        try:
            os.unlink(outdir / n)
        except FileNotFoundError:
            pass
    write_atomic(out, unreadable(None, filename, message, started))
    return 0


def main(argv: list[str]) -> int:
    from .analyze import analyze_file
    from .build import BuildError, build_plate_cut, build_tube, write_step
    from .build_request import PlateCutRequest, parse_build_request
    from .dxf import plate_dxf

    build_json, input_arg, filename, outdir, out = Path(argv[1]), argv[2], argv[3], Path(argv[4]), Path(argv[5])
    started = time.monotonic()
    try:
        req = parse_build_request(build_json.read_bytes())
    except ValueError as e:
        return fail(out, outdir, filename, started, f"The lightening request was not valid ({e}).")
    try:
        if isinstance(req, PlateCutRequest):
            if input_arg == "-":
                raise BuildError("The original part could not be read again.")
            built = build_plate_cut(req, Path(input_arg))
        else:
            if req.width < req.height:
                raise BuildError("A tube's width must be at least its height (use 2 x 1, not 1 x 2).")
            if req.length < 1.2 * req.width:
                raise BuildError("A tube must be at least 1.2 times as long as it is wide.")
            built = build_tube(req)
        write_step(built.shape, outdir / "output.step", built.unit)
    except BuildError as e:
        return fail(out, outdir, filename, started, str(e))
    except MemoryError:
        return fail(out, outdir, filename, started, "This lightening is too complex to build with the memory available. Try fewer or simpler cuts.")
    except Exception as e:  # unexpected geometry failure: say so, keep the worker alive
        traceback.print_exc()
        return fail(out, outdir, filename, started, f"The lightened part could not be built ({type(e).__name__}).")

    def on_report(resp: AnalyzeResponse) -> None:
        write_atomic(out, resp)
        plate = resp.report.plate
        if resp.report.status == "ok" and isinstance(req, PlateCutRequest) and plate is not None:
            tmp = outdir / "output.dxf.tmp"
            tmp.write_text(plate_dxf(plate))
            os.replace(tmp, outdir / "output.dxf")

    result = analyze_file(outdir / "output.step", filename, on_report=on_report, tube_axes=None if isinstance(req, PlateCutRequest) else TUBE_AXES)
    write_atomic(out, result.response)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
