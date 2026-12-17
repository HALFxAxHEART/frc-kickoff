"""BuildRequest: what the kickoff server asks the worker to build (op "build", file build.json).

Mirror of `buildRequestSchema` in packages/shared/src/cnc/lighten/contract.ts. Change both together; the fixture
JSONs in packages/shared/src/cnc/lighten/fixtures are checked by both sides (bun test / pytest).

This side is deliberately a little STRICTER than the Zod side, because it is the last check before the CAD kernel
runs: every number must be finite, a loop must be a closed chain, an arc must not start and end at one point (use two
half arcs), the arc's two radii must agree, extra fields are refused, and the caps from LIGHTEN_LIMITS apply to the
whole request. Anything the Zod side refuses, this refuses too (the fixtures prove it).
"""
from __future__ import annotations

import math
from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

LIGHTEN_SCHEMA_VERSION = 1

# LIGHTEN_LIMITS in contract.ts (only the ones that bound a BuildRequest)
MAX_POCKETS = 800
MAX_SEGMENTS = 60_000
MAX_TUBE_FEATURES_PER_FACE = 400

CLOSE_TOL = 1e-5  # inches: a loop's segments must meet to this
RADIUS_TOL = 1e-3  # inches: |center-a| and |center-b| of one arc may differ by this much (report coords are rounded)

Point2 = tuple[float, float]
BBox = tuple[float, float, float, float]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, allow_inf_nan=False)


Pos = Annotated[float, Field(gt=0, allow_inf_nan=False)]
NonNeg = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class LineSeg(_Model):
    kind: Literal["line"]
    a: Point2
    b: Point2


class ArcSeg(_Model):
    kind: Literal["arc"]
    a: Point2
    b: Point2
    center: Point2
    ccw: bool

    @model_validator(mode="after")
    def _arc_ok(self) -> "ArcSeg":
        if self.a == self.b:
            raise ValueError("an arc must not start and end at the same point (use two half arcs)")
        ra = math.dist(self.center, self.a)
        rb = math.dist(self.center, self.b)
        if ra <= 0 or rb <= 0 or abs(ra - rb) > RADIUS_TOL:
            raise ValueError("an arc's start and end must be the same distance from its center")
        return self


Seg = Annotated[Union[LineSeg, ArcSeg], Field(discriminator="kind")]


class BLoop(_Model):
    segments: Annotated[list[Seg], Field(min_length=1)]
    area: NonNeg
    bbox: BBox

    @model_validator(mode="after")
    def _closed_chain(self) -> "BLoop":
        segs = self.segments
        for i, s in enumerate(segs):
            nxt = segs[(i + 1) % len(segs)]
            if math.dist(s.b, nxt.a) > CLOSE_TOL:
                raise ValueError("a loop must be a closed chain (each segment ends where the next one starts)")
            if s.kind == "line" and math.dist(s.a, s.b) <= 0:
                raise ValueError("a line segment must have a length")
        return self


MAX_ISLANDS = 16


class PlateCut(_Model):
    loop: BLoop
    depth: Optional[Pos]  # None = through
    islands: Annotated[list[BLoop], Field(max_length=MAX_ISLANDS)] = []  # uncut material inside the cut (engraved text counters)


class PlateCutRequest(_Model):
    version: Literal[1]
    kind: Literal["plate_cut"]
    cuts: Annotated[list[PlateCut], Field(min_length=1, max_length=MAX_POCKETS)]

    def segments(self) -> int:
        return sum(len(c.loop.segments) + sum(len(i.segments) for i in c.islands) for c in self.cuts)


TubeFaceName = Literal["top", "bottom", "front", "back"]


class TubeHole(_Model):
    center: Point2
    diameter: Pos


class TubeText(_Model):
    loop: BLoop
    islands: Annotated[list[BLoop], Field(max_length=MAX_ISLANDS)] = []
    depth: Optional[Pos]  # None = through the wall, else engraved this deep from the outside


class TubeFaceCuts(_Model):
    face: TubeFaceName
    holes: Annotated[list[TubeHole], Field(max_length=MAX_TUBE_FEATURES_PER_FACE)]
    loops: Annotated[list[BLoop], Field(max_length=MAX_TUBE_FEATURES_PER_FACE)]
    texts: Annotated[list[TubeText], Field(max_length=MAX_TUBE_FEATURES_PER_FACE)] = []


class TubeRequest(_Model):
    version: Literal[1]
    kind: Literal["tube"]
    width: Pos
    height: Pos
    wall: Pos
    length: Pos
    outerRadius: NonNeg
    faces: Annotated[list[TubeFaceCuts], Field(max_length=4)]

    @model_validator(mode="after")
    def _sane(self) -> "TubeRequest":
        if len({f.face for f in self.faces}) != len(self.faces):
            raise ValueError("each face at most once")
        if self.wall * 2 >= min(self.width, self.height):
            raise ValueError("the wall is too thick for this tube")
        if self.outerRadius * 2 > min(self.width, self.height):
            raise ValueError("the outer corner radius is bigger than half the tube")
        return self

    def segments(self) -> int:
        return sum(
            len(f.holes)
            + sum(len(lp.segments) for lp in f.loops)
            + sum(len(t.loop.segments) + sum(len(i.segments) for i in t.islands) for t in f.texts)
            for f in self.faces
        )


BuildRequest = Annotated[Union[PlateCutRequest, TubeRequest], Field(discriminator="kind")]


class _Wrapper(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request: BuildRequest


def parse_build_request(text: str | bytes) -> PlateCutRequest | TubeRequest:
    """Parse and validate a build.json. Raises ValueError (pydantic.ValidationError is one) with a message that
    names the first problem; never anything else for bad input."""
    import json

    try:
        data = json.loads(text)
    except (ValueError, RecursionError) as e:  # RecursionError: absurdly nested JSON
        raise ValueError(f"not valid JSON: {e.__class__.__name__}") from e
    if not isinstance(data, dict):
        raise ValueError("the request must be a JSON object")
    try:
        req = _Wrapper.model_validate({"request": data}).request
    except ValidationError as e:
        first = e.errors()[0]
        where = ".".join(str(p) for p in first["loc"][1:])
        raise ValueError(f"{where or 'request'}: {first['msg']}") from e
    if req.segments() > MAX_SEGMENTS:
        raise ValueError(f"too many segments ({req.segments()} > {MAX_SEGMENTS})")
    return req
