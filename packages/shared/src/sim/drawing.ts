/**
 * Dimensioned drawings from a lab layout. All model units are inches, x forward / right, y up.
 *
 * `layoutSheet` turns a DrawingSpec into plain primitives on a page (points, origin bottom left): a thin PDF writer
 * draws them, and `drawingDxf` converts the dimensions back to inches, so both files show the same drawing.
 */
import type { Pt } from "./intake-arm";
import { toDxf, type Layer } from "./sketch-export";

export interface DrawingSpec {
  title: string;
  /** without extension */
  fileName: string;
  /** e.g. "Side view, arm down" */
  view: string;
  geometry: Layer[];
  dims: DrawingDim[];
  table: { heading: string; columns: string[]; rows: string[][] } | null;
  notes: string[];
}

/**
 * - linear: distance from a to b, along x, along y, or straight (aligned). `offset` is in inches: how far the dimension
 *   line sits from the points (+ = above for x, right for y, left of a->b for aligned). It is pushed further out if
 *   its number would land on another one. A label may contain "<>", which becomes the measured number.
 * - ordinate: the x or y position of a point, measured from the origin (the two datums).
 * - angle: an arc from fromDeg to toDeg (counter-clockwise) with radius r inches.
 * - leader: a note pointing at `at`, written at `to`.
 */
export type DrawingDim =
  | { kind: "linear"; a: Pt; b: Pt; axis: "x" | "y" | "aligned"; offset: number; label?: string }
  | { kind: "ordinate"; at: Pt; axis: "x" | "y"; label?: string }
  | { kind: "angle"; center: Pt; fromDeg: number; toDeg: number; r: number; label?: string }
  | { kind: "leader"; at: Pt; to: Pt; text: string };

export type PageSize = "letter" | "tabloid";
export const PAGE_SIZES: Record<PageSize, { label: string; w: number; h: number }> = {
  letter: { label: "Letter, 11 x 8.5 in", w: 792, h: 612 },
  tabloid: { label: "11 x 17 in", w: 1224, h: 792 },
};

/** Standard drawing scales, as "1:N". */
export const DRAWING_SCALES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 48];

export type TextRole = "dim" | "label" | "sheet";

export type Prim = { layer: string } & (
  | { t: "line"; x1: number; y1: number; x2: number; y2: number; w: number; dash?: number[] }
  | { t: "circle"; x: number; y: number; r: number; w: number; dash?: number[] }
  | { t: "arc"; x: number; y: number; r: number; a0: number; a1: number; w: number; dash?: number[] }
  | { t: "fill"; pts: Pt[] }
  /** x, y = start of the baseline; angle in degrees counter-clockwise */
  | { t: "text"; x: number; y: number; text: string; size: number; angle: number; bold?: boolean; role: TextRole }
);

export interface Sheet {
  width: number;
  height: number;
  /** drawn at 1:scale */
  scale: number;
  /** where the model origin landed on the page, points */
  origin: Pt;
  ptPerIn: number;
  prims: Prim[];
  /** false when even the smallest scale is too big for the page */
  fits: boolean;
}

// Helvetica advance widths for characters 32..126, in 1/1000 of the font size
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278,
  500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278,
  556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

export function textWidth(text: string, size: number, bold = false): number {
  let w = 0;
  for (const ch of text) w += HELVETICA[ch.charCodeAt(0) - 32] ?? 600;
  return (w / 1000) * size * (bold ? 1.08 : 1);
}

/** The built-in PDF fonts only have Latin characters. */
export const plainText = (s: string): string => s.replace(/[^\x20-\x7e\xa0-\xff]/g, "?");

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The box around a piece of (possibly turned) text. */
export function textBox(p: { x: number; y: number; text: string; size: number; angle: number; bold?: boolean }): Rect {
  const w = textWidth(p.text, p.size, p.bold);
  const c = Math.cos((p.angle * Math.PI) / 180);
  const s = Math.sin((p.angle * Math.PI) / 180);
  const corners = [
    [0, -0.2],
    [1, -0.2],
    [1, 0.75],
    [0, 0.75],
  ].map(([u, v]) => ({ x: p.x + u! * w * c - v! * p.size * s, y: p.y + u! * w * s + v! * p.size * c }));
  return {
    x0: Math.min(...corners.map((q) => q.x)),
    x1: Math.max(...corners.map((q) => q.x)),
    y0: Math.min(...corners.map((q) => q.y)),
    y1: Math.max(...corners.map((q) => q.y)),
  };
}

