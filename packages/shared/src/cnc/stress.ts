/**
 * Synthetic stress parts for the CAM (no vendor CAD): shapes the three plain fixtures don't cover.
 * Used by scripts/cnc/run-phase2.ts and the tests. Geometry is built directly as report loops.
 */
import type { GeometryReport, Loop, Point2, Pocket, Segment } from "./report";
import type { MaterialId } from "./types";
import { hole, plateReport } from "./testFactory";

/** Closed polygon with every vertex filleted by radius r[i] (0 = sharp). Counter-clockwise in, same winding out. */
export function filletedLoop(pts: Point2[], radii: number | number[], ccwOut = true): Loop {
  const n = pts.length;
  const rad = (i: number): number => (typeof radii === "number" ? radii : (radii[i] as number));
  const corners = pts.map((p, i) => {
    const prev = pts[(i + n - 1) % n] as Point2;
    const next = pts[(i + 1) % n] as Point2;
    const r = rad(i);
    if (r <= 0) return { a: p, b: p, c: null as Point2 | null, r: 0, cross: 0 };
    const v1 = [prev[0] - p[0], prev[1] - p[1]];
    const v2 = [next[0] - p[0], next[1] - p[1]];
    const l1 = Math.hypot(v1[0] as number, v1[1] as number);
    const l2 = Math.hypot(v2[0] as number, v2[1] as number);
    const u1 = [(v1[0] as number) / l1, (v1[1] as number) / l1];
    const u2 = [(v2[0] as number) / l2, (v2[1] as number) / l2];
    const cos = (u1[0] as number) * (u2[0] as number) + (u1[1] as number) * (u2[1] as number);
    const ang = Math.acos(Math.max(-1, Math.min(1, cos)));
    const t = r / Math.tan(ang / 2);
    const a: Point2 = [p[0] + (u1[0] as number) * t, p[1] + (u1[1] as number) * t];
    const b: Point2 = [p[0] + (u2[0] as number) * t, p[1] + (u2[1] as number) * t];
    const bis = [(u1[0] as number) + (u2[0] as number), (u1[1] as number) + (u2[1] as number)];
    const bl = Math.hypot(bis[0] as number, bis[1] as number);
    const d = r / Math.sin(ang / 2);
    const c: Point2 = [p[0] + ((bis[0] as number) / bl) * d, p[1] + ((bis[1] as number) / bl) * d];
    const cross = (p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0]);
    return { a, b, c, r, cross };
  });
  const segs: Segment[] = [];
  for (let i = 0; i < n; i++) {
    const cur = corners[i]!;
    const nxt = corners[(i + 1) % n]!;
    if (cur.c) segs.push({ kind: "arc", a: cur.a, b: cur.b, center: cur.c, ccw: cur.cross > 0 });
    const from = cur.b;
    const to = nxt.a;
    if (Math.hypot(to[0] - from[0], to[1] - from[1]) > 1e-9) segs.push({ kind: "line", a: from, b: to });
  }
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i] as Point2;
    const q = pts[(i + 1) % n] as Point2;
    area += p[0] * q[1] - q[0] * p[1];
  }
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const loop: Loop = { segments: segs, area: Math.abs(area) / 2, bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  if (!ccwOut) return { ...loop, segments: reverseSegments(segs) };
  return loop;
}

function reverseSegments(segs: Segment[]): Segment[] {
  return [...segs].reverse().map((s) => (s.kind === "line" ? { kind: "line", a: s.b, b: s.a } : { kind: "arc", a: s.b, b: s.a, center: s.center, ccw: !s.ccw }));
}

export interface StressPart {
  name: string;
  material: MaterialId;
  report: GeometryReport;
}

function withOutline(report: GeometryReport, outline: Loop): GeometryReport {
  if (!report.plate) throw new Error("plate expected");
  return { ...report, plate: { ...report.plate, outline } };
}

