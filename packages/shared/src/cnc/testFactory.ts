/** Builders for synthetic geometry reports, used by the tests (rules, CAM, checker). */
import type { Cutout, GeometryReport, Hole, InsideCorner, Loop, Point2, Pocket, Segment, Tube, Web } from "./report";

const SHA = "0".repeat(64);

export function rectLoop(x0: number, y0: number, x1: number, y1: number, ccw = true): Loop {
  const p: Point2[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  const pts = ccw ? p : [...p].reverse();
  const segs: Segment[] = pts.map((a, i) => ({ kind: "line", a, b: pts[(i + 1) % 4] as Point2 }));
  return { segments: segs, area: (x1 - x0) * (y1 - y0), bbox: [x0, y0, x1, y1] };
}

export interface PlateOpts {
  w?: number;
  h?: number;
  t?: number;
  holes?: Hole[];
  cutouts?: Cutout[];
  pockets?: Pocket[];
  corners?: InsideCorner[];
  webs?: Web[];
}

export function hole(id: string, x: number, y: number, d: number, t = 0.25): Hole {
  return { id, center: [x, y], diameter: d, topDepth: 0, bottomDepth: t, through: true };
}

export function plateReport(o: PlateOpts = {}): GeometryReport {
  const w = o.w ?? 4;
  const h = o.h ?? 2;
  const t = o.t ?? 0.25;
  return {
    schemaVersion: 1,
    status: "ok",
    error: null,
    source: { filename: "t.step", sha256: SHA, bytes: 1, solids: 1 },
    kind: "plate",
    size: [w, h, t],
    volume: w * h * t,
    blockers: [],
    plate: {
      thickness: t,
      topNormal: [0, 0, 1],
      outline: rectLoop(0, 0, w, h),
      features: { holes: o.holes ?? [], cutouts: o.cutouts ?? [], pockets: o.pockets ?? [], insideCorners: o.corners ?? [], webs: o.webs ?? [] },
    },
    tube: null,
    elapsed: 0,
    analyzerVersion: "test",
  };
}

export function tubeReport(o: Partial<Tube> = {}): GeometryReport {
  const tube: Tube = {
    width: 2,
    height: 1,
    wall: 0.0625,
    length: 12,
    ends: "square",
    endFeatures: 0,
    faces: [{ face: "top", faceWidth: 2, features: { holes: [hole("t1", 2, 1, 0.201, 0.0625), hole("t2", 6, 1, 0.201, 0.0625)], cutouts: [], pockets: [], insideCorners: [], webs: [] } }],
    ...o,
  };
  return {
    schemaVersion: 1,
    status: "ok",
    error: null,
    source: { filename: "tube.step", sha256: SHA, bytes: 1, solids: 1 },
    kind: "tube",
    size: [tube.length, tube.width, tube.height],
    volume: 1,
    blockers: [],
    plate: null,
    tube,
    elapsed: 0,
    analyzerVersion: "test",
  };
}