export const boxesOverlap = (a: Rect, b: Rect): boolean => a.x0 < b.x1 - 0.05 && b.x0 < a.x1 - 0.05 && a.y0 < b.y1 - 0.05 && b.y0 < a.y1 - 0.05;

function segmentHitsBox(a: Pt, b: Pt, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - r.x0],
    [dx, r.x1 - a.x],
    [-dy, a.y - r.y0],
    [dy, r.y1 - a.y],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

/** Moves wanted positions apart until neighbours are at least `gap` apart, keeping each group centred on what it wanted. */
export function spread(wanted: number[], gap: number): number[] {
  const order = wanted.map((v, i) => ({ v, i })).sort((p, q) => p.v - q.v);
  const groups: { items: { v: number; i: number }[]; start: number }[] = [];
  const startOf = (items: { v: number }[]) => items.reduce((sum, it, k) => sum + it.v - k * gap, 0) / items.length;
  for (const item of order) {
    groups.push({ items: [item], start: item.v });
    for (;;) {
      const last = groups[groups.length - 1];
      const prev = groups[groups.length - 2];
      if (!last || !prev || prev.start + prev.items.length * gap <= last.start + 1e-9) break;
      prev.items.push(...last.items);
      prev.start = startOf(prev.items);
      groups.pop();
    }
  }
  const out = new Array<number>(wanted.length);
  for (const g of groups) g.items.forEach((it, k) => (out[it.i] = g.start + k * gap));
  return out;
}

const DIM_SIZE = 7;
const LABEL_SIZE = 7;
const THIN = 0.4;
const DIM = "DIMENSIONS";
const CENTER = "CENTERMARKS";
const ARROW = 5.5;

export const dimNumber = (v: number): string => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);
const withNumber = (label: string | undefined, value: string): string => (label === undefined ? value : label.replace("<>", value));

/** What a linear dimension measures, in inches. */
export function linearValue(d: Extract<DrawingDim, { kind: "linear" }>): number {
  if (d.axis === "x") return Math.abs(d.b.x - d.a.x);
  if (d.axis === "y") return Math.abs(d.b.y - d.a.y);
  return Math.hypot(d.b.x - d.a.x, d.b.y - d.a.y);
}

