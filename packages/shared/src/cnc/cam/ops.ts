/**
 * CAM operations: helical holes, area clearing (pockets / small cutouts / cleared big holes) and
 * tabbed profiles. All of them record moves into a PathBuilder. Tool-radius compensation is done
 * here by offsetting polygons (never G41/G42).
 */
import { CAM_TOL, HEIGHTS, TABS, TOOL } from "../machine";
import type { MaterialSpec } from "../materials";
import { PathBuilder } from "./builder";
import type { CutTag } from "./builder";
import { dist, offsetPolys, rdpRing, segmentInside, signedArea, simplifyRing, startNear } from "./geom";
import type { Poly, Pt } from "./geom";

const R = TOOL.radius;
const DEG = Math.PI / 180;
/** Steepest descent used where the tool is still in air (above the stock top or inside an already cleared pocket). DERIVED: 45 degrees. */
const AIR_TAN = 1;
/** Pitch per revolution of an in-air helix, inches. DERIVED. */
const AIR_PITCH = 0.05;
/** Sample spacing along a ring when planning a descent against the height map, inches. */
const PLAN_STEP = 0.01;
/**
 * The planner aims this far under the ramp limit: the G-code is written to 4 decimals, and on a short segment that
 * rounding alone adds up to a fraction of a degree, which must not push a line over the limit.
 */
const SLOPE_USE = 0.9;
/** Break points (plan kinks) closer than this to a ring vertex or to each other are dropped: the z along the ring is interpolated anyway. */
const MIN_SEGMENT = 0.015;
/** A descent steeper than this multiple of the ramp slope is a free-air drop (cut feed); anything shallower is a ramp (ramp feed). */
const AIR_SLOPE_FACTOR = 1.05;
/** Vertices of an offset curve closer to the chord than this are dropped (keeps files small; error << the 0.0005 chord tolerance). DERIVED. */
const PATH_EPS = 0.00015;

export interface OpEnv {
  b: PathBuilder;
  mat: MaterialSpec;
}

