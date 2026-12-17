/**
 * Day-1 fit test coupons. Cut one on scrap of the real stock, measure each bore with calipers /
 * go-no-go, and enter the offsets that fit in the /cnc settings (FitOffsets).
 *
 * Two parts per thickness (the bearing bores need room):
 *   "fits"    : 0.177 / 0.201 / 0.266 bolt holes and a 1/2 in hex bore, each at 5 offsets, plus a slot
 *   "bearing" : the 1.125 in bearing bore at 5 offsets
 * Columns are numbered 1..5 with 1..5 shallow dots above them; offsets are in `FIT_STEPS`.
 *
 * NOT included: MAXSpline. REV does not publish the bore profile as a drawing I could download; the
 * rules still treat spline bores as "check on the coupon". Add it here when a profile is available.
 */
import { reportSchema } from "../report";
import type { GeometryReport, Loop, Point2, Segment } from "../report";
import type { CamOptions } from "../types";
import { DEFAULT_FIT_OFFSETS } from "../types";
import { camPlate } from "./plate";
import type { CamPlan } from "./plate";

/** Fit offsets tried on the coupon (inches added to the drawn size). Lead's brief. */
export const FIT_STEPS = [-0.004, -0.002, 0, 0.002, 0.004] as const;

export interface CouponFeature {
  id: string;
  kind: "hole" | "hex" | "bearing" | "slot";
  /** nominal diameter / across-flats / slot width, inches */
  nominal: number;
  /** offset added to the nominal size in this feature (0 for the slot) */
  offset: number;
  /** size actually drawn = nominal + offset */
  drawn: number;
  /** column 1..5 (the number of dots above it); 0 for the slot */
  column: number;
  /** centre in the coupon frame (inches from the coupon's front-left corner) */
  center: Point2;
}

export interface Coupon {
  name: string;
  thickness: number;
  size: { x: number; y: number };
  features: CouponFeature[];
  dots: Point2[];
  report: GeometryReport;
  plan: CamPlan;
}

function line(a: Point2, b: Point2): Segment {
  return { kind: "line", a, b };
}

function roundedRect(w: number, h: number, r: number): Loop {
  const s: Segment[] = [
    line([r, 0], [w - r, 0]),
    { kind: "arc", a: [w - r, 0], b: [w, r], center: [w - r, r], ccw: true },
    line([w, r], [w, h - r]),
    { kind: "arc", a: [w, h - r], b: [w - r, h], center: [w - r, h - r], ccw: true },
    line([w - r, h], [r, h]),
    { kind: "arc", a: [r, h], b: [0, h - r], center: [r, h - r], ccw: true },
    line([0, h - r], [0, r]),
    { kind: "arc", a: [0, r], b: [r, 0], center: [r, r], ccw: true },
  ];
  return { segments: s, area: w * h - (4 - Math.PI) * r * r, bbox: [0, 0, w, h] };
}