/** Lays out geometry and dimensions at `ptPerIn`, with the model origin at (0, 0). */
function layoutModel(spec: DrawingSpec, ptPerIn: number): Prim[] {
  const s = ptPerIn;
  const P = (p: Pt): Pt => ({ x: p.x * s, y: p.y * s });
  const prims: Prim[] = [];
  const taken: Rect[] = []; // text boxes, never overlapped
  const soft: Rect[] = []; // round parts, avoided when there is room
  const lines: [Pt, Pt][] = []; // part outlines and dimension lines, numbers stay off them when there is room

  const line = (layer: string, a: Pt, b: Pt, w = THIN, dash?: number[]) => prims.push({ t: "line", layer, x1: a.x, y1: a.y, x2: b.x, y2: b.y, w, dash });
  const arrow = (tip: Pt, ux: number, uy: number) =>
    prims.push({
      t: "fill",
      layer: DIM,
      pts: [tip, { x: tip.x - ux * ARROW - uy * 1.6, y: tip.y - uy * ARROW + ux * 1.6 }, { x: tip.x - ux * ARROW + uy * 1.6, y: tip.y - uy * ARROW - ux * 1.6 }],
    });

  /** Text centred on `mid`, turned by `angle`. */
  const centred = (mid: Pt, text: string, size: number, angle: number, role: TextRole, layer: string) => {
    const w = textWidth(text, size);
    const c = Math.cos((angle * Math.PI) / 180);
    const sn = Math.sin((angle * Math.PI) / 180);
    return { t: "text" as const, layer, text, size, angle, role, x: mid.x - (c * w) / 2 + sn * size * 0.33, y: mid.y - (sn * w) / 2 - c * size * 0.33 };
  };
  const isFree = (r: Rect, strict: boolean) =>
    !taken.some((t) => boxesOverlap(t, r)) && (!strict || (!soft.some((t) => boxesOverlap(t, r)) && !lines.some(([a, b]) => segmentHitsBox(a, b, r))));
  /** First candidate that is clear of everything, else first one clear of other text. `also` is only asked for in the first pass. */
  function place<T>(candidates: T[], boxOf: (c: T) => Rect, also: (c: T) => boolean = () => true): T | null {
    return candidates.find((c) => isFree(boxOf(c), true) && also(c)) ?? candidates.find((c) => isFree(boxOf(c), false)) ?? null;
  }

  // ---- geometry
  const bounds: Pt[] = [];
  const marked = new Set<string>();
  const cross = (c: Pt, half: number) => {
    const key = `${c.x.toFixed(2)},${c.y.toFixed(2)}`;
    if (marked.has(key)) return;
    marked.add(key);
    line(CENTER, { x: c.x - half, y: c.y }, { x: c.x + half, y: c.y }, 0.25);
    line(CENTER, { x: c.x, y: c.y - half }, { x: c.x, y: c.y + half }, 0.25);
  };
  for (const l of spec.geometry) {
    const dash = l.dashed ? [3, 2] : undefined;
    const w = l.dashed ? 0.45 : 0.9;
    for (const shape of l.shapes) {
      if (shape.kind === "line") {
        line(l.name, P(shape.a), P(shape.b), w, dash);
        lines.push([P(shape.a), P(shape.b)]);
        bounds.push(P(shape.a), P(shape.b));
      } else if (shape.kind === "poly") {
        shape.pts.forEach((p, i) => {
          const next = P(shape.pts[(i + 1) % shape.pts.length]!);
          line(l.name, P(p), next, w, dash);
          lines.push([P(p), next]);
        });
        bounds.push(...shape.pts.map(P));
      } else {
        const c = P(shape.c);
        const r = shape.r * s;
        if (shape.kind === "circle") {
          prims.push({ t: "circle", layer: l.name, x: c.x, y: c.y, r, w, dash });
          cross(c, r < 14 ? r + 2.5 : 7);
          if (!l.dashed) soft.push({ x0: c.x - r, x1: c.x + r, y0: c.y - r, y1: c.y + r });
        } else prims.push({ t: "arc", layer: l.name, x: c.x, y: c.y, r, a0: shape.a0, a1: shape.a1, w, dash });
        bounds.push({ x: c.x - r, y: c.y - r }, { x: c.x + r, y: c.y + r });
      }
    }
    for (const p of l.points) {
      cross(P(p), 4);
      bounds.push(P(p));
    }
  }
  for (const l of spec.geometry) {
    for (const t of l.texts) {
      const at = P(t.at);
      const text = plainText(t.text);
      const w = textWidth(text, LABEL_SIZE);
      const make = (dx: number, dy: number) => ({ t: "text" as const, layer: "LABELS", text, size: LABEL_SIZE, angle: 0, role: "label" as const, x: at.x + dx, y: at.y + dy });
      const tries = [make(0, 0), make(-w, 0)];
      for (let k = 1; k <= 12; k++) tries.push(make(0, k * 8), make(-w, k * 8), make(0, -k * 8), make(-w, -k * 8), make(k * 10, 0), make(-w - k * 10, 0));
      const chosen = place(tries, textBox) ?? make(0, 130);
      prims.push(chosen);
      taken.push(textBox(chosen));
      bounds.push({ x: textBox(chosen).x0, y: textBox(chosen).y0 }, { x: textBox(chosen).x1, y: textBox(chosen).y1 });
    }
  }
  if (bounds.length === 0) bounds.push({ x: 0, y: 0 });
  const g = {
    x0: Math.min(...bounds.map((p) => p.x)),
    x1: Math.max(...bounds.map((p) => p.x)),
    y0: Math.min(...bounds.map((p) => p.y)),
    y1: Math.max(...bounds.map((p) => p.y)),
  };

  // ---- ordinate dimensions: x values in a row under the part, y values in a column to its right
  for (const axis of ["x", "y"] as const) {
    const wanted = spec.dims.filter((d): d is Extract<DrawingDim, { kind: "ordinate" }> => d.kind === "ordinate" && d.axis === axis);
    if (wanted.length === 0) continue;
    const items: { at: Pt; text: string }[] = [{ at: { x: 0, y: 0 }, text: "0" }];
    for (const d of wanted) {
      const text = plainText(withNumber(d.label, dimNumber(d.at[axis])));
      const at = P(d.at);
      const same = items.find((i) => i.text === text && Math.abs(i.at[axis] - at[axis]) < 0.01);
      if (!same) items.push({ at, text });
      // one number per position: keep the point nearest the labels, so the extension line is short
      else if (axis === "x" ? at.y < same.at.y && same.text !== "0" : at.x > same.at.x && same.text !== "0") same.at = at;
    }
    const spots = spread(
      items.map((i) => i.at[axis]),
      DIM_SIZE * 1.3,
    );
    items.forEach((item, k) => {
      const spot = spots[k]!;
      const w = textWidth(item.text, DIM_SIZE);
      if (axis === "x") {
        const knee = g.y0 - 8;
        const end = g.y0 - 20;
        line(DIM, { x: item.at.x, y: item.at.y - 3 }, { x: item.at.x, y: knee }, 0.25);
        line(DIM, { x: item.at.x, y: knee }, { x: spot, y: end }, 0.25);
        lines.push([item.at, { x: item.at.x, y: knee }], [{ x: item.at.x, y: knee }, { x: spot, y: end }]);
        const prim = { t: "text" as const, layer: DIM, text: item.text, size: DIM_SIZE, angle: 90, role: "dim" as const, x: spot + DIM_SIZE * 0.33, y: end - 2 - w };
        prims.push(prim);
        taken.push(textBox(prim));
      } else {
        const knee = g.x1 + 8;
        const end = g.x1 + 20;
        line(DIM, { x: item.at.x + 3, y: item.at.y }, { x: knee, y: item.at.y }, 0.25);
        line(DIM, { x: knee, y: item.at.y }, { x: end, y: spot }, 0.25);
        lines.push([item.at, { x: knee, y: item.at.y }], [{ x: knee, y: item.at.y }, { x: end, y: spot }]);
        const prim = { t: "text" as const, layer: DIM, text: item.text, size: DIM_SIZE, angle: 0, role: "dim" as const, x: end + 2, y: spot - DIM_SIZE * 0.33 };
        prims.push(prim);
        taken.push(textBox(prim));
      }
    });
  }

  // ---- linear dimensions, short ones first so they sit closest to the part
  const linear = spec.dims.filter((d): d is Extract<DrawingDim, { kind: "linear" }> => d.kind === "linear").sort((p, q) => linearValue(p) - linearValue(q));
  for (const d of linear) {
    const value = linearValue(d);
    if (value < 0.005) continue;
    const a = P(d.a);
    const b = P(d.b);
    const sign = d.offset < 0 ? -1 : 1;
    const base = Math.max(Math.abs(d.offset) * s, 12);
    let ux = 1;
    let uy = 0;
    if (d.axis === "y") [ux, uy] = [0, 1];
    else if (d.axis === "aligned") [ux, uy] = [(b.x - a.x) / (value * s), (b.y - a.y) / (value * s)];
    // the direction the dimension line moves away from the points
    const [nx, ny] = d.axis === "x" ? [0, sign] : d.axis === "y" ? [sign, 0] : [-uy * sign, ux * sign];
    const reach = d.axis === "aligned" ? 0 : Math.max(a.x * nx + a.y * ny, b.x * nx + b.y * ny);
    const endsAt = (off: number): [Pt, Pt] => {
      const foot = (p: Pt): Pt => {
        const move = d.axis === "aligned" ? off : reach + off - (p.x * nx + p.y * ny);
        return { x: p.x + nx * move, y: p.y + ny * move };
      };
      const p = foot(a);
      const q = foot(b);
      return (q.x - p.x) * ux + (q.y - p.y) * uy >= 0 ? [p, q] : [q, p];
    };
    const text = plainText(withNumber(d.label, dimNumber(value)));
    let angle = (Math.atan2(uy, ux) * 180) / Math.PI;
    if (angle > 90.01) angle -= 180;
    if (angle < -89.99) angle += 180;
    const w = textWidth(text, DIM_SIZE);
    const len = value * s;
    const inside = len > w * 0.7;
    const candidates: { off: number; level: number; prim: Extract<Prim, { t: "text" }> }[] = [];
    for (let k = 0; k < 40; k++) {
      const off = base + k * 9;
      const [p, q] = endsAt(off);
      // alongside the line, on the side away from the part; short dimensions put the number past an end
      const mid = { x: (p.x + q.x) / 2 + nx * 5.5, y: (p.y + q.y) / 2 + ny * 5.5 };
      const past = (side: number) => ({
        x: (side > 0 ? q.x : p.x) + ux * side * (ARROW + 3 + w / 2),
        y: (side > 0 ? q.y : p.y) + uy * side * (ARROW + 3 + w / 2),
      });
      const slide = (f: number) => ({ x: mid.x + ux * f * len, y: mid.y + uy * f * len });
      const spotsHere = inside ? [mid, slide(0.28), slide(-0.28), past(1), past(-1)] : [past(1), past(-1), mid];
      for (const spot of spotsHere) candidates.push({ off, level: k, prim: centred(spot, text, DIM_SIZE, angle, "dim", DIM) });
    }
    // only go a few steps out to get clear of lines; further than that, sitting on a line reads better
    const clearLine = (c: { off: number; level: number }) => {
      const [p, q] = endsAt(c.off);
      return c.level < 8 && !taken.some((t) => segmentHitsBox(p, q, t));
    };
    const chosen = place(candidates, (c) => textBox(c.prim), clearLine) ?? candidates[candidates.length - 1]!;
    const [p, q] = endsAt(chosen.off);
    for (const [from, to] of [
      [a, p],
      [a, q],
      [b, p],
      [b, q],
    ] as const) {
      // join each measured point to the end of the dimension line that is straight out from it
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dx * ux + dy * uy) > 0.01 || dist < 3) continue;
      line(DIM, { x: from.x + (dx / dist) * 2, y: from.y + (dy / dist) * 2 }, { x: to.x + (dx / dist) * 3, y: to.y + (dy / dist) * 3 }, 0.25);
      lines.push([from, to]);
    }
    line(DIM, p, q);
    lines.push([p, q]);
    if (len > 2 * ARROW + 2) {
      arrow(p, -ux, -uy);
      arrow(q, ux, uy);
    } else {
      // too short for arrows inside: put them outside pointing in
      arrow(p, ux, uy);
      arrow(q, -ux, -uy);
      line(DIM, p, { x: p.x - ux * 10, y: p.y - uy * 10 });
      line(DIM, q, { x: q.x + ux * 10, y: q.y + uy * 10 });
    }
    prims.push(chosen.prim);
    taken.push(textBox(chosen.prim));
  }

  // ---- angles
  for (const d of spec.dims) {
    if (d.kind !== "angle") continue;
    const c = P(d.center);
    const span = d.toDeg - d.fromDeg;
    const text = plainText(withNumber(d.label, `${Math.abs(span).toFixed(1)}\xb0`));
    const from = Math.min(d.fromDeg, d.toDeg);
    const to = Math.max(d.fromDeg, d.toDeg);
    const base = Math.max(d.r * s, 18);
    const candidates: { r: number; prim: Extract<Prim, { t: "text" }> }[] = [];
    for (let k = 0; k < 16; k++) {
      const r = base + k * 6;
      for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
        const mid = ((from + (to - from) * f) * Math.PI) / 180;
        const out = r + 5 + (textWidth(text, DIM_SIZE) / 2) * Math.abs(Math.cos(mid));
        candidates.push({ r, prim: centred({ x: c.x + out * Math.cos(mid), y: c.y + out * Math.sin(mid) }, text, DIM_SIZE, 0, "dim", DIM) });
      }
    }
    const chosen = place(candidates, (x) => textBox(x.prim)) ?? candidates[candidates.length - 1]!;
    const r = chosen.r;
    prims.push({ t: "arc", layer: DIM, x: c.x, y: c.y, r, a0: from, a1: to, w: THIN });
    for (const [deg, sign] of [
      [from, -1],
      [to, 1],
    ] as const) {
      const rad = (deg * Math.PI) / 180;
      const tip = { x: c.x + r * Math.cos(rad), y: c.y + r * Math.sin(rad) };
      line(DIM, c, { x: c.x + (r + 3) * Math.cos(rad), y: c.y + (r + 3) * Math.sin(rad) }, 0.25);
      arrow(tip, -Math.sin(rad) * sign, Math.cos(rad) * sign);
    }
    prims.push(chosen.prim);
    taken.push(textBox(chosen.prim));
  }

  // ---- leaders
  for (const d of spec.dims) {
    if (d.kind !== "leader") continue;
    const at = P(d.at);
    const to = P(d.to);
    const text = plainText(d.text);
    const w = textWidth(text, DIM_SIZE);
    const side = to.x >= at.x ? 1 : -1;
    const make = (dx: number, dy: number) => ({ t: "text" as const, layer: DIM, text, size: DIM_SIZE, angle: 0, role: "dim" as const, x: (side > 0 ? to.x + 7 : to.x - 7 - w) + dx, y: to.y - DIM_SIZE * 0.33 + dy });
    const candidates = [make(0, 0)];
    for (let k = 1; k <= 30; k++) candidates.push(make(0, k * 8), make(0, -k * 8), make(side * k * 10, 0));
    const chosen = place(candidates, textBox) ?? candidates[candidates.length - 1]!;
    const knee = { x: side > 0 ? chosen.x - 6 : chosen.x + w + 6, y: chosen.y + DIM_SIZE * 0.33 };
    const dist = Math.hypot(knee.x - at.x, knee.y - at.y) || 1;
    line(DIM, at, knee);
    line(DIM, knee, { x: knee.x + side * 4, y: knee.y });
    arrow(at, (at.x - knee.x) / dist, (at.y - knee.y) / dist);
    prims.push(chosen);
    taken.push(textBox(chosen));
  }
  return prims;
}