/** Cut levels from the surface z0 down to zBottom, in equal steps of at most `doc`. Returns the Z of each level. */
export function levels(z0: number, zBottom: number, doc: number): number[] {
  const depth = z0 - zBottom;
  if (depth <= 1e-9) return [];
  const n = Math.max(1, Math.ceil(depth / doc - 1e-9));
  const out: number[] = [];
  // 4 decimals, like the G-code: a level is one number everywhere it appears in the program
  for (let k = 1; k <= n; k++) out.push(Math.round((z0 - (depth * k) / n) * 1e4) / 1e4);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Round holes: helix with G2/G3 half circles
// ---------------------------------------------------------------------------------------------

/** Pitch per revolution for a helix of radius rho: min(DOC, ramp-angle limit) (lead's brief). */
export function helixPitch(rho: number, mat: MaterialSpec): number {
  const byAngle = 2 * Math.PI * rho * Math.tan(mat.rampAngleDeg * DEG);
  return Math.min(mat.doc, byAngle);
}

/** Revolutions a helix of radius rho needs to go down `depth` at the material ramp angle (review M7: no pitch floor any more). */
export function helixRevs(rho: number, depth: number, mat: MaterialSpec): number {
  return Math.max(1, Math.ceil(depth / helixPitch(rho, mat) - 1e-9));
}

/** Ring radii (tool centre) for boring a hole of cut diameter `dia`. Single ring when dia <= `helixOnlyMax`. */
export function holeRingRadii(dia: number, mat: MaterialSpec, helixOnlyMax: number): number[] {
  const rFinal = (dia - TOOL.diameter) / 2;
  if (rFinal <= 0) return [];
  if (dia <= helixOnlyMax) return [rFinal];
  const rho0 = Math.min(rFinal, R * 0.9);
  const n = Math.max(1, Math.ceil((rFinal - rho0) / mat.stepover - 1e-9));
  const out = [rho0];
  for (let i = 1; i <= n; i++) out.push(rho0 + ((rFinal - rho0) * i) / n);
  return out;
}

function helixBlocks(env: OpEnv, c: Pt, rho: number, cw: boolean, zFrom: number, zTo: number, pitch: number, f: number, tag: CutTag): void {
  const dz = zFrom - zTo;
  if (dz <= 1e-9) return;
  const revs = Math.max(1, Math.ceil(dz / pitch - 1e-9));
  const blocks = revs * 2;
  const b = env.b;
  for (let k = 1; k <= blocks; k++) {
    const z = zFrom - (dz * k) / blocks;
    const endX = k % 2 === 1 ? c[0] - rho : c[0] + rho;
    b.arc(endX, c[1], z, c[0], c[1], cw, f, tag);
  }
}

function flatCircle(env: OpEnv, c: Pt, rho: number, cw: boolean, z: number, f: number, tag: CutTag): void {
  env.b.arc(c[0] - rho, c[1], z, c[0], c[1], cw, f, tag);
  env.b.arc(c[0] + rho, c[1], z, c[0], c[1], cw, f, tag);
}

/**
  * Bore a round hole. The bit only drops through air down to what the height map says is really cut over the
 * opening (review H2: the pocket or counterbore the report claims is only trusted once it has been machined), then helixes into material at the ramp angle. `zBottom` is the bottom. Rings run from the centre
 * outwards; each ring is one helix to full depth, one flat circle, then out to the centre and up. Climb: the
 * finishing ring runs G2 (CW).
 */
export function boreHole(env: OpEnv, c: Pt, dia: number, zBottom: number, helixOnlyMax: number, tag: CutTag): void {
  const { b, mat } = env;
  // climb with M3 (spindle CW seen from above) = material on the RIGHT of travel: inside a hole that is CCW (G3)
  const cw = !mat.climb;
  const radii = holeRingRadii(dia, mat, helixOnlyMax);
  // what is really there: the highest material anywhere under the opening. Never trust the claim over the map.
  const real = Math.min(0, b.hm.surfaceUnderDisc(c[0], c[1], dia / 2));
  const z0 = real;
  for (let ri = 0; ri < radii.length; ri++) {
    const rho = radii[ri] as number;
    // the first ring plunges into virgin material (ramp feed); later rings only shave a stepover-wide crescent
    // per revolution at <= DOC, which is ordinary cutting (cut feed). DERIVED.
    const hf = ri === 0 ? mat.rampFeed : mat.feed;
    b.travelTo(c[0] + rho, c[1]);
    b.dropToEntry();
    let z: number = HEIGHTS.entryZ;
    if (z0 < z - 1e-6) {
      helixBlocks(env, c, rho, cw, z, z0, AIR_PITCH, mat.feed, tag);
      // helixBlocks ends on the opposite side after an odd number of half turns: whole revolutions only
      z = z0;
    }
    helixBlocks(env, c, rho, cw, z, zBottom, helixPitch(rho, mat), hf, tag);
    flatCircle(env, c, rho, cw, zBottom, mat.feed, tag);
    // exit to the centre of the cleared hole before going up (no dragging the bit along the wall)
    b.line(c[0], c[1], zBottom, mat.feed, tag);
    b.retract();
  }
}

/**
 * A shallow mark where a hole too small for the bit should be drilled by hand: a tiny helix 0.03 in deep, at the
 * ramp angle like everything else. The helix radius is 0.004, so the dimple is 0.133 wide: the size of the bit plus a hair,
 * a "tool-sized mark" for the independent simulator.
 */
export function spotMark(env: OpEnv, c: Pt): void {
  const { b, mat } = env;
  const rho = 0.004;
  const real = Math.min(0, b.hm.surfaceUnderDisc(c[0], c[1], rho));
  const z0 = real;
  b.travelTo(c[0] + rho, c[1]);
  b.dropToEntry();
  let z: number = HEIGHTS.entryZ;
  if (z0 < z - 1e-6) {
    helixBlocks(env, c, rho, true, z, z0, AIR_PITCH, mat.feed, "spot");
    z = z0;
  }
  helixBlocks(env, c, rho, true, z, z0 - SPOT_DEPTH, helixPitch(rho, mat), mat.rampFeed, "spot");
  env.b.line(c[0], c[1], z0 - SPOT_DEPTH, mat.rampFeed, "spot");
  b.retract();
}

/** How deep a hand-drill spot mark goes, inches. */
export const SPOT_DEPTH = 0.03;

// ---------------------------------------------------------------------------------------------
// Closed polyline path with an unwrapped arclength parameter
// ---------------------------------------------------------------------------------------------

export interface RingPath {
  pts: Pt[];
  /** cum[i] = arclength at pts[i]; cum[n] = len */
  cum: number[];
  len: number;
}

export function ringPath(pts: Pt[]): RingPath {
  const cum = [0];
  for (let i = 0; i < pts.length; i++) cum.push((cum[i] as number) + dist(pts[i] as Pt, pts[(i + 1) % pts.length] as Pt));
  return { pts, cum, len: cum[pts.length] as number };
}

export function pointAtS(rp: RingPath, s: number): Pt {
  let t = s % rp.len;
  if (t < 0) t += rp.len;
  let lo = 0;
  let hi = rp.pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((rp.cum[mid] as number) <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = rp.pts[lo] as Pt;
  const bpt = rp.pts[(lo + 1) % rp.pts.length] as Pt;
  const segLen = (rp.cum[lo + 1] as number) - (rp.cum[lo] as number);
  const u = segLen > 0 ? (t - (rp.cum[lo] as number)) / segLen : 0;
  return [a[0] + (bpt[0] - a[0]) * u, a[1] + (bpt[1] - a[1]) * u];
}

/** Rotate / insert so the ring starts at arclength s. */
export function ringStartingAt(rp: RingPath, s: number): Pt[] {
  const start = pointAtS(rp, s);
  const t = ((s % rp.len) + rp.len) % rp.len;
  const out: Pt[] = [start];
  const mids: { s: number; p: Pt }[] = [];
  for (let idx = 0; idx < rp.pts.length; idx++) {
    let cs = rp.cum[idx] as number;
    if (cs <= t + 1e-9) cs += rp.len;
    if (cs < t + rp.len - 1e-9) mids.push({ s: cs, p: rp.pts[idx] as Pt });
  }
  mids.sort((x, y) => x.s - y.s);
  for (const m of mids) out.push(m.p);
  return out;
}

/** Maximal straight stretches [s0, s1] of a ring (consecutive edges within `angTol` of collinear). */
export function straightRuns(rp: RingPath, angTol = 0.5 * DEG): [number, number][] {
  const n = rp.pts.length;
  const runs: [number, number][] = [];
  const dir = (i: number): number => {
    const a = rp.pts[i % n] as Pt;
    const c = rp.pts[(i + 1) % n] as Pt;
    return Math.atan2(c[1] - a[1], c[0] - a[0]);
  };
  const diff = (a: number, c: number): number => {
    let d = Math.abs(a - c);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  };
  let start = 0;
  for (let i = 1; i <= n; i++) {
    if (i === n || diff(dir(i - 1), dir(i)) > angTol) {
      runs.push([rp.cum[start] as number, rp.cum[i] as number]);
      start = i;
    }
  }
  return runs;
}

// ---------------------------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------------------------

/** A tab holds the part: tool centre stays at tab-top height for `half` either side of `centre`, ramping up before it and down after it. */
export interface Tab {
  centre: number;
}

export const TAB_HALF = (TABS.length + TOOL.diameter) / 2;

/**
 * Reach of a tab along the path, measured from its centre. Walking direction is increasing arclength.
 * `up`: the climb onto the tab (rising, so only TABS.rampLength long). `down`: the way back down. The down ramp
 * is a descent into the layer the previous level left, so it runs at the material ramp angle (review M2), which
 * makes it long: rise / tan(angle).
 */
export interface TabShape {
  up: number;
  down: number;
}

export const DEFAULT_TAB_SHAPE: TabShape = { up: TAB_HALF + TABS.rampLength, down: TAB_HALF + TABS.rampLength };

/**
 * The tab ramp shape for a profile whose lowest level is `rise` below the tab top.
 *
 * The way down off a tab runs at TABS.downAngleDeg (10 deg) at the material RAMP feed, for every material. That is
 * steeper than the entry ramp (2-3 deg) on purpose: an entry ramp starts a fresh slot in solid stock, while this
 * descent only drops one tab height (about 0.03 in) inside a path that the previous level has already slotted, so the
 * bit is cutting a thin wedge with the slot walls free on both sides. The climb up onto a tab goes into air and stays short.
 */
export function tabShapeFor(rise: number, _mat: MaterialSpec): TabShape {
  const tanT = Math.tan(TABS.downAngleDeg * DEG) * SLOPE_USE;
  return { up: TAB_HALF + TABS.rampLength, down: TAB_HALF + Math.max(TABS.rampLength, rise / tanT) };
}

const tanTabDown = (): number => Math.tan(TABS.downAngleDeg * DEG);

export interface TabPlan {
  tabs: Tab[];
  /** how many we wanted (lead's rule) */
  wanted: number;
}

/**
 * Spread tabs evenly, on straight runs away from corners and away from the ramp-in zone
 * [0, entryZone]. Lead's rule: count = max(4, ceil(perimeter / 6)). The flat top and the climb onto it need a
 * straight run; the long down ramp may follow the path round a corner (only Z changes there).
 */
export function planTabs(rp: RingPath, entryZone: number, minCount: number = TABS.minCount, shape: TabShape = DEFAULT_TAB_SHAPE): TabPlan {
  const wanted = Math.max(minCount, Math.ceil(rp.len / TABS.perimeterPerTab));
  const lo = entryZone + shape.up;
  const hi = rp.len - shape.down - 0.02;
  const runs = straightRuns(rp).filter(([a, c]) => c - a >= shape.up + TAB_HALF + 0.02);
  const tabs: Tab[] = [];
  const minGap = shape.up + shape.down + 0.05;
  const fits = (s: number): boolean => s >= lo && s <= hi && tabs.every((t) => Math.abs(t.centre - s) >= minGap);
  const onRun = (s: number): boolean => runs.some(([a, c]) => s - shape.up >= a - 1e-9 && s + TAB_HALF <= c + 1e-9);
  const step = 0.05;
  for (let i = 0; i < wanted; i++) {
    const target = ((i + 0.5) / wanted) * rp.len;
    const span = rp.len / wanted / 2;
    let best: number | null = null;
    for (let d = 0; d <= span; d += step) {
      for (const s of d === 0 ? [target] : [target - d, target + d]) {
        if (fits(s) && onRun(s)) {
          best = s;
          break;
        }
      }
      if (best !== null) break;
    }
    if (best === null) {
      // no straight run near: any legal spot near the target (curved parts)
      for (let d = 0; d <= span && best === null; d += step) {
        for (const s of d === 0 ? [target] : [target - d, target + d]) {
          if (fits(s)) {
            best = s;
            break;
          }
        }
      }
    }
    if (best !== null) tabs.push({ centre: best });
  }
  tabs.sort((a, c) => a.centre - c.centre);
  return { tabs, wanted };
}

/** Height of the tool path at arclength s (wrapped) for a level at zk with tabs rising to tabTop. */
function tabbedZ(s: number, len: number, zk: number, tabTop: number, tabs: Tab[], shape: TabShape): number {
  let z = zk;
  const t = ((s % len) + len) % len;
  for (const tab of tabs) {
    // signed distance along the walking direction, wrapped to (-len/2, len/2]
    let d = t - tab.centre;
    if (d > len / 2) d -= len;
    else if (d <= -len / 2) d += len;
    if (Math.abs(d) <= TAB_HALF + 1e-9) return tabTop;
    if (d < 0 && -d < shape.up) z = Math.max(z, tabTop - ((-d - TAB_HALF) / (shape.up - TAB_HALF)) * (tabTop - zk));
    else if (d > 0 && d < shape.down) z = Math.max(z, tabTop - ((d - TAB_HALF) / (shape.down - TAB_HALF)) * (tabTop - zk));
  }
  return Math.min(z, tabTop);
}

// ---------------------------------------------------------------------------------------------
// Walking a ring
// ---------------------------------------------------------------------------------------------

interface SpanOpts {
  zOf: (s: number) => number;
  /** kinks of the z profile: dropped when they sit right next to a ring vertex (the z is interpolated there anyway) */
  breaks: number[];
  /** places that must be emitted exactly (tab edges: the flat top is 0.375 long) */
  hardBreaks?: number[];
  f: number;
  tag: CutTag;
  tabTop: number | null;
  /** unwrapped arclength spans of the way down off a tab (steeper ramp allowed there) */
  tabDowns?: [number, number][];
}

/**
 * Feed from unwrapped arclength sA to sB, one G1 per ring vertex / breakpoint. A descent is a ramp (ramp feed)
 * unless it is steeper than the ramp angle, which the planner only allows through air (cut feed).
 */
function walk(env: OpEnv, rp: RingPath, sA: number, sB: number, o: SpanOpts): void {
  if (sB - sA < 1e-9) return;
  const tanBase = Math.tan(env.mat.rampAngleDeg * DEG);
  const tanOf = (a: number, c: number): number => {
    const m = (a + c) / 2;
    return (o.tabDowns ?? []).some(([x, y]) => m > x && m < y) ? tanTabDown() : tanBase;
  };
  const fixed: number[] = [];
  const wrapFrom = Math.floor(sA / rp.len);
  const wrapTo = Math.floor(sB / rp.len);
  for (let w = wrapFrom; w <= wrapTo; w++) for (const c of rp.cum) {
    const s = c + w * rp.len;
    if (s > sA + 1e-9 && s < sB - 1e-9) fixed.push(s);
  }
  for (const s of o.hardBreaks ?? []) if (s > sA + 1e-9 && s < sB - 1e-9) fixed.push(s);
  fixed.push(sB);
  const kept = [...fixed];
  const soft = [...o.breaks].filter((s) => s > sA + 1e-9 && s < sB - 1e-9).sort((a, c) => a - c);
  const dropped: number[] = [];
  for (const s of soft) {
    if (sA > s - MIN_SEGMENT || kept.some((k) => Math.abs(k - s) < MIN_SEGMENT)) dropped.push(s);
    else kept.push(s);
  }
  const ss = kept.sort((a, c) => a - c);
  // A dropped kink may only go if the straight line over it is still no steeper than the ramp limit (a kink where an air
  // drop turns into a ramp must stay, or the line through it dives into the material at the air slope).
  for (let guard = 0; guard < 8; guard++) {
    let added = false;
    for (const s of dropped) {
      if (ss.includes(s)) continue;
      let ia = 0;
      while (ia + 1 < ss.length && (ss[ia + 1] as number) < s) ia++;
      const a = ia === 0 && (ss[0] as number) > s ? sA : (ss[ia] as number) < s ? (ss[ia] as number) : sA;
      const c = ss.find((v) => v > s) ?? sB;
      const run = Math.max(dist(pointAtS(rp, a), pointAtS(rp, c)), 1e-9);
      if ((o.zOf(a) - o.zOf(c)) / run > tanOf(a, c)) {
        ss.push(s);
        ss.sort((x, y) => x - y);
        added = true;
      }
    }
    if (!added) break;
  }
  let prevS = sA;
  let prevP = pointAtS(rp, sA);
  for (const s of ss) {
    if (s - prevS < 1e-9) continue;
    const p = pointAtS(rp, s);
    const zPlanPrev = o.zOf(prevS);
    let z = o.zOf(s);
    const zCur = env.b.z;
    const isTab = o.tabTop !== null && Math.abs(z - o.tabTop) < 1e-6 && Math.abs(zCur - o.tabTop) < 1e-6;
    let f = o.f;
    const run = Math.max(dist(p, prevP), 1e-9);
    const tanA = tanOf(prevS, s);
    if (z < zPlanPrev - 1e-9 && (zPlanPrev - z) / run > tanA * AIR_SLOPE_FACTOR) {
      f = env.mat.feed; // a drop through air (the planner only plans these where it is free air)
    } else if (z < zCur - 1e-9) {
      // A ramp. The G-code has 4 decimals, and on a short segment that rounding alone can add a degree: round UP (shallower)
      // and never drop more than the ramp slope allows over this chord; a lag behind the plan is caught up on the next
      // long segment (the plan itself aims 10 % under the limit).
      z = Math.min(zCur, Math.ceil(Math.max(z, zCur - run * tanA * 0.995) * 1e4 - 1e-6) / 1e4);
      f = env.mat.rampFeed;
    }
    env.b.line(p[0], p[1], z, f, isTab ? "tab" : o.tag);
    prevS = s;
    prevP = p;
  }
}

interface DescentPt {
  s: number;
  z: number;
}

/** Douglas-Peucker on (s, z) so a planned descent is a handful of moves, not one per 0.01 in. */
function simplifyDescent(pts: DescentPt[], eps: number): DescentPt[] {
  if (pts.length <= 2) return pts;
  const first = pts[0] as DescentPt;
  const last = pts[pts.length - 1] as DescentPt;
  let worst = -1;
  let wi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i] as DescentPt;
    const t = (p.s - first.s) / (last.s - first.s);
    const dev = Math.abs(p.z - (first.z + (last.z - first.z) * t));
    if (dev > worst) {
      worst = dev;
      wi = i;
    }
  }
  if (worst <= eps) return [first, last];
  const left = simplifyDescent(pts.slice(0, wi + 1), eps);
  const right = simplifyDescent(pts.slice(wi), eps);
  return [...left, ...right.slice(1)];
}

