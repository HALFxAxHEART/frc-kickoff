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
/** Smallest helix pitch, so a tiny hole doesn't turn into hundreds of microscopic revolutions. DERIVED. */
const MIN_PITCH = 0.004;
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
  for (let k = 1; k <= n; k++) out.push(z0 - (depth * k) / n);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Round holes: helix with G2/G3 half circles
// ---------------------------------------------------------------------------------------------

/** Pitch per revolution for a helix of radius rho: min(DOC, ramp-angle limit) (lead's brief). */
export function helixPitch(rho: number, mat: MaterialSpec): number {
  const byAngle = 2 * Math.PI * rho * Math.tan(mat.rampAngleDeg * DEG);
  return Math.max(MIN_PITCH, Math.min(mat.doc, byAngle));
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
 * Bore a round hole. `z0` is the surface the hole opens from (0, or the floor of the pocket it sits
 * in), `zBottom` the bottom. Rings run from the centre outwards; each ring is one helix to full
 * depth, one flat circle, then out to the centre and up. Climb: the finishing ring runs G2 (CW).
 */
export function boreHole(env: OpEnv, c: Pt, dia: number, z0: number, zBottom: number, helixOnlyMax: number, tag: CutTag): void {
  const { b, mat } = env;
  // climb with M3 (spindle CW seen from above) = material on the RIGHT of travel: inside a hole that is CCW (G3)
  const cw = !mat.climb;
  const radii = holeRingRadii(dia, mat, helixOnlyMax);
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

/** A shallow mark where a hole too small for the bit should be drilled by hand. */
export function spotMark(env: OpEnv, c: Pt, z0: number): void {
  const { b, mat } = env;
  const rho = 0.01;
  b.travelTo(c[0] + rho, c[1]);
  b.dropToEntry();
  let z: number = HEIGHTS.entryZ;
  if (z0 < z - 1e-6) {
    helixBlocks(env, c, rho, true, z, z0, AIR_PITCH, mat.feed, "spot");
    z = z0;
  }
  helixBlocks(env, c, rho, true, z, z0 - 0.03, 0.015, mat.rampFeed, "spot");
  env.b.line(c[0], c[1], z0 - 0.03, mat.rampFeed, "spot");
  b.retract();
}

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

/** A tab holds the part: tool centre stays at tab-top height for `half` either side of `centre`, ramping over TABS.rampLength. */
export interface Tab {
  centre: number;
}

export const TAB_HALF = (TABS.length + TOOL.diameter) / 2;
const TAB_REACH = TAB_HALF + TABS.rampLength;

export interface TabPlan {
  tabs: Tab[];
  /** how many we wanted (lead's rule) */
  wanted: number;
}

/**
 * Spread tabs evenly, on straight runs away from corners and away from the ramp-in zone
 * [0, entryZone]. Lead's rule: count = max(4, ceil(perimeter / 6)).
 */
export function planTabs(rp: RingPath, entryZone: number, minCount: number = TABS.minCount): TabPlan {
  const wanted = Math.max(minCount, Math.ceil(rp.len / TABS.perimeterPerTab));
  const lo = entryZone + TAB_REACH;
  const hi = rp.len - TAB_REACH - 0.02;
  const runs = straightRuns(rp).filter(([a, c]) => c - a >= 2 * TAB_REACH + 0.02);
  const tabs: Tab[] = [];
  const minGap = 2 * TAB_REACH + 0.05;
  const fits = (s: number): boolean => s >= lo && s <= hi && tabs.every((t) => Math.abs(t.centre - s) >= minGap);
  const onRun = (s: number): boolean => runs.some(([a, c]) => s - TAB_REACH >= a - 1e-9 && s + TAB_REACH <= c + 1e-9);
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
function tabbedZ(s: number, len: number, zk: number, tabTop: number, tabs: Tab[]): number {
  let z = zk;
  const t = ((s % len) + len) % len;
  for (const tab of tabs) {
    const d = Math.abs(t - tab.centre);
    if (d <= TAB_HALF + 1e-9) return tabTop;
    if (d < TAB_REACH) z = Math.max(z, tabTop - ((d - TAB_HALF) / TABS.rampLength) * (tabTop - zk));
  }
  return Math.min(z, tabTop);
}

// ---------------------------------------------------------------------------------------------
// Walking a ring
// ---------------------------------------------------------------------------------------------

interface SpanOpts {
  zOf: (s: number) => number;
  breaks: number[];
  f: number;
  tag: CutTag;
  tabTop: number | null;
}

/** Feed from unwrapped arclength sA to sB, one G1 per ring vertex / breakpoint. */
function walk(env: OpEnv, rp: RingPath, sA: number, sB: number, o: SpanOpts): void {
  if (sB - sA < 1e-9) return;
  const ss: number[] = [];
  const wrapFrom = Math.floor(sA / rp.len);
  const wrapTo = Math.floor(sB / rp.len);
  for (let w = wrapFrom; w <= wrapTo; w++) for (const c of rp.cum) {
    const s = c + w * rp.len;
    if (s > sA + 1e-9 && s < sB - 1e-9) ss.push(s);
  }
  for (const s of o.breaks) if (s > sA + 1e-9 && s < sB - 1e-9) ss.push(s);
  ss.push(sB);
  ss.sort((a, c) => a - c);
  let prevS = sA;
  for (const s of ss) {
    if (s - prevS < 1e-9) continue;
    const p = pointAtS(rp, s);
    const z = o.zOf(s);
    const zPrev = o.zOf(prevS);
    const isTab = o.tabTop !== null && Math.abs(z - o.tabTop) < 1e-6 && Math.abs(zPrev - o.tabTop) < 1e-6;
    env.b.line(p[0], p[1], z, o.f, isTab ? "tab" : o.tag);
    prevS = s;
  }
}

/**
 * From the ring start S (tool at S, z = zFrom): ramp along the ring down to zTo at slope tanA,
 * then run flat to the next arrival at S. With tabs, the flat part rises over them.
 * Returns e = the part of the ring [0, e) whose floor is still sloped (needs a flat clean-up pass on the last level).
 */
function rampLoop(env: OpEnv, rp: RingPath, zFrom: number, zTo: number, tanA: number, tag: CutTag, tabs: { tabTop: number; tabs: Tab[] } | null): number {
  const { mat } = env;
  const drop = zFrom - zTo;
  const Ls = drop > 1e-9 ? drop / tanA : 0;
  const total = Math.max(Math.ceil(Ls / rp.len - 1e-9), 1) * rp.len;
  const breaks: number[] = [Ls];
  const tabbed = tabs !== null && tabs.tabs.length > 0 && zTo < tabs.tabTop - 1e-9;
  if (tabbed && tabs) {
    for (const tb of tabs.tabs) for (const off of [-TAB_REACH, -TAB_HALF, TAB_HALF, TAB_REACH]) breaks.push(tb.centre + off);
  }
  const zOf = (s: number): number => {
    if (s <= Ls + 1e-12) return Ls > 0 ? zFrom - (drop * s) / Ls : zTo;
    return tabbed && tabs ? tabbedZ(s, rp.len, zTo, tabs.tabTop, tabs.tabs) : zTo;
  };
  const o: SpanOpts = { zOf, breaks, f: mat.rampFeed, tag, tabTop: tabbed && tabs ? tabs.tabTop : null };
  if (Ls > 0) walk(env, rp, 0, Ls, o);
  walk(env, rp, Ls, total, { ...o, f: mat.feed });
  return Ls > 0 ? Ls % rp.len : 0;
}

/**
 * Entry without a straight plunge: travel to S at safe Z, drop to the entry height (in air), and
 * if the surface is below the stock top (a pocket floor) spiral down through the already-cleared
 * air at 45 degrees. Returns the Z the tool is at (still at S).
 */
function enterRing(env: OpEnv, rp: RingPath, zAir: number, tag: CutTag): number {
  const { b, mat } = env;
  const s = rp.pts[0] as Pt;
  b.travelTo(s[0], s[1]);
  b.dropToEntry();
  if (zAir >= HEIGHTS.entryZ - 0.01) return HEIGHTS.entryZ;
  const drop = HEIGHTS.entryZ - zAir;
  const Ls = drop / AIR_TAN;
  walk(env, rp, 0, Ls, { zOf: (t) => HEIGHTS.entryZ - (drop * t) / Ls, breaks: [], f: mat.feed, tag, tabTop: null });
  // finish the loop flat at the air floor so the real ramp starts from S
  const total = Math.ceil(Ls / rp.len) * rp.len;
  walk(env, rp, Ls, total, { zOf: () => zAir, breaks: [], f: mat.feed, tag, tabTop: null });
  return zAir;
}

// ---------------------------------------------------------------------------------------------
// Profile (outline, big holes, big cutouts)
// ---------------------------------------------------------------------------------------------

export interface ProfileResult {
  tabsPlaced: number;
  tabsWanted: number;
}

/**
 * Cut one closed contour (already offset by the tool radius and wound for climb) level by level
 * with a ramp entry on every level. `tabThickness` null = no tabs. `z0` = surface, `zBottom` = through depth.
 */
export function profile(env: OpEnv, ring: Poly, z0: number, zBottom: number, tabThickness: number | null, plateBottom: number, tag: CutTag, minTabs: number = TABS.minCount): ProfileResult {
  const { b, mat } = env;
  const tanA = Math.tan(mat.rampAngleDeg * DEG);
  let rp = ringPath(rdpRing(simplifyRing(ring), PATH_EPS));
  // start inside the longest straight run when there is one (not on a corner)
  const runs = straightRuns(rp).sort((a, c) => c[1] - c[0] - (a[1] - a[0]));
  const longest = runs[0];
  if (longest && longest[1] - longest[0] >= 0.9) rp = ringPath(ringStartingAt(rp, longest[0] + 0.1));
  const lv = levels(z0, zBottom, mat.doc);
  let tabPlan: TabPlan = { tabs: [], wanted: 0 };
  const tabTop = tabThickness !== null ? plateBottom + tabThickness : null;
  if (tabThickness !== null && tabTop !== null) {
    // plan tabs evenly first, then start the ring (and its ramp-in) in the biggest gap between them
    const entryZone = mat.doc / tanA;
    const rpBefore = rp;
    const plan0 = planTabs(rp, 0, minTabs);
    const cs = plan0.tabs.map((tb) => tb.centre);
    let s0 = 0;
    if (cs.length > 0) {
      let bestGap = -1;
      for (let i = 0; i < cs.length; i++) {
        const from = (cs[i] as number) + TAB_REACH;
        const to = i + 1 < cs.length ? (cs[i + 1] as number) - TAB_REACH : (cs[0] as number) - TAB_REACH + rp.len;
        if (to - from > bestGap) {
          bestGap = to - from;
          s0 = from + Math.min(0.05, Math.max(0, (to - from) / 4));
        }
      }
      rp = ringPath(ringStartingAt(rp, s0));
    }
    const shifted = cs.map((c) => ((c - s0) % rp.len + rp.len) % rp.len);
    // a tab inside the ramp-in zone would be skipped by the ramp: drop it (counted as missing)
    const kept = shifted.filter((c) => c - TAB_REACH >= entryZone + TABS.entryMargin * 0 && c + TAB_REACH <= rp.len - 0.02);
    tabPlan = { tabs: kept.sort((x, y) => x - y).map((c) => ({ centre: c })), wanted: plan0.wanted };
    if (tabPlan.tabs.length < plan0.wanted) {
      // small rings: reserve the ramp-in zone first and fit what we can around it
      const alt = planTabs(rpBefore, entryZone, minTabs);
      if (alt.tabs.length > tabPlan.tabs.length) {
        rp = rpBefore;
        tabPlan = alt;
      }
    }
  }
  const tabs = tabTop !== null ? { tabTop, tabs: tabPlan.tabs } : null;

  let zPrev = enterRing(env, rp, z0, tag);
  let lastE = 0;
  for (const zk of lv) {
    lastE = rampLoop(env, rp, zPrev, zk, tanA, tag, tabs);
    zPrev = zk;
  }
  // flat clean-up of the sloped ramp zone on the last level (no tabs there by construction)
  if (lastE > 0) walk(env, rp, 0, lastE, { zOf: () => zBottom, breaks: [], f: mat.feed, tag, tabTop: null });
  b.retract();
  return { tabsPlaced: tabPlan.tabs.length, tabsWanted: tabThickness !== null ? tabPlan.wanted : 0 };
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

/** Clear the region P (outer rings CCW, holes CW) from surface z0 down to zBottom, level by level. */
export function clearRegion(env: OpEnv, P: Poly[], z0: number, zBottom: number, tag: CutTag): ClearResult {
  const { b, mat } = env;
  const { rings, reach } = clearingRings(P, mat);
  if (rings.length === 0) return { ok: false };
  const tanA = Math.tan(mat.rampAngleDeg * DEG);
  const lv = levels(z0, zBottom, mat.doc);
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
  let zPrev = z0;
  let zPrev2 = z0;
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
        e = rampLoop(env, rp, b.z, zk, tanA, tag, null);
      } else {
        // Re-entry: the floor near the ring start can still be one level higher than zPrev (the previous
        // level's ramp zone), so only the part above z(k-2) is truly air; ramp the rest at the ramp angle.
        const zFrom = enterRing(env, rp, zPrev2, tag);
        e = rampLoop(env, rp, zFrom, zk, tanA, tag, null);
      }
      if (last && e > 0) walk(env, rp, 0, e, { zOf: () => zk, breaks: [], f: mat.feed, tag, tabTop: null });
    }
    zPrev2 = zPrev;
    zPrev = zk;
  }
  b.retract();
  return { ok: true };
}

export { CAM_TOL };