export function primBounds(prims: Prim[]): Rect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of prims) {
    if (p.t === "line") {
      xs.push(p.x1, p.x2);
      ys.push(p.y1, p.y2);
    } else if (p.t === "circle" || p.t === "arc") {
      // an arc only needs its own stretch, not the whole circle
      const angles = p.t === "circle" ? [0, 90, 180, 270] : [p.a0, p.a1, ...[0, 90, 180, 270, 360, 450].filter((a) => a > p.a0 && a < p.a1)];
      for (const a of angles) {
        xs.push(p.x + p.r * Math.cos((a * Math.PI) / 180));
        ys.push(p.y + p.r * Math.sin((a * Math.PI) / 180));
      }
    } else if (p.t === "fill") {
      for (const q of p.pts) {
        xs.push(q.x);
        ys.push(q.y);
      }
    } else {
      const b = textBox(p);
      xs.push(b.x0, b.x1);
      ys.push(b.y0, b.y1);
    }
  }
  return xs.length ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) } : { x0: 0, x1: 0, y0: 0, y1: 0 };
}

export function shiftPrim(p: Prim, dx: number, dy: number): Prim {
  if (p.t === "line") return { ...p, x1: p.x1 + dx, x2: p.x2 + dx, y1: p.y1 + dy, y2: p.y2 + dy };
  if (p.t === "fill") return { ...p, pts: p.pts.map((q) => ({ x: q.x + dx, y: q.y + dy })) };
  return { ...p, x: p.x + dx, y: p.y + dy };
}