/**
 * Plan the descent of one ring pass from zFrom at the ring start down to zTo, against what the height map says is
 * still there (review H1/H2). Rule per 0.01 in step: the bit may only drop steeper than the ramp angle while it
 * stays on or above the material under it (free air, e.g. inside a cleared pocket); otherwise it goes down at the
 * ramp angle. Never steeper into material, wherever the previous levels happened to leave the floor.
 * The map is read once before the pass, so on a second lap round a small ring it still shows the old (higher)
 * surface: that only makes the plan more careful.
 */
function planDescent(env: OpEnv, rp: RingPath, zFrom: number, zTo: number, tanA: number): DescentPt[] {
  const pts: DescentPt[] = [{ s: 0, z: zFrom }];
  if (zFrom - zTo <= 1e-9) return pts;
  let s = 0;
  let z = zFrom;
  const maxS = rp.len * 400 + 10;
  while (z > zTo + 1e-9 && s < maxS) {
    s += PLAN_STEP;
    const p = pointAtS(rp, s);
    const surf = env.b.hm.surfaceAt(p[0], p[1]);
    const base = z - PLAN_STEP * tanA * SLOPE_USE;
    let zn = base;
    if (surf <= z + 1e-9) zn = Math.min(base, Math.max(surf, z - PLAN_STEP * AIR_TAN));
    zn = Math.max(zTo, zn);
    pts.push({ s, z: zn });
    z = zn;
  }
  const out = simplifyDescent(pts, 0.0001);
  const lastPt = out[out.length - 1] as DescentPt;
  lastPt.z = zTo;
  return out;
}

