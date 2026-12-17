"""Geometry report: the contract with the TypeScript side.

Mirror of packages/shared/src/cnc/report.ts (Zod). Change both together and bump
REPORT_SCHEMA_VERSION. Field names are camelCase on purpose so the JSON matches the TS
side exactly. Units, frames and loop orientation are documented in report.ts.
"""
from __future__ import annotations

from typing import Annotated, Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field, model_validator

REPORT_SCHEMA_VERSION = 1

Point2 = tuple[float, float]
Point3 = tuple[float, float, float]
BBox = tuple[float, float, float, float]
NonNeg = Annotated[float, Field(ge=0)]
Pos = Annotated[float, Field(gt=0)]
Id = Annotated[str, Field(min_length=1)]


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class LineSegment(_Model):
    kind: Literal["line"]
    a: Point2
    b: Point2


class ArcSegment(_Model):
    kind: Literal["arc"]
    a: Point2
    b: Point2
    center: Point2
    ccw: bool

    @model_validator(mode="after")
    def _not_a_full_circle(self) -> "ArcSegment":
        # report.ts: a full circle is never a single arc (two half arcs, or a Hole)
        if self.a == self.b:
            raise ValueError("an arc must not start and end at the same point (use two half arcs)")
        return self


Segment = Annotated[Union[LineSegment, ArcSegment], Field(discriminator="kind")]


class Loop(_Model):
    """Closed chain of segments with the material always on the LEFT of travel: the outline runs CCW, voids
    (cutouts, pocket boundaries) run CW, and pocket islands (material inside a void) run CCW."""

    segments: Annotated[list[Segment], Field(min_length=1)]
    area: NonNeg
    bbox: BBox


class Hole(_Model):
    id: Id
    center: Point2
    diameter: Pos
    topDepth: NonNeg
    bottomDepth: Pos
    through: bool


CutoutHint = Literal["hex", "rounded_hex", "slot", "rect", "spline", "other"]


class Cutout(_Model):
    id: Id
    loop: Loop
    topDepth: NonNeg
    hint: CutoutHint
    size: Optional[Pos]


class Pocket(_Model):
    id: Id
    boundary: Loop
    islands: list[Loop]
    depth: Pos
    topDepth: NonNeg


class InsideCorner(_Model):
    featureId: Id
    at: Point2
    radius: NonNeg
    angleDeg: Pos


class Web(_Model):
    between: tuple[Id, Id]
    width: NonNeg
    a: Point2
    b: Point2


class Features(_Model):
    holes: list[Hole]
    cutouts: list[Cutout]
    pockets: list[Pocket]
    insideCorners: list[InsideCorner]
    webs: list[Web]


class Plate(_Model):
    thickness: Pos
    topNormal: Point3
    outline: Loop
    features: Features


TubeFaceName = Literal["top", "bottom", "front", "back"]


class TubeFace(_Model):
    face: TubeFaceName
    faceWidth: Pos
    features: Features


class Tube(_Model):
    width: Pos
    height: Pos
    wall: Pos
    length: Pos
    faces: list[TubeFace]
    ends: Literal["square", "angled", "other"]
    endFeatures: Annotated[int, Field(ge=0)]


BlockerCode = Literal[
    "multiple_bodies",
    "no_solid",
    "non_planar_face",
    "angled_face",
    "side_feature",
    "undercut",
    "two_sided",
    "not_plate_or_tube",
]


class Blocker(_Model):
    code: BlockerCode
    detail: str
    at: Optional[Point3]


class Source(_Model):
    filename: str
    sha256: Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]
    bytes: Annotated[int, Field(ge=0)]
    solids: Annotated[int, Field(ge=0)]


class Report(_Model):
    schemaVersion: Literal[1]
    status: Literal["ok", "unreadable"]
    error: Optional[str]
    source: Source
    kind: Literal["plate", "tube", "not_machinable", "unknown"]
    size: Point3
    volume: NonNeg
    blockers: list[Blocker]
    plate: Optional[Plate]
    tube: Optional[Tube]
    elapsed: NonNeg
    analyzerVersion: str

    @model_validator(mode="after")
    def _consistent(self) -> "Report":
        # Same rules as the superRefine in report.ts.
        unreadable = self.status == "unreadable"
        if (self.kind == "plate") != (self.plate is not None):
            raise ValueError("plate must be set iff kind is plate")
        if (self.kind == "tube") != (self.tube is not None):
            raise ValueError("tube must be set iff kind is tube")
        if unreadable != (self.kind == "unknown"):
            raise ValueError("kind is unknown iff status is unreadable")
        if unreadable != (self.error is not None):
            raise ValueError("error is set iff status is unreadable")
        if (self.kind == "not_machinable") != (len(self.blockers) > 0):
            raise ValueError("blockers are listed iff kind is not_machinable")
        return self


class Renders(_Model):
    iso: Optional[str]
    top: Optional[str]


class AnalyzeResponse(_Model):
    report: Report
    renders: Renders