function wrap(text: string, size: number, width: number): string[] {
  const out: string[] = [];
  let row = "";
  for (const word of plainText(text).split(/\s+/)) {
    const next = row ? `${row} ${word}` : word;
    if (row && textWidth(next, size) > width) {
      out.push(row);
      row = word;
    } else row = next;
  }
  if (row) out.push(row);
  return out;
}

const MARGIN = 22;
const BLOCK_W = 236;
const BLOCK_H = 86;
const SCALE_BAR_H = 20;
export const DRAWN_BY = "5090 TorqueNados";
export const CHECK_NOTE = "Concept, check before cutting";

interface Chrome {
  prims: Prim[];
  /** places the drawing can go, roomiest first */
  areas: [Rect, Rect];
}

/** Border, title block, table and notes. */
function chrome(spec: DrawingSpec, size: { w: number; h: number }, scale: number, date: string): Chrome {
  const prims: Prim[] = [];
  const x0 = MARGIN;
  const x1 = size.w - MARGIN;
  const y0 = MARGIN;
  const y1 = size.h - MARGIN;
  const rule = (ax: number, ay: number, bx: number, by: number, w = 0.6) => prims.push({ t: "line", layer: "SHEET", x1: ax, y1: ay, x2: bx, y2: by, w });
  const write = (x: number, y: number, text: string, sizePt: number, bold = false, maxW = Infinity) => {
    const clean = plainText(text);
    const fit = Math.min(sizePt, (sizePt * maxW) / Math.max(textWidth(clean, sizePt, bold), 1));
    prims.push({ t: "text", layer: "SHEET", x, y, text: clean, size: fit, angle: 0, bold, role: "sheet" });
  };
  rule(x0, y0, x1, y0, 1.2);
  rule(x0, y1, x1, y1, 1.2);
  rule(x0, y0, x0, y1, 1.2);
  rule(x1, y0, x1, y1, 1.2);

  // title block, bottom right
  const bx = x1 - BLOCK_W;
  rule(bx, y0, bx, y0 + BLOCK_H, 1);
  rule(bx, y0 + BLOCK_H, x1, y0 + BLOCK_H, 1);
  for (const h of [62, 46, 30, 15]) rule(bx, y0 + h, x1, y0 + h);
  rule(bx + BLOCK_W / 2, y0 + 15, bx + BLOCK_W / 2, y0 + 46);
  write(bx + 6, y0 + 69, spec.title, 12, true, BLOCK_W - 12);
  write(bx + 6, y0 + 51, spec.view, 8.5, false, BLOCK_W - 12);
  write(bx + 6, y0 + 35, `Scale 1:${scale}`, 9, true);
  write(bx + BLOCK_W / 2 + 6, y0 + 35, "Units: inches", 8.5);
  write(bx + 6, y0 + 19.5, `Date: ${date}`, 8);
  write(bx + BLOCK_W / 2 + 6, y0 + 19.5, DRAWN_BY, 8);
  write(bx + 6, y0 + 4.5, CHECK_NOTE, 8, true);

  // notes above the title block
  const rows = [...spec.notes, "Print at actual size (100%) to keep the scale."].flatMap((n) => wrap(n, 6.5, BLOCK_W - 14).map((t, i) => (i === 0 ? `- ${t}` : `  ${t}`)));
  const notesH = rows.length * 8 + 16;
  rule(bx, y0 + BLOCK_H, bx, y0 + BLOCK_H + notesH);
  rule(bx, y0 + BLOCK_H + notesH, x1, y0 + BLOCK_H + notesH);
  write(bx + 6, y0 + BLOCK_H + notesH - 10, "Notes", 7.5, true);
  rows.forEach((t, i) => write(bx + 6, y0 + BLOCK_H + notesH - 20 - i * 8, t, 6.5));

  // table, bottom left
  let tableH = 0;
  if (spec.table && spec.table.rows.length > 0) {
    const { columns, rows: body, heading } = spec.table;
    const room = bx - x0 - 8;
    let fontSize = 7;
    const widths = (fs: number) => columns.map((c, i) => Math.max(textWidth(plainText(c), fs, true), ...body.map((r) => textWidth(plainText(r[i] ?? ""), fs))) + 8);
    const total = (w: number[]) => w.reduce((a, b) => a + b, 0);
    if (total(widths(fontSize)) > room) fontSize = (fontSize * room) / total(widths(fontSize));
    const w = widths(fontSize);
    const tw = total(w);
    const rowH = fontSize + 3.5;
    tableH = rowH * (body.length + 1) + 14;
    const top = y0 + tableH;
    write(x0 + 4, top - 10, heading, 8, true);
    const lineY = (i: number) => top - 14 - i * rowH;
    for (let i = 0; i <= body.length + 1; i++) rule(x0, lineY(i), x0 + tw, lineY(i), i === 1 ? 0.9 : 0.3);
    let x = x0;
    [0, ...w].forEach((cw) => {
      x += cw;
      rule(x, lineY(0), x, lineY(body.length + 1), 0.3);
    });
    [columns, ...body].forEach((row, i) => {
      let cx = x0;
      row.forEach((cell, k) => {
        write(cx + 4, lineY(i + 1) + 2.6, cell, fontSize, i === 0);
        cx += w[k] ?? 0;
      });
    });
  }

  const notesTop = y0 + BLOCK_H + notesH;
  const bottomLeft = y0 + tableH + SCALE_BAR_H;
  // Two places the drawing can go: full width above everything, or left of the notes column (narrower but taller).
  const wide: Rect = { x0: x0 + 8, x1: x1 - 8, y0: Math.max(notesTop + 6, bottomLeft), y1: y1 - 8 };
  const tall: Rect = { x0: x0 + 8, x1: bx - 8, y0: bottomLeft, y1: y1 - 8 };
  const size2 = (r: Rect) => (r.x1 - r.x0) * (r.y1 - r.y0);
  const areas: [Rect, Rect] = size2(tall) > size2(wide) ? [tall, wide] : [wide, tall];

  // scale bar, so a print can be checked with a ruler
  const inches = [1, 2, 5, 10, 20, 50].reduce((best, v) => ((v * 72) / scale <= 150 ? v : best), 1);
  const len = (inches * 72) / scale;
  const by = y0 + tableH + 8;
  rule(x0 + 8, by, x0 + 8 + len, by, 1);
  rule(x0 + 8, by - 3, x0 + 8, by + 3, 1);
  rule(x0 + 8 + len, by - 3, x0 + 8 + len, by + 3, 1);
  write(x0 + 14 + len, by - 2.5, `${inches} in on the robot`, 7);
  return { prims, areas };
}