function interpDescent(plan: DescentPt[], s: number): number {
  const last = plan[plan.length - 1] as DescentPt;
  if (s >= last.s) return last.z;
  for (let i = 1; i < plan.length; i++) {
    const b1 = plan[i] as DescentPt;
    if (s <= b1.s) {
      const a1 = plan[i - 1] as DescentPt;
      const t = b1.s - a1.s > 1e-12 ? (s - a1.s) / (b1.s - a1.s) : 1;
      return a1.z + (b1.z - a1.z) * t;
    }
  }
  return last.z;
}

interface TabCtx {
  tabTop: number;
  tabs: Tab[];
  shape: TabShape;
}

/**
 * From the ring start S (tool at S, z = zFrom): descend along the ring to zTo (planned against the height map),
 * then run flat to the next arrival at S. With tabs, the flat part rises over them.
 * Returns e = the part of the ring [0, e) whose floor is still sloped (needs a flat clean-up pass on the last level).
 */
function rampLoop(env: OpEnv, rp: RingPath, zFrom: number, zTo: number, tag: CutTag, tabs: TabCtx | null): number {
  const { mat } = env;
  const tanA = Math.tan(mat.rampAngleDeg * DEG);
  const plan = planDescent(env, rp, zFrom, zTo, tanA);
  const Ls = (plan[plan.length - 1] as DescentPt).s;
  const total = Math.max(Math.ceil(Ls / rp.len - 1e-9), 1) * rp.len;
  const breaks: number[] = plan.map((p) => p.s);
  const hardBreaks: number[] = [];
  const tabDowns: [number, number][] = [];
  const tabbed = tabs !== null && tabs.tabs.length > 0 && zTo < tabs.tabTop - 1e-9;
  if (tabbed && tabs) {
    for (let w = 0; w * rp.len < total + 1e-9; w++) {
      for (const tb of tabs.tabs) {
        for (const off of [-tabs.shape.up, -TAB_HALF, TAB_HALF, tabs.shape.down]) hardBreaks.push(tb.centre + off + w * rp.len);
        tabDowns.push([tb.centre + TAB_HALF + w * rp.len, tb.centre + tabs.shape.down + w * rp.len]);
      }
    }
  }
  const zOf = (s: number): number => {
    if (s <= Ls + 1e-12) return interpDescent(plan, s);
    return tabbed && tabs ? tabbedZ(s, rp.len, zTo, tabs.tabTop, tabs.tabs, tabs.shape) : zTo;
  };
  const o: SpanOpts = { zOf, breaks, hardBreaks, f: mat.rampFeed, tag, tabTop: tabbed && tabs ? tabs.tabTop : null, tabDowns };
  if (Ls > 0) walk(env, rp, 0, Ls, o);
  walk(env, rp, Ls, total, { ...o, f: mat.feed });
  return Ls > 0 ? Ls % rp.len : 0;
}