export function stressParts(): StressPart[] {
  const out: StressPart[] = [];

  // 1. lightened plate: three big triangular cutouts (profiled, tabbed) + bolt holes, filleted
  {
    const tri = (a: Point2, b: Point2, c: Point2, id: string) => ({ id, loop: filletedLoop([a, b, c], 0.15, false), topDepth: 0, hint: "other" as const, size: null });
    const t = 0.125;
    const r = plateReport({
      w: 12,
      h: 8,
      t,
      holes: [hole("b1", 0.5, 0.5, 0.201, t), hole("b2", 11.5, 0.5, 0.201, t), hole("b3", 0.5, 7.5, 0.201, t), hole("b4", 11.5, 7.5, 0.201, t), hole("bear", 6, 4, 1.125, t)],
      cutouts: [tri([1.2, 1.2], [5, 1.2], [1.2, 3.4], "t1"), tri([7, 1.2], [10.8, 1.2], [10.8, 3.4], "t2"), tri([1.2, 6.8], [5.2, 6.8], [1.2, 4.6], "t3")],
    });
    out.push({ name: "stress-lightened", material: "al6061", report: withOutline(r, filletedLoop([[0, 0], [12, 0], [12, 8], [0, 8]], 0.25)) });
  }
  // 2. small cutouts that must be cleared: rounded rect (< 2 in2), slot, hex bore, plus a 2 in hole (profiled with tabs)
  {
    const t = 0.25;
    const hexPts: Point2[] = Array.from({ length: 6 }, (_, i) => [8 + (0.5 / Math.sqrt(3)) * Math.cos((-Math.PI / 3) * i), 1.5 + (0.5 / Math.sqrt(3)) * Math.sin((-Math.PI / 3) * i)] as Point2);
    const r = plateReport({
      w: 10,
      h: 6,
      t,
      holes: [hole("big", 3, 4, 2, t), hole("h1", 0.5, 0.5, 0.266, t), hole("h2", 9.5, 5.5, 0.177, t)],
      cutouts: [
        { id: "rr", loop: filletedLoop([[1, 0.8], [3.2, 0.8], [3.2, 1.8], [1, 1.8]], 0.125, false), topDepth: 0, hint: "rect", size: null },
        { id: "slot", loop: filletedLoop([[5, 0.6], [7, 0.6], [7, 0.9], [5, 0.9]], 0.15, false), topDepth: 0, hint: "slot", size: 0.3 },
        { id: "hex", loop: { segments: hexPts.map((p, i) => ({ kind: "line" as const, a: p, b: hexPts[(i + 1) % 6] as Point2 })), area: 0.2165, bbox: [7.71, 1.21, 8.29, 1.79] }, topDepth: 0, hint: "hex", size: 0.5 },
      ],
    });
    out.push({ name: "stress-cleared", material: "al6061", report: withOutline(r, filletedLoop([[0, 0], [10, 0], [10, 6], [0, 6]], 0.25)) });
  }
  // 3. pocket with an island, a pocket inside a pocket, a bolt hole in the deeper floor, 1/4 aluminum
  {
    const t = 0.25;
    const pockets: Pocket[] = [
      { id: "p1", boundary: filletedLoop([[1, 1], [7, 1], [7, 4], [1, 4]], 0.15), islands: [filletedLoop([[3.5, 2], [4.5, 2], [4.5, 3], [3.5, 3]], 0.1, false)], depth: 0.1, topDepth: 0 },
      { id: "p2", boundary: filletedLoop([[1.5, 1.5], [3, 1.5], [3, 3.5], [1.5, 3.5]], 0.12), islands: [], depth: 0.18, topDepth: 0.1 },
    ];
    const r = plateReport({ w: 8, h: 5, t, pockets, holes: [{ id: "hp", center: [2.25, 2.5], diameter: 0.201, topDepth: 0.18, bottomDepth: t, through: true }, hole("h1", 0.4, 0.4, 0.201, t), hole("h2", 7.6, 4.6, 0.201, t)] });
    out.push({ name: "stress-pockets", material: "al6061", report: withOutline(r, filletedLoop([[0, 0], [8, 0], [8, 5], [0, 5]], 0.2)) });
  }
  // 4. 1/16 aluminum with an L-shaped outline (concave outline corner R0.125)
  {
    const t = 0.0625;
    const r = plateReport({ w: 6, h: 4, t, holes: [hole("a", 0.5, 0.5, 0.201, t), hole("b", 5.5, 0.5, 0.201, t), hole("c", 0.5, 3.5, 0.201, t), hole("d", 2.5, 2.5, 0.196, t)] });
    out.push({ name: "stress-L-1-16", material: "al6061", report: withOutline(r, filletedLoop([[0, 0], [6, 0], [6, 2], [3, 2], [3, 4], [0, 4]], [0.15, 0.15, 0.15, 0.125, 0.15, 0.15])) });
  }
  // 5. big polycarbonate guard at the size limit (44.75 x 46.75)
  {
    const t = 0.125;
    const r = plateReport({ w: 44.75, h: 46.75, t, holes: [hole("c1", 1, 1, 0.201, t), hole("c2", 43.75, 1, 0.201, t), hole("c3", 1, 45.75, 0.201, t), hole("c4", 43.75, 45.75, 0.201, t)] });
    out.push({ name: "stress-biggest-polycarb", material: "polycarbonate", report: withOutline(r, filletedLoop([[0, 0], [44.75, 0], [44.75, 46.75], [0, 46.75]], 0.5)) });
  }
  // 6. plywood, 1/2 in, circular outline-ish shape with a small corner radius pocketless
  {
    const t = 0.5;
    const r = plateReport({ w: 5, h: 5, t, holes: [hole("c", 2.5, 2.5, 0.5, t), hole("d", 0.7, 0.7, 0.266, t), hole("e", 4.3, 4.3, 0.266, t)] });
    out.push({ name: "stress-plywood", material: "plywood", report: withOutline(r, filletedLoop([[0, 0], [5, 0], [5, 5], [0, 5]], 0.5)) });
  }
  return out;
}