function fitToPage(spec: DrawingSpec, pageSize: PageSize, date: string) {
  const size = PAGE_SIZES[pageSize];
  const smallest = DRAWING_SCALES[DRAWING_SCALES.length - 1]!;
  for (const scale of DRAWING_SCALES) {
    const prims = layoutModel(spec, 72 / scale);
    const b = primBounds(prims);
    const frame = chrome(spec, size, scale, date);
    const room = frame.areas.find((r) => b.x1 - b.x0 <= r.x1 - r.x0 && b.y1 - b.y0 <= r.y1 - r.y0);
    if (room || scale === smallest) return { size, scale, prims, b, frame, area: room ?? frame.areas[0], fits: room !== undefined };
  }
  throw new Error("There are no drawing scales to choose from");
}

/** One page: the biggest standard scale at which the drawing and all its dimensions fit. */
export function layoutSheet(spec: DrawingSpec, pageSize: PageSize, date: string): Sheet {
  const { size, scale, prims, b, frame, area, fits } = fitToPage(spec, pageSize, date);
  const dx = (area.x0 + area.x1) / 2 - (b.x0 + b.x1) / 2;
  const dy = (area.y0 + area.y1) / 2 - (b.y0 + b.y1) / 2;
  return { width: size.w, height: size.h, scale, fits, ptPerIn: 72 / scale, origin: { x: dx, y: dy }, prims: [...frame.prims, ...prims.map((p) => shiftPrim(p, dx, dy))] };
}

