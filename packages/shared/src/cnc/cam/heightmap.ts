/**
 * Removal height map used by the CAM itself (not the checker): every cutting move the PathBuilder
 * records is stamped into it, so the operations can ask "what is the highest material still under the
 * bit here?" before they descend. The grid, the rounding and the footprint are the same as the checker's
 * material model (verify/spec.ts checkDescents), but queries use a footprint one cell WIDER than the
 * checker's, so anything the CAM calls air is air for the checker too.
 *
 * Stamps use the move AS IT IS WRITTEN in the program (4 decimals, arcs cut into the same chords as the
 * checker), not the planner's full-precision numbers. A cell on the rim of the footprint flips in or out
 * on a difference of 0.00005 in; stamping the unrounded move could mark a cell as cut that the program
 * never cuts, and the planner would then drop steeply through it as if it were air.
 *
 * Heights are Z relative to the top of the stock (0 = untouched). Cells are allocated in 64 x 64 chunks
 * the first time they are touched, so a 46 x 48 in sheet costs nothing until the bit goes there.
 */
import { TOOL } from "../machine";

export const HM_CELL = 0.01;
const CHUNK = 64;
/** a stamp or a query is sampled along a move at this spacing, inches */
const SAMPLE = 0.005;
/** longest arc chord, the checker's step, radians */
const ARC_STEP = (2 * Math.PI) / 180;

/** A coordinate as the post writes it. */
const q4 = (v: number): number => Number(v.toFixed(4));

interface Off {
  i: number;
  j: number;
}

function discOffsets(radius: number): Off[] {
  const rc = Math.ceil(radius / HM_CELL);
  const out: Off[] = [];
  for (let i = -rc; i <= rc; i++) for (let j = -rc; j <= rc; j++) if (Math.hypot(i * HM_CELL, j * HM_CELL) <= radius + 1e-12) out.push({ i, j });
  return out;
}

export class HeightMap {
  private readonly chunks = new Map<number, Float32Array>();
  private readonly stampOffs = discOffsets(TOOL.radius);
  private readonly queryOffs = discOffsets(TOOL.radius + HM_CELL);
  /** the footprint the checker uses to judge engagement (rim cells ignored) */
  private readonly tightOffs = discOffsets(TOOL.radius - HM_CELL);

  private chunk(ci: number, cj: number, create: boolean): Float32Array | undefined {
    // chunk coordinates can be slightly negative (tool at the stock edge): shift into positive keys
    const key = (ci + 4096) * 8192 + (cj + 4096);
    let c = this.chunks.get(key);
    if (!c && create) {
      c = new Float32Array(CHUNK * CHUNK);
      this.chunks.set(key, c);
    }
    return c;
  }

  private get(i: number, j: number): number {
    const ci = Math.floor(i / CHUNK);
    const cj = Math.floor(j / CHUNK);
    const c = this.chunk(ci, cj, false);
    if (!c) return 0;
    return c[(j - cj * CHUNK) * CHUNK + (i - ci * CHUNK)] as number;
  }

  private lower(i: number, j: number, z: number): void {
    const ci = Math.floor(i / CHUNK);
    const cj = Math.floor(j / CHUNK);
    const c = this.chunk(ci, cj, true) as Float32Array;
    const k = (j - cj * CHUNK) * CHUNK + (i - ci * CHUNK);
    if ((c[k] as number) > z) c[k] = z;
  }

  /** Highest material under the bit centred at (x, y): the max over the footprint plus one cell. 0 = untouched stock top. */
  surfaceAt(x: number, y: number): number {
    const ci = Math.round(x / HM_CELL);
    const cj = Math.round(y / HM_CELL);
    let m = -Infinity;
    for (const o of this.queryOffs) {
      const v = this.get(ci + o.i, cj + o.j);
      if (v > m) m = v;
    }
    return m;
  }

  /** Same with the checker's smaller footprint: what is really under the bit, without the wall one cell away. */
  surfaceTight(x: number, y: number): number {
    const ci = Math.round(x / HM_CELL);
    const cj = Math.round(y / HM_CELL);
    let m = -Infinity;
    for (const o of this.tightOffs) {
      const v = this.get(ci + o.i, cj + o.j);
      if (v > m) m = v;
    }
    return m;
  }

  /** Highest material under a disc of radius `rad` around (x, y) (a hole's whole opening plus the bit). */
  surfaceUnderDisc(x: number, y: number, rad: number): number {
    const ci = Math.round(x / HM_CELL);
    const cj = Math.round(y / HM_CELL);
    const rc = Math.ceil((rad + TOOL.radius) / HM_CELL) + 1;
    let m = -Infinity;
    for (let i = -rc; i <= rc; i++) {
      for (let j = -rc; j <= rc; j++) {
        if (Math.hypot(i * HM_CELL, j * HM_CELL) > rad + TOOL.radius + HM_CELL) continue;
        const v = this.get(ci + i, cj + j);
        if (v > m) m = v;
      }
    }
    return m;
  }

  private stampAt(x: number, y: number, z: number): void {
    if (z >= 0) return;
    const ci = Math.round(x / HM_CELL);
    const cj = Math.round(y / HM_CELL);
    for (const o of this.stampOffs) this.lower(ci + o.i, cj + o.j, z);
  }

  /** The bit moves in a straight line (feed move) from a to b, Z linear. */
  stampLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    this.stampSegment(q4(ax), q4(ay), q4(az), q4(bx), q4(by), q4(bz));
  }

  private stampSegment(ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
    if (az >= 0 && bz >= 0) return;
    const n = Math.max(1, Math.ceil(Math.max(Math.hypot(bx - ax, by - ay), Math.abs(bz - az)) / SAMPLE));
    for (let q = 0; q <= n; q++) {
      const t = q / n;
      this.stampAt(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t);
    }
  }

  /** The bit moves along an arc (centre cx, cy) from a to b, Z linear in the angle (a helix when z changes). */
  stampArc(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, ccw: boolean): void {
    if (az >= 0 && bz >= 0) return;
    const x0 = q4(ax);
    const y0 = q4(ay);
    const z0 = q4(az);
    const x1 = q4(bx);
    const y1 = q4(by);
    const z1 = q4(bz);
    // the program holds the centre as I J from the arc start
    const ox = x0 + q4(cx - ax);
    const oy = y0 + q4(cy - ay);
    const r0 = Math.hypot(x0 - ox, y0 - oy);
    const r1 = Math.hypot(x1 - ox, y1 - oy);
    const a0 = Math.atan2(y0 - oy, x0 - ox);
    const a1 = Math.atan2(y1 - oy, x1 - ox);
    let sw = ccw ? a1 - a0 : a0 - a1;
    while (sw < 1e-9) sw += 2 * Math.PI;
    const steps = Math.max(2, Math.ceil(sw / ARC_STEP));
    let px = x0;
    let py = y0;
    let pz = z0;
    for (let k = 1; k <= steps; k++) {
      const a = a0 + ((ccw ? 1 : -1) * sw * k) / steps;
      const r = r0 + ((r1 - r0) * k) / steps;
      const x = ox + r * Math.cos(a);
      const y = oy + r * Math.sin(a);
      const z = z0 + ((z1 - z0) * k) / steps;
      this.stampSegment(px, py, pz, x, y, z);
      px = x;
      py = y;
      pz = z;
    }
  }
}
