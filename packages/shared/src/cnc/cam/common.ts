/** Shared CAM helpers for plate and tube drivers. */
import { CAM_TOL, TOOL } from "../machine";
import type { Finding } from "../types";
import type { CutTag, Item } from "./builder";
import { bboxOf, dist, differencePolys, offsetPolys, polysArea, signedArea } from "./geom";
import type { Poly, Pt } from "./geom";
import type { ToolpathPreview } from "../types";

export function mkFinding(code: string, severity: Finding["severity"], message: string, fix: string | null, at: Pt | null, featureId: string | null): Finding {
  return { code, severity, message, fix, rule: null, at, featureId };
}

/** One anchor + one action per feature, so a group can be ordered by nearest neighbour. */
export interface Task {
  anchor: Pt;
  run: () => void;
  /**
   * Depth the feature opens from (topDepth). Shallow features run before the deeper ones that sit on their floor
   * (review H2: a counterbore before the hole in its floor); order by nearest neighbour only inside one depth.
   */
  tier?: number;
}

/** Features whose opening depths differ by less than this are the same tier, inches. */
const TIER_STEP = 0.0005;

/** Shallow tier first; nearest-neighbour order inside a tier, starting from `from` (front-left of the part). */
export function orderTasks(tasks: Task[], from: Pt): Task[] {
  const tiers = [...new Set(tasks.map((t) => Math.round((t.tier ?? 0) / TIER_STEP)))].sort((a, b) => a - b);
  const out: Task[] = [];
  let cur = from;
  for (const tier of tiers) {
    const rest = tasks.filter((t) => Math.round((t.tier ?? 0) / TIER_STEP) === tier);
    while (rest.length > 0) {
      let bi = 0;
      let bd = Infinity;
      rest.forEach((t, i) => {
        const d = dist(t.anchor, cur);
        if (d < bd - 1e-12) {
          bd = d;
          bi = i;
        }
      });
      const t = rest.splice(bi, 1)[0] as Task;
      out.push(t);
      cur = t.anchor;
    }
  }
  return out;
}

export interface LeftoverReport {
  /** the feature can't be machined at all (narrower than the bit) */
  unreachable: boolean;
  /** area of leftover pieces that are bigger than a bit-radius corner, in^2 */
  bigLeftover: number;
  /** number of corner-sized leftover pieces */
  corners: number;
}

/**
 * Uncut material: compare the region with its morphological opening by the tool radius
 * (offset -r then +r). What the bit cannot reach is left over.
 */
export function leftover(region: Poly[]): LeftoverReport {
  const r = TOOL.radius;
  const eroded = offsetPolys(region, -r);
  if (eroded.length === 0) return { unreachable: true, bigLeftover: polysArea(region), corners: 0 };
  const opened = offsetPolys(eroded, r);
  const left = differencePolys(region, opened);
  let big = 0;
  let corners = 0;
  for (const p of left) {
    const a = signedArea(p);
    if (a <= 0) continue; // holes of leftover shapes: ignore
    if (a > CAM_TOL.cornerLeftoverArea) big += a;
    else if (a > CAM_TOL.leftoverArea) corners++;
  }
  return { unreachable: false, bigLeftover: big, corners };
}

/** Build the 2D preview from the recorded moves. */
export function previewFrom(items: Item[], stock: { x: number; y: number }, clampBand: number, partOutline: Pt[][]): ToolpathPreview {
  const cuts: ToolpathPreview["cuts"] = [];
  const rapids: Pt[][] = [];
  let cx = 0;
  let cy = 0;
  let started = false;
  let cur: { kind: CutTag; path: Pt[] } | null = null;
  let curRapid: Pt[] | null = null;
  const flush = (): void => {
    if (cur && cur.path.length > 1) cuts.push({ kind: cur.kind === "spot" ? "hole" : cur.kind, path: cur.path });
    cur = null;
  };
  const flushRapid = (): void => {
    if (curRapid && curRapid.length > 1) rapids.push(curRapid);
    curRapid = null;
  };
  for (const it of items) {
    if (it.type !== "move") continue;
    if (!started) {
      cx = it.x;
      cy = it.y;
      started = true;
      continue;
    }
    if (it.code === "G0") {
      flush();
      if (Math.hypot(it.x - cx, it.y - cy) > 1e-9) {
        if (!curRapid) curRapid = [[cx, cy]];
        curRapid.push([it.x, it.y]);
      }
    } else {
      flushRapid();
      const kind: CutTag = it.tag ?? "profile";
      if (!cur || cur.kind !== kind) {
        flush();
        cur = { kind, path: [[cx, cy]] };
      }
      if (it.code === "G1") cur.path.push([it.x, it.y]);
      else {
        const c: Pt = [cx + (it.i ?? 0), cy + (it.j ?? 0)];
        const r = Math.hypot(cx - c[0], cy - c[1]);
        const a0 = Math.atan2(cy - c[1], cx - c[0]);
        const a1 = Math.atan2(it.y - c[1], it.x - c[0]);
        let sw = it.code === "G3" ? a1 - a0 : a0 - a1;
        while (sw < 1e-9) sw += 2 * Math.PI;
        const n = Math.max(2, Math.ceil(sw / ((10 * Math.PI) / 180)));
        for (let k = 1; k <= n; k++) {
          const t = ((it.code === "G3" ? 1 : -1) * sw * k) / n;
          cur.path.push([c[0] + r * Math.cos(a0 + t), c[1] + r * Math.sin(a0 + t)]);
        }
      }
    }
    cx = it.x;
    cy = it.y;
  }
  flush();
  flushRapid();
  return { stock, clampBand, partOutline, cuts, rapids };
}

export { bboxOf };