/** Entry: travel to the ring start at safe Z and come down to the entry height (in air). The descent itself is planned by rampLoop. */
function enterRing(env: OpEnv, rp: RingPath): number {
  const s = rp.pts[0] as Pt;
  env.b.travelTo(s[0], s[1]);
  env.b.dropToEntry();
  return HEIGHTS.entryZ;
}

/** Highest material still standing under a path, using the tight (checker-sized) footprint; used to start the levels where material really is. */
function surfaceAlong(env: OpEnv, rps: RingPath[]): number {
  let m = -Infinity;
  for (const rp of rps) {
    const n = Math.max(8, Math.ceil(rp.len / 0.25));
    for (let i = 0; i < n; i++) {
      const p = pointAtS(rp, (i / n) * rp.len);
      m = Math.max(m, env.b.hm.surfaceTight(p[0], p[1]));
    }
  }
  return Math.min(0, m);
}

// ---------------------------------------------------------------------------------------------
// Profile (outline, big holes, big cutouts)
// ---------------------------------------------------------------------------------------------

export interface ProfileResult {
  tabsPlaced: number;
  tabsWanted: number;
}

interface PreparedProfile {
  rp: RingPath;
  tabs: TabCtx | null;
  wanted: number;
}

/** Choose the ring start and place the tabs (no moves are made). */
function prepareProfile(env: OpEnv, ring: Poly, zBottom: number, tabThickness: number | null, plateBottom: number, minTabs: number): PreparedProfile {
  const { mat } = env;
  const tanA = Math.tan(mat.rampAngleDeg * DEG);
  let rp = ringPath(rdpRing(simplifyRing(ring), PATH_EPS));
  // start inside the longest straight run when there is one (not on a corner)
  const runs = straightRuns(rp).sort((a, c) => c[1] - c[0] - (a[1] - a[0]));
  const longest = runs[0];
  if (longest && longest[1] - longest[0] >= 0.9) rp = ringPath(ringStartingAt(rp, longest[0] + 0.1));
  if (tabThickness === null) return { rp, tabs: null, wanted: 0 };
  const tabTop = plateBottom + tabThickness;
  const shape = tabShapeFor(tabTop - zBottom, mat);
  // plan tabs evenly first, then start the ring (and its ramp-in) in the biggest gap between them
  const entryZone = (mat.doc + HEIGHTS.entryZ) / tanA;
  const rpBefore = rp;
  const plan0 = planTabs(rp, 0, minTabs, shape);
  const cs = plan0.tabs.map((tb) => tb.centre);
  let s0 = 0;
  if (cs.length > 0) {
    let bestGap = -1;
    for (let i = 0; i < cs.length; i++) {
      const from = (cs[i] as number) + shape.down;
      const to = i + 1 < cs.length ? (cs[i + 1] as number) - shape.up : (cs[0] as number) - shape.up + rp.len;
      if (to - from > bestGap) {
        bestGap = to - from;
        s0 = from + Math.min(0.05, Math.max(0, (to - from) / 4));
      }
    }
    rp = ringPath(ringStartingAt(rp, s0));
  }
  const shifted = cs.map((c) => ((c - s0) % rp.len + rp.len) % rp.len);
  // a tab inside the ramp-in zone would be skipped by the ramp: drop it (counted as missing)
  const kept = shifted.filter((c) => c - shape.up >= entryZone && c + shape.down <= rp.len - 0.02);
  let tabPlan: TabPlan = { tabs: kept.sort((x, y) => x - y).map((c) => ({ centre: c })), wanted: plan0.wanted };
  if (tabPlan.tabs.length < plan0.wanted) {
    // small rings: reserve the ramp-in zone first and fit what we can around it
    const alt = planTabs(rpBefore, entryZone, minTabs, shape);
    if (alt.tabs.length > tabPlan.tabs.length) {
      rp = rpBefore;
      tabPlan = alt;
    }
  }
  return { rp, tabs: { tabTop, tabs: tabPlan.tabs, shape }, wanted: tabPlan.wanted };
}