/** Regular hexagon (flats top and bottom), clockwise like an inner boundary. */
function hexLoop(c: Point2, across: number): Loop {
  const R = across / Math.sqrt(3);
  const pts: Point2[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (-Math.PI / 3) * i;
    pts.push([c[0] + R * Math.cos(a), c[1] + R * Math.sin(a)]);
  }
  const segs: Segment[] = pts.map((p, i) => line(p, pts[(i + 1) % 6] as Point2));
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { segments: segs, area: (3 * Math.sqrt(3) * R * R) / 2, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

/** Slot (stadium) from (x0, y) to (x1, y), width w, clockwise. */
function slotLoop(x0: number, x1: number, y: number, w: number): Loop {
  const r = w / 2;
  const segs: Segment[] = [
    line([x0, y + r], [x1, y + r]),
    { kind: "arc", a: [x1, y + r], b: [x1, y - r], center: [x1, y], ccw: false },
    line([x1, y - r], [x0, y - r]),
    { kind: "arc", a: [x0, y - r], b: [x0, y + r], center: [x0, y], ccw: false },
  ];
  return { segments: segs, area: w * (x1 - x0) + Math.PI * r * r, bbox: [x0 - r, y - r, x1 + r, y + r] };
}

const ZERO_SHA = "0".repeat(64);

function makeReport(name: string, thickness: number, size: { x: number; y: number }, holes: { id: string; c: Point2; d: number }[], cutouts: { id: string; loop: Loop; hint: "hex" | "slot"; size: number }[]): GeometryReport {
  const report: GeometryReport = {
    schemaVersion: 1,
    status: "ok",
    error: null,
    source: { filename: `${name}.step`, sha256: ZERO_SHA, bytes: 0, solids: 1 },
    kind: "plate",
    size: [size.x, size.y, thickness],
    volume: 0,
    blockers: [],
    plate: {
      thickness,
      topNormal: [0, 0, 1],
      outline: roundedRect(size.x, size.y, 0.25),
      features: {
        holes: holes.map((h) => ({ id: h.id, center: h.c, diameter: h.d, topDepth: 0, bottomDepth: thickness, through: true })),
        cutouts: cutouts.map((c) => ({ id: c.id, loop: c.loop, topDepth: 0, hint: c.hint, size: c.size })),
        pockets: [],
        insideCorners: [],
        webs: [],
      },
    },
    tube: null,
    elapsed: 0,
    analyzerVersion: "coupon",
  };
  return reportSchema.parse(report);
}

const DOT_PITCH = 0.22;
const COL_PITCH = 0.75;
const COL_X0 = 0.5;

function dotsFor(columns: number[], y0: number, xOf: (col: number) => number): Point2[] {
  const out: Point2[] = [];
  for (const col of columns) for (let k = 0; k < col; k++) out.push([xOf(col), y0 + k * DOT_PITCH]);
  return out;
}

export function buildCoupons(thickness: number, jobPrefix = "coupon"): Coupon[] {
  const tag = `${jobPrefix}-${Math.round(thickness * 1000)}`;
  const options = (job: string): CamOptions => ({ material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false, jobName: job });
  const coupons: Coupon[] = [];

  // ---- coupon 1: bolt holes, hex bores, slot ----
  {
    const size = { x: 4, y: 5.4 };
    const features: CouponFeature[] = [];
    const holes: { id: string; c: Point2; d: number }[] = [];
    const cutouts: { id: string; loop: Loop; hint: "hex" | "slot"; size: number }[] = [];
    const rows: { kind: CouponFeature["kind"]; nominal: number; y: number }[] = [
      { kind: "hole", nominal: 0.177, y: 0.6 },
      { kind: "hole", nominal: 0.201, y: 1.35 },
      { kind: "hole", nominal: 0.266, y: 2.1 },
      { kind: "hex", nominal: 0.5, y: 2.95 },
    ];
    for (const row of rows) {
      FIT_STEPS.forEach((off, i) => {
        const c: Point2 = [COL_X0 + i * COL_PITCH, row.y];
        const drawn = Math.round((row.nominal + off) * 10000) / 10000;
        const id = `${row.kind === "hex" ? "x" : "h"}${Math.round(row.nominal * 1000)}_${i + 1}`;
        features.push({ id, kind: row.kind, nominal: row.nominal, offset: off, drawn, column: i + 1, center: c });
        if (row.kind === "hole") holes.push({ id, c, d: drawn });
        else cutouts.push({ id, loop: hexLoop(c, drawn), hint: "hex", size: drawn });
      });
    }
    const slotY = 3.85;
    cutouts.push({ id: "slot", loop: slotLoop(1, 3, slotY, 0.25), hint: "slot", size: 0.25 });
    features.push({ id: "slot", kind: "slot", nominal: 0.25, offset: 0, drawn: 0.25, column: 0, center: [2, slotY] });
    const dots = dotsFor([1, 2, 3, 4, 5], 4.3, (col) => COL_X0 + (col - 1) * COL_PITCH);
    const name = `${tag}-fits`;
    const report = makeReport(name, thickness, size, holes, cutouts);
    coupons.push({ name, thickness, size, features, dots, report, plan: camPlate(report, options(name), { spots: dots }) });
  }

  // ---- coupon 2: bearing bores ----
  {
    const size = { x: 4, y: 6 };
    const features: CouponFeature[] = [];
    const holes: { id: string; c: Point2; d: number }[] = [];
    const cells: Point2[] = [[1, 1], [3, 1], [1, 2.7], [3, 2.7], [1, 4.4]];
    FIT_STEPS.forEach((off, i) => {
      const c = cells[i] as Point2;
      const drawn = Math.round((1.125 + off) * 10000) / 10000;
      const id = `b${i + 1}`;
      features.push({ id, kind: "bearing", nominal: 1.125, offset: off, drawn, column: i + 1, center: c });
      holes.push({ id, c, d: drawn });
    });
    // the number of dots = bore number, placed beside each bore
    const dots: Point2[] = [];
    FIT_STEPS.forEach((_, i) => {
      const c = cells[i] as Point2;
      for (let k = 0; k <= i; k++) dots.push([c[0] - 0.8 + (c[0] > 2 ? 1.6 : 0), c[1] - 0.45 + k * DOT_PITCH]);
    });
    const name = `${tag}-bearing`;
    const report = makeReport(name, thickness, size, holes, []);
    coupons.push({ name, thickness, size, features, dots, report, plan: camPlate(report, options(name), { spots: dots, clearHoleMaxDia: 0.8 }) });
  }
  return coupons;
}

/** JSON for the first-run doc: what is where, and what the student measures. */
export function couponJson(c: Coupon): unknown {
  return {
    name: c.name,
    material: "6061 aluminum plate",
    thickness: c.thickness,
    size: c.size,
    stock: { x: c.plan.result.stock.x, y: c.plan.result.stock.y },
    partOffset: c.plan.result.stock.partOffset,
    instructions: "Cut on scrap. Measure each bore (go/no-go gauge or calipers). Enter the offset of the one that fits as the router fit in the /cnc settings. Columns are numbered by the dots above / beside them.",
    fitSteps: [...FIT_STEPS],
    features: c.features.map((f) => ({ ...f, centerInStock: [f.center[0] + c.plan.result.stock.partOffset[0], f.center[1] + c.plan.result.stock.partOffset[1]] })),
    dots: c.dots,
    programs: c.plan.result.programs.map((p) => p.filename),
  };
}
