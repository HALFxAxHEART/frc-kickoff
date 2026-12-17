import type { Loop, Point2, Segment } from "@frckickoff/shared";

/** A drawing frame: plate/face coordinates (y up) -> SVG (y down), with the top of the drawing at `top`. */
export interface Frame {
  top: number;
}

export const fx = (p: Point2): number => p[0];
export const fy = (f: Frame, p: Point2): number => f.top - p[1];

function arcFlags(s: Extract<Segment, { kind: "arc" }>): { r: number; large: 0 | 1; sweep: 0 | 1 } {
  const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
  const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
  const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
  let d = s.ccw ? a1 - a0 : a0 - a1;
  while (d < 0) d += Math.PI * 2;
  // the y axis is flipped on screen, so a counter-clockwise arc in the plate is clockwise (sweep 0) on screen... and
  // SVG sweep=1 means "positive angle direction" which on screen (y down) is clockwise: so ccw plate arc => sweep 0
  return { r, large: d > Math.PI ? 1 : 0, sweep: s.ccw ? 0 : 1 };
}

const n = (v: number): string => (Math.round(v * 1000) / 1000).toString();

/** SVG path data for loops (use fill-rule evenodd to get holes). */
export function loopsPath(f: Frame, loops: readonly Loop[]): string {
  const parts: string[] = [];
  for (const loop of loops) {
    const first = loop.segments[0];
    if (!first) continue;
    parts.push(`M${n(fx(first.a))} ${n(fy(f, first.a))}`);
    for (const s of loop.segments) {
      if (s.kind === "line") parts.push(`L${n(fx(s.b))} ${n(fy(f, s.b))}`);
      else {
        const { r, large, sweep } = arcFlags(s);
        parts.push(`A${n(r)} ${n(r)} 0 ${large} ${sweep} ${n(fx(s.b))} ${n(fy(f, s.b))}`);
      }
    }
    parts.push("Z");
  }
  return parts.join("");
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function loopsBox(loops: readonly Loop[]): Box {
  const b: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const l of loops) {
    b.minX = Math.min(b.minX, l.bbox[0]);
    b.minY = Math.min(b.minY, l.bbox[1]);
    b.maxX = Math.max(b.maxX, l.bbox[2]);
    b.maxY = Math.max(b.maxY, l.bbox[3]);
  }
  return b;
}

/** Path for an obround (slot) from end-arc centres a, b and full width. */
export function slotPath(f: Frame, a: Point2, b: Point2, width: number): string {
  const r = width / 2;
  const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const nx = -Math.sin(ang) * r;
  const ny = Math.cos(ang) * r;
  const p = (q: Point2, sx: number, sy: number): string => `${n(q[0] + sx)} ${n(f.top - (q[1] + sy))}`;
  return `M${p(a, nx, ny)}L${p(b, nx, ny)}A${n(r)} ${n(r)} 0 0 1 ${p(b, -nx, -ny)}L${p(a, -nx, -ny)}A${n(r)} ${n(r)} 0 0 1 ${p(a, nx, ny)}Z`;
}

/** A loop as a polyline (arcs sampled about every `maxStep` radians), plate/face coordinates. */
export function loopPoints(loop: Loop, maxStep = 0.25): Point2[] {
  const out: Point2[] = [];
  for (const s of loop.segments) {
    out.push(s.a);
    if (s.kind === "arc") {
      const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
      let d = s.ccw ? a1 - a0 : a0 - a1;
      while (d <= 0) d += Math.PI * 2;
      const n = Math.max(1, Math.ceil(d / maxStep));
      for (let i = 1; i < n; i++) {
        const t = a0 + (s.ccw ? 1 : -1) * (d * i) / n;
        out.push([s.center[0] + r * Math.cos(t), s.center[1] + r * Math.sin(t)]);
      }
    }
  }
  return out;
}

export function circlePoints(c: Point2, diameter: number, n = 24): Point2[] {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2;
    return [c[0] + (diameter / 2) * Math.cos(t), c[1] + (diameter / 2) * Math.sin(t)] as Point2;
  });
}