/** How many tabs a profile of this ring would get (nothing is cut). Used to decide between a tabbed profile and clearing a slug away. */
export function countProfileTabs(env: OpEnv, ring: Poly, zBottom: number, tabThickness: number, plateBottom: number, minTabs: number): number {
  return prepareProfile(env, ring, zBottom, tabThickness, plateBottom, minTabs).tabs?.tabs.length ?? 0;
}

/**
 * Cut one closed contour (already offset by the tool radius and wound for climb) level by level
 * with a ramp entry on every level. `tabThickness` null = no tabs. The levels start at the highest material
 * still standing under the ring (the stock top, or the floor of a pocket the report says is above it, once it
 * has been cut), `zBottom` = through depth.
 */
export function profile(env: OpEnv, ring: Poly, zBottom: number, tabThickness: number | null, plateBottom: number, tag: CutTag, minTabs: number = TABS.minCount): ProfileResult {
  const { b, mat } = env;
  const prep = prepareProfile(env, ring, zBottom, tabThickness, plateBottom, minTabs);
  const rp = prep.rp;
  const lv = levels(surfaceAlong(env, [rp]), zBottom, mat.doc);
  let zPrev = enterRing(env, rp);
  let lastE = 0;
  for (const zk of lv) {
    lastE = rampLoop(env, rp, zPrev, zk, tag, prep.tabs);
    zPrev = zk;
  }
  // flat clean-up of the sloped ramp zone on the last level (no tabs there by construction)
  if (lastE > 0) walk(env, rp, 0, lastE, { zOf: () => zBottom, breaks: [], f: mat.feed, tag, tabTop: null });
  b.retract();
  return { tabsPlaced: prep.tabs?.tabs.length ?? 0, tabsWanted: prep.wanted };
}