/**
 * DXF at full size in inches, same origin and layer names. `geometryOnly` leaves out every label and dimension.
 * Dimensions, labels and centre marks are on their own layers (DIMENSIONS, LABELS, CENTERMARKS) so CAD can hide them.
 */
export function drawingDxf(spec: DrawingSpec, geometryOnly: boolean): string {
  const geometry: Layer[] = spec.geometry.map((l) => ({ ...l, texts: [] }));
  if (geometryOnly) return toDxf(geometry);
  const sheet = layoutSheet(spec, "letter", "");
  const k = sheet.ptPerIn;
  const M = (x: number, y: number): Pt => ({ x: (x - sheet.origin.x) / k, y: (y - sheet.origin.y) / k });
  const layer = (name: string, color: number): Layer => ({ name, color, stroke: "#000000", shapes: [], points: [], texts: [] });
  const extra = { DIMENSIONS: layer("DIMENSIONS", 8), LABELS: layer("LABELS", 7), CENTERMARKS: layer("CENTERMARKS", 9) };
  for (const p of sheet.prims) {
    const to = p.layer === "DIMENSIONS" ? extra.DIMENSIONS : p.layer === "LABELS" ? extra.LABELS : p.layer === "CENTERMARKS" ? extra.CENTERMARKS : null;
    if (!to) continue;
    if (p.t === "line") to.shapes.push({ kind: "line", a: M(p.x1, p.y1), b: M(p.x2, p.y2) });
    else if (p.t === "arc") to.shapes.push({ kind: "arc", c: M(p.x, p.y), r: p.r / k, a0: p.a0, a1: p.a1 });
    else if (p.t === "fill") to.shapes.push({ kind: "poly", pts: p.pts.map((q) => M(q.x, q.y)) });
    // DXF text height is the height of a capital letter
    else if (p.t === "text") to.texts.push({ at: M(p.x, p.y), text: p.text.replace(/\xb0/g, " deg"), height: (p.size * 0.72) / k, angle: p.angle });
  }
  return toDxf([...geometry, ...Object.values(extra)]);
}
