/** Projects a game piece in any pose onto a view, for drawing. Sizes in inches, screen y down. */
import { isFlat, type FlightFrame, type FlightPiece, type Vec3 } from "@frckickoff/shared";

export type Pt = [number, number];

export interface PieceDrawing {
  /** The silhouette. */
  outline: Pt[];
  /** Edges, end caps and holes seen on it. */
  lines: Pt[][];
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const at = (parts: [Vec3, number][]): Vec3 => parts.reduce<Vec3>((s, [v, k]) => [s[0] + v[0] * k, s[1] + v[1] * k, s[2] + v[2] * k], [0, 0, 0]);
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Convex hull, Andrew's monotone chain. */
export function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const turn = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Pt[]) => {
    const out: Pt[] = [];
    for (const q of list) {
      while (out.length > 1 && turn(out[out.length - 2]!, out[out.length - 1]!, q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(p), ...half([...p].reverse())];
}

/** A circle of radius r round `centre`, in the plane across `axis`. */
function ring(centre: Vec3, axis: Vec3, r: number): Vec3[] {
  const a = unit(axis);
  const u = unit(cross(a, Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const v = cross(a, u);
  return Array.from({ length: 33 }, (_, i) => {
    const t = (i * Math.PI) / 16;
    return at([[centre, 1], [u, r * Math.cos(t)], [v, r * Math.sin(t)]]);
  });
}

/** Pipes, discs, rings, boxes and cones. Balls and footballs are drawn as ellipses by the caller. */
export function solidDrawing(piece: FlightPiece, frame: FlightFrame, e1: Vec3, e2: Vec3): PieceDrawing {
  const flat = (p: Vec3): Pt => [dot(p, e1), -dot(p, e2)];
  const R = piece.diaIn / 2;
  if (piece.shape === "box") {
    const [f, w, h] = frame.body ?? [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const r = Math.min(piece.cornerIn ?? 0, piece.lengthIn / 2, R, piece.thickIn / 2);
    const signs = [-1, 1];
    const corner = (i: number, j: number, k: number) => at([[f, i * (piece.lengthIn / 2 - r)], [w, j * (R - r)], [h, k * (piece.thickIn / 2 - r)]]);
    const corners = signs.flatMap((i) => signs.flatMap((j) => signs.map((k) => flat(corner(i, j, k)))));
    const rounded = corners.flatMap(([x, y]) => Array.from({ length: 12 }, (_, i): Pt => [x + r * Math.cos((i * Math.PI) / 6), y + r * Math.sin((i * Math.PI) / 6)]));
    const edges = signs.flatMap((a) =>
      signs.flatMap((b) => [
        [corner(-1, a, b), corner(1, a, b)],
        [corner(a, -1, b), corner(a, 1, b)],
        [corner(a, b, -1), corner(a, b, 1)],
      ]),
    );
    return { outline: hull(rounded), lines: edges.map((e) => e.map(flat)) };
  }
  if (piece.shape === "cone") {
    const [axis, w, h] = frame.body ?? [[0, 0, 1], [0, 1, 0], [-1, 0, 0]];
    const half = piece.lengthIn / 2;
    const base = ([[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]] as const).map(([i, j]) => at([[axis, -half], [w, i * R], [h, j * R]]));
    const tip = ring(at([[axis, half]]), axis, piece.thickIn / 2);
    return { outline: hull([...base, ...tip].map(flat)), lines: [base.map(flat), tip.map(flat)] };
  }
  const half = (piece.shape === "pipe" ? piece.lengthIn : piece.thickIn) / 2;
  const axis = unit(frame.axis);
  const ends = [-half, half].map((k) => at([[axis, k]]));
  const outer = ends.map((c) => ring(c, axis, R));
  const holes = piece.holeIn > 0 && (piece.shape === "pipe" || isFlat(piece.shape)) ? ends.map((c) => ring(c, axis, piece.holeIn / 2)) : [];
  return { outline: hull(outer.flat().map(flat)), lines: [...outer, ...holes].map((l) => l.map(flat)) };
}