// ---------------------------------------------------------------------------------------------
// Area clearing (pockets, small cutouts, big holes that are cleared)
// ---------------------------------------------------------------------------------------------

/** Rings (tool centre paths) to clear polygon set P: offsets in by r + j*stepover, climb-wound. */
export function clearingRings(P: Poly[], mat: MaterialSpec): { rings: Poly[][]; reach: Poly[] } {
  const reach = offsetPolys(P, -R);
  const rings: Poly[][] = [];
  if (reach.length === 0) return { rings, reach };
  for (let j = 0; j < 400; j++) {
    const off = j === 0 ? reach : offsetPolys(P, -(R + j * mat.stepover));
    if (off.length === 0) break;
    rings.push(off.map((r) => rdpRing(simplifyRing(r), PATH_EPS)).filter((r) => r.length >= 3 && Math.abs(signedArea(r)) > 1e-7));
  }
  return { rings, reach };
}

/**
 * Walking direction for climb. M3 spins the bit clockwise seen from above; the tooth then enters at the
 * front of the cut (thickest chip) when the KEPT material is on the RIGHT of the direction of travel
 * (G41 = climb with M3). Clipper outers are CCW, holes CW. A ring that is the outer boundary of the
 * cut region has the kept material outside it: walking CCW puts the outside on the right.
 */
export function windForClimb(ring: Poly, climb: boolean): Poly {
  const ccw = signedArea(ring) > 0;
  // outer ring of a cut region (kept material outside): CCW for climb; island ring: CW for climb
  const isOuter = ccw; // clipper: positive = outer
  const wantCcw = climb ? isOuter : !isOuter;
  return ccw === wantCcw ? ring : [...ring].reverse();
}

export interface ClearResult {
  ok: boolean;
}

/**
 * Clear the region P (outer rings CCW, holes CW) down to zBottom, level by level. The levels start at the highest
 * material still standing in the region (stock top, or the floor of the pocket above it once that is cut).
 */
export function clearRegion(env: OpEnv, P: Poly[], zBottom: number, tag: CutTag): ClearResult {
  const { b, mat } = env;
  const { rings, reach } = clearingRings(P, mat);
  if (rings.length === 0) return { ok: false };
  // inner rings first (largest offset index), the wall ring last; nearest neighbour inside each group
  const sequence = (from: Pt): Poly[] => {
    const out: Poly[] = [];
    let cur: Pt = from;
    for (let j = rings.length - 1; j >= 0; j--) {
      const group = (rings[j] as Poly[]).map((r) => windForClimb(r, mat.climb));
      while (group.length > 0) {
        let bi = 0;
        let bd = Infinity;
        group.forEach((g, i) => {
          const d = dist(startNear(g, cur)[0] as Pt, cur);
          if (d < bd) {
            bd = d;
            bi = i;
          }
        });
        const pick = startNear(group.splice(bi, 1)[0] as Poly, cur);
        out.push(pick);
        cur = pick[0] as Pt;
      }
    }
    return out;
  };
  const z0 = surfaceAlong(env, rings.flat().map((r) => ringPath(r)));
  const lv = levels(z0, zBottom, mat.doc);
  for (let k = 0; k < lv.length; k++) {
    const zk = lv[k] as number;
    const last = k === lv.length - 1;
    const seq = sequence([b.x, b.y]);
    for (let ri = 0; ri < seq.length; ri++) {
      const rp = ringPath(seq[ri] as Poly);
      const s = rp.pts[0] as Pt;
      const down = b.z !== Number.POSITIVE_INFINITY && b.z < HEIGHTS.approachZ - 1e-9;
      let e: number;
      if (down && segmentInside([b.x, b.y], s, reach, 0.02)) {
        b.line(s[0], s[1], b.z, mat.feed, tag);
        e = rampLoop(env, rp, b.z, zk, tag, null);
      } else {
        // Re-entry: come down from the top and let the planner follow the height map: steep only through air
        // that is provably cut already, the ramp angle everywhere else (review H1).
        const zFrom = enterRing(env, rp);
        e = rampLoop(env, rp, zFrom, zk, tag, null);
      }
      if (last && e > 0) walk(env, rp, 0, e, { zOf: () => zk, breaks: [], f: mat.feed, tag, tabTop: null });
    }
  }
  b.retract();
  return { ok: true };
}

export { CAM_TOL };
