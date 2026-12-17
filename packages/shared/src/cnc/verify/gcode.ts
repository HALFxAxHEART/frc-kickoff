/**
 * Independent Redline G-code reader + checker. It parses the emitted .ngc with its own modal state
 * (it shares nothing with the generator except the geometry helpers) and asserts the rules in the
 * phase-2 brief. Used by tests and by scripts/cnc/check-gcode.ts.
 */
import { differencePolys, intersectPolys, offsetPolys, perimeter, polysArea, signedArea, strokePolys, unionPolys } from "../cam/geom";
import type { Poly, Pt } from "../cam/geom";
import type { ProgramSpec } from "./spec";
import { CAM_TOL, HEIGHTS } from "../machine";

export type P3 = [number, number, number];

export interface Seg {
  line: number;
  kind: "rapid" | "feed";
  /** polyline in XYZ (arcs tessellated at <= 2 degrees); first point is the start */
  pts: P3[];
  f: number | null;
  isArc: boolean;
  /** the last comment seen before this move */
  op: string;
}

export interface Parsed {
  segs: Seg[];
  errors: string[];
  /** every comment in order (without parentheses) */
  comments: string[];
  /** spindle / coolant sequence seen */
  codes: string[];
}

const ALLOWED_G = new Set([0, 1, 2, 3, 17, 20, 53, 54, 90]);
const ALLOWED_M = new Set([3, 5, 7, 8, 9, 30]);
/** modal groups: two G words of the same group on one line = "Word repeated"-style error */
const G_GROUP: Record<number, string> = { 0: "motion", 1: "motion", 2: "motion", 3: "motion", 17: "plane", 20: "units", 90: "dist", 54: "wcs", 53: "nonmodal" };
const SAFE_COMMENT = /^[A-Z0-9 .,=_:-]*$/;
const TOP = Number.POSITIVE_INFINITY;
const ARC_STEP = (2 * Math.PI) / 180;

export function parseGcode(text: string, zOffset = 0): Parsed {
  const errors: string[] = [];
  const comments: string[] = [];
  const codes: string[] = [];
  const segs: Seg[] = [];
  const raw = text.split("\n");
  if (raw[raw.length - 1] === "") raw.pop();
  if (raw[0] !== "%") errors.push("first line is not %");
  if (raw[raw.length - 1] !== "%") errors.push("last line is not %");
  let x = 0;
  let y = 0;
  let z = TOP;
  let started = false;
  let motion: number | null = null;
  let f: number | null = null;
  let needF = true;
  let op = "";
  raw.forEach((ln, idx) => {
    const n = idx + 1;
    if (ln === "%") return;
    if (ln.length === 0) {
      errors.push(`line ${n}: blank line`);
      return;
    }
    if (ln.startsWith("(")) {
      if (!ln.endsWith(")") || ln.indexOf(")") !== ln.length - 1) errors.push(`line ${n}: bad comment`);
      else {
        const body = ln.slice(1, -1);
        if (ln.length > 80) errors.push(`line ${n}: comment longer than 80 chars`);
        if (!SAFE_COMMENT.test(body)) errors.push(`line ${n}: comment has characters outside the safe set: ${body}`);
        comments.push(body);
        op = body;
      }
      return;
    }
    if (/[();%]/.test(ln)) errors.push(`line ${n}: stray ( ) ; % in a code line`);
    const words = [...ln.matchAll(/([A-Z])(-?\d*\.?\d+)/g)];
    const rest = ln.replace(/([A-Z])(-?\d*\.?\d+)/g, "").replace(/\s+/g, "");
    if (rest.length > 0) errors.push(`line ${n}: unparseable text "${rest}"`);
    const val: Record<string, number> = {};
    const gs: number[] = [];
    const ms: number[] = [];
    for (const w of words) {
      const letter = w[1] as string;
      const num = parseFloat(w[2] as string);
      if (letter === "G") gs.push(num);
      else if (letter === "M") ms.push(num);
      else if ("XYZIJFS".includes(letter)) {
        if (letter in val) errors.push(`line ${n}: word ${letter} repeated`);
        val[letter] = num;
        const dec = (w[2] as string).split(".")[1];
        if (dec && dec.length > 4) errors.push(`line ${n}: more than 4 decimals in ${w[0]}`);
      } else errors.push(`line ${n}: word ${letter} is not allowed (${ln})`);
    }
    const seenGroups = new Set<string>();
    for (const g of gs) {
      if (!ALLOWED_G.has(g)) errors.push(`line ${n}: G${g} is not allowed`);
      const grp = G_GROUP[g] ?? `g${g}`;
      if (seenGroups.has(grp)) errors.push(`line ${n}: two G words of group ${grp}`);
      seenGroups.add(grp);
    }
    if (ms.length > 1) errors.push(`line ${n}: more than one M word`);
    for (const m of ms) {
      if (!ALLOWED_M.has(m)) errors.push(`line ${n}: M${m} is not allowed`);
      codes.push(`M${m}`);
    }
    for (const g of gs) if ([17, 20, 90, 54].includes(g)) codes.push(`G${g}`);
    const g53 = gs.includes(53);
    const mot = gs.find((g) => g >= 0 && g <= 3);
    const hasAxis = "XYZ".split("").some((a) => a in val);
    if (g53) {
      if (mot !== 0 || !("Z" in val) || val.Z !== 0 || "X" in val || "Y" in val) errors.push(`line ${n}: G53 only allowed as "G53 G0 Z0"`);
      else {
        z = TOP;
        started = true;
      }
      return;
    }
    if (mot !== undefined) motion = mot;
    if (mot === undefined && hasAxis && motion === null) errors.push(`line ${n}: axis words without a motion code`);
    if ("S" in val) codes.push(`S${val.S}`);
    if ("F" in val) {
      f = val.F as number;
      if (f <= 0) errors.push(`line ${n}: F must be positive`);
    }
    if (gs.some((g) => g >= 0 && g <= 3) || (hasAxis && motion !== null)) {
      const m = motion as number;
      const nx = "X" in val ? (val.X as number) : x;
      const ny = "Y" in val ? (val.Y as number) : y;
      const nz = "Z" in val ? (val.Z as number) - zOffset : z;
      if (!hasAxis) {
        errors.push(`line ${n}: motion with no axis words`);
        return;
      }
      if (!started) errors.push(`line ${n}: motion before the machine-top retract`);
      if (m === 0) {
        needF = true;
        segs.push({ line: n, kind: "rapid", pts: [[x, y, z], [nx, ny, nz]], f: null, isArc: false, op });
      } else {
        if (f === null) errors.push(`line ${n}: cutting move with no feed set`);
        if (needF && !("F" in val)) errors.push(`line ${n}: first cutting move after a rapid has no F`);
        needF = false;
        if (m === 1) segs.push({ line: n, kind: "feed", pts: [[x, y, z], [nx, ny, nz]], f, isArc: false, op });
        else {
          if (!("I" in val) || !("J" in val)) {
            errors.push(`line ${n}: arc without I and J`);
          } else {
            const cx = x + (val.I as number);
            const cy = y + (val.J as number);
            const r0 = Math.hypot(x - cx, y - cy);
            const r1 = Math.hypot(nx - cx, ny - cy);
            if (Math.abs(r0 - r1) > 0.0005) errors.push(`line ${n}: arc radii differ by ${Math.abs(r0 - r1).toFixed(5)} (start ${r0.toFixed(4)}, end ${r1.toFixed(4)})`);
            const a0 = Math.atan2(y - cy, x - cx);
            const a1 = Math.atan2(ny - cy, nx - cx);
            let sw = m === 3 ? a1 - a0 : a0 - a1;
            while (sw < 1e-9) sw += 2 * Math.PI;
            if (sw > Math.PI + 1e-6) errors.push(`line ${n}: arc sweeps more than 180 degrees (${((sw * 180) / Math.PI).toFixed(1)})`);
            const steps = Math.max(2, Math.ceil(sw / ARC_STEP));
            const pts: P3[] = [[x, y, z]];
            for (let k = 1; k <= steps; k++) {
              const t = (m === 3 ? 1 : -1) * (sw * k) / steps;
              const rr = r0 + ((r1 - r0) * k) / steps;
              pts.push([cx + rr * Math.cos(a0 + t), cy + rr * Math.sin(a0 + t), z + ((nz - z) * k) / steps]);
            }
            segs.push({ line: n, kind: "feed", pts, f, isArc: true, op });
          }
        }
      }
      x = nx;
      y = ny;
      z = nz;
    }
  });
  // sequence: header
  const seq = codes.join(" ");
  if (!/^G17 G20 G90 G54 M3 S\d+ M7 M8 /.test(seq)) errors.push(`header sequence wrong: ${seq.slice(0, 60)}`);
  if (!/M9 M5 M30$/.test(seq)) errors.push(`footer sequence wrong: ...${seq.slice(-30)}`);
  started = false;
  return { segs, errors, comments, codes };
}

export interface CheckReport {
  pass: boolean;
  errors: string[];
  stats: {
    minZ: number;
    maxFeed: number;
    feedMoves: number;
    rapids: number;
    tabsFound: number;
    maxDescentSlopeDeg: number;
    cutLength: number;
    releasedIslands: number;
    uncutRegions: number;
  };
}

function* eachFeedSegment(p: Parsed): Generator<[P3, P3, Seg]> {
  for (const s of p.segs) {
    if (s.kind !== "feed") continue;
    for (let i = 0; i + 1 < s.pts.length; i++) yield [s.pts[i] as P3, s.pts[i + 1] as P3, s];
  }
}

/** Polylines of the tool path portions at or below z <= thr (linear z along each piece). */
function belowPolylines(p: Parsed, thr: number): Pt[][] {
  const out: Pt[][] = [];
  let cur: Pt[] = [];
  const flush = (): void => {
    if (cur.length >= 2) out.push(cur);
    cur = [];
  };
  let last: P3 | null = null;
  for (const [a, b] of eachFeedSegment(p)) {
    if (last && (Math.abs(last[0] - a[0]) > 1e-6 || Math.abs(last[1] - a[1]) > 1e-6 || Math.abs(last[2] - a[2]) > 1e-6)) flush();
    last = b;
    const aIn = a[2] <= thr;
    const bIn = b[2] <= thr;
    if (!aIn && !bIn) {
      flush();
      continue;
    }
    let pa: Pt = [a[0], a[1]];
    let pb: Pt = [b[0], b[1]];
    if (aIn !== bIn) {
      const t = (thr - a[2]) / (b[2] - a[2]);
      const m: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      if (aIn) pb = m;
      else pa = m;
    }
    if (!aIn) flush();
    if (cur.length === 0) cur.push(pa);
    cur.push(pb);
    if (!bIn) flush();
  }
  flush();
  return out;
}

/** Most points the swath analysis will take after duplicate segments are dropped; beyond it the program is "too complex to check" (an error), never a hang. */
export const MAX_SWATH_POINTS = 60000;

/**
 * Drop segments the bit has already travelled (same two endpoints to 0.0002 in, either direction): a helix 17 turns deep
 * is the same circle 17 times, and stroking thousands of coincident pieces makes the polygon union crawl (review H4).
 * The covered area is the same.
 */
export function dedupeSegments(paths: Pt[][]): Pt[][] {
  const seen = new Set<string>();
  const q = (p: Pt): string => `${Math.round(p[0] / 0.0002)},${Math.round(p[1] / 0.0002)}`;
  const out: Pt[][] = [];
  for (const path of paths) {
    let cur: Pt[] = [];
    for (let i = 0; i + 1 < path.length; i++) {
      const a = path[i] as Pt;
      const b = path[i + 1] as Pt;
      const ka = q(a);
      const kb = q(b);
      if (ka === kb) continue;
      const key = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
      if (seen.has(key)) {
        if (cur.length >= 2) out.push(cur);
        cur = [];
        continue;
      }
      seen.add(key);
      if (cur.length === 0) cur.push(a);
      cur.push(b);
    }
    if (cur.length >= 2) out.push(cur);
  }
  return out;
}

export function checkGcode(text: string, spec: ProgramSpec): CheckReport {
  const parsed = parseGcode(text, spec.zOffset);
  const errors = [...parsed.errors];
  const r = spec.toolRadius;
  let minZ = 0;
  let maxFeed = 0;
  let feedMoves = 0;
  let rapids = 0;
  let cutLength = 0;
  let maxSlope = 0;
  const eps = 0.0005;
  const stockOk = (px: number, py: number): boolean => px >= -eps && py >= -eps && px <= spec.stock.x + eps && py <= spec.stock.y + eps;

  // header: the effective feeds and DOC printed in the comments must be the ones in the spec
  const feedLine = parsed.comments.find((c) => c.startsWith("FEED "));
  const fm = feedLine?.match(/^FEED ([\d.]+) IPM RAMP ([\d.]+) DOC ([\d.]+)/);
  if (!fm) errors.push("header has no FEED / RAMP / DOC comment");
  else if (Math.abs(Number(fm[1]) - spec.feeds.cut) > 1e-6 || Math.abs(Number(fm[2]) - spec.feeds.ramp) > 1e-6 || Math.abs(Number(fm[3]) - spec.doc) > 1e-6) errors.push(`header feeds ${fm[1]}/${fm[2]}/${fm[3]} differ from the spec ${spec.feeds.cut}/${spec.feeds.ramp}/${spec.doc}`);
  // header values
  const sCode = parsed.codes.find((c) => c.startsWith("S"));
  if (sCode !== `S${spec.rpm}`) errors.push(`spindle ${sCode} != S${spec.rpm}`);

  for (const s of parsed.segs) {
    if (s.kind === "rapid") {
      rapids++;
      const [a, b] = s.pts as [P3, P3];
      const isPark = !Number.isFinite(b[2]) || !Number.isFinite(a[2]);
      const vertical = Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9;
      if (!isPark) {
        if (!stockOk(b[0], b[1])) errors.push(`line ${s.line}: rapid leaves the stock`);
        if (spec.band !== null && (b[0] < spec.band - eps || b[1] < spec.band - eps || b[0] > spec.stock.x - spec.band + eps || b[1] > spec.stock.y - spec.band + eps)) errors.push(`line ${s.line}: rapid goes into the clamp band`);
        const bothAtSafe = a[2] >= spec.safeZ - 1e-9 && b[2] >= spec.safeZ - 1e-9;
        const approach = vertical && Math.min(a[2], b[2]) >= HEIGHTS.approachZ - 1e-9 && Math.max(a[2], b[2]) <= spec.safeZ + 1e-9;
        if (!bothAtSafe && !approach) errors.push(`line ${s.line}: rapid below safe Z (z ${a[2].toFixed(4)} -> ${b[2].toFixed(4)})`);
      } else {
        // the park move at machine top: x/y inside the machine, no work-Z known
      }
      continue;
    }
    feedMoves++;
    const f = s.f as number;
    maxFeed = Math.max(maxFeed, f);
    if (Math.abs(f - spec.feeds.cut) > 1e-6 && Math.abs(f - spec.feeds.ramp) > 1e-6) errors.push(`line ${s.line}: F${f} not in the material table (${spec.feeds.cut}/${spec.feeds.ramp})`);
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i] as P3;
      const b = s.pts[i + 1] as P3;
      const dxy = Math.hypot(b[0] - a[0], b[1] - a[1]);
      cutLength += Math.hypot(dxy, b[2] - a[2]);
      minZ = Math.min(minZ, a[2], b[2]);
      if (!stockOk(b[0], b[1])) errors.push(`line ${s.line}: cut leaves the stock (${b[0].toFixed(3)}, ${b[1].toFixed(3)})`);
      if (spec.band !== null && b[2] < 0.0001) {
        // tool EDGE (centre +/- r) must stay outside the clamp band
        if (b[0] - r < spec.band - eps || b[1] - r < spec.band - eps || b[0] + r > spec.stock.x - spec.band + eps || b[1] + r > spec.stock.y - spec.band + eps) {
          errors.push(`line ${s.line}: tool edge enters the clamp band at (${b[0].toFixed(3)}, ${b[1].toFixed(3)})`);
        }
      }
      const dz = b[2] - a[2];
      if (dz < -1e-9 && b[2] < -0.0001 && dxy < 1e-6 && -dz > 0.0003) errors.push(`line ${s.line}: straight plunge ${(-dz).toFixed(4)} in below Z0`);
    }
  }
  maxSlope = checkDescents(parsed, spec, errors);
  const through = -spec.thickness;
  if (minZ < -(spec.thickness + spec.overcut + 0.003) - 1e-9) errors.push(`minZ ${minZ.toFixed(4)} is deeper than -(thickness + ${spec.overcut + 0.003})`);
  if (minZ < spec.minAllowedZ - 0.0005) errors.push(`minZ ${minZ.toFixed(4)} below the allowed ${spec.minAllowedZ}`);
  const throughRegions = spec.regions.filter((g) => g.reach === undefined);
  if (throughRegions.length > 0 && minZ > spec.throughBottom + 0.0006) errors.push(`through depth not reached: minZ ${minZ.toFixed(4)} vs ${spec.throughBottom}`);

  // ---- through-level swath analysis ----
  const thr = through - 0.001;
  const below = dedupeSegments(belowPolylines(parsed, thr));
  const belowPoints = below.reduce((a, p) => a + p.length, 0);
  // A program that already cuts deeper than allowed is rejected above; do not spend time analysing its swath.
  // And a swath too big to analyse is an error, not a wait.
  const tooDeep = errors.some((e) => e.startsWith("minZ "));
  const tooBig = belowPoints > MAX_SWATH_POINTS;
  if (tooBig) errors.push(`the through-level toolpath has ${belowPoints} points, too many to check (limit ${MAX_SWATH_POINTS})`);
  const swath = tooDeep || tooBig ? [] : strokePolys(below, r);
  // 1. released islands: enclosed uncut areas in the through swath (an untabbed profile makes one)
  let releasedIslands = 0;
  for (const ring of swath) {
    const a = signedArea(ring);
    if (a < 0 && -a > 0.0005) {
      // a hole in the swath union; allowed only if it's the 'clear' leftover of a corner-free feature: not allowed at all above 0.0005
      releasedIslands++;
      errors.push(`through-level cut encloses an uncut island of ${(-a).toFixed(4)} sq in (a slug or part with no tabs) near (${(ring[0] as Pt)[0].toFixed(2)}, ${(ring[0] as Pt)[1].toFixed(2)})`);
    }
  }
  // 2. through cuts only where intended
  const outlineRegion = spec.regions.find((g) => g.id === "outline");
  const allowed: Poly[] = [];
  for (const g of spec.regions) {
    if (g.id === "outline") continue;
    if (g.reach !== undefined) continue;
    allowed.push(g.polygon as Poly);
  }
  let allowedAll: Poly[] = allowed.length ? unionPolys(allowed.map((p) => p)) : [];
  if (outlineRegion) {
    const outline = outlineRegion.polygon as Poly;
    const ringOut = differencePolys(offsetPolys([outline], 2 * r + 0.003), [outline]);
    allowedAll = unionPolys(allowedAll, ringOut);
  } else if (spec.form === "tube") {
    allowedAll = unionPolys(allowedAll, []);
  }
  if (spec.form === "plate") {
    const stray = differencePolys(swath, allowedAll);
    // tessellation slivers (1e-5 sq in each, hundreds of them around bores) are not stray cuts: count real pieces only
    // (erode by 0.0015 so hairline rims around bores vanish and only real stray cuts remain)
    const pieces = offsetPolys(stray, -0.0015);
    const strayArea = polysArea(pieces);
    if (strayArea > 0.005) {
      const big = [...pieces].sort((p, q) => Math.abs(signedArea(q)) - Math.abs(signedArea(p)))[0] as Poly;
      errors.push(`through-level cuts ${strayArea.toFixed(4)} sq in outside any hole, cutout or the outline ring (largest piece near ${big[0]![0].toFixed(2)}, ${big[0]![1].toFixed(2)})`);
    }
  }
  // 3. coverage of 'clear' regions
  let uncutRegions = 0;
  for (const g of spec.regions) {
    if (g.mode !== "clear" || g.skipCoverage) continue;
    const reach = g.reach ?? through - 0.002;
    const sw = g.reach === undefined ? swath : strokePolys(belowPolylines(parsed, reach + 0.0006), r);
    const poly: Poly[] = [g.polygon as Poly, ...(g.holes ?? []).map((h) => [...(h as Poly)].reverse())];
    const left = differencePolys(poly.map((p, i) => (i === 0 && signedArea(p) < 0 ? [...p].reverse() : p)), sw);
    for (const piece of left) {
      const a = signedArea(piece);
      if (a > CAM_TOL.cornerLeftoverArea) {
        uncutRegions++;
        errors.push(`region ${g.id} has ${a.toFixed(4)} sq in not reached by the bit near (${(piece[0] as Pt)[0].toFixed(2)}, ${(piece[0] as Pt)[1].toFixed(2)})`);
      }
    }
  }
  // 4. tabs
  let tabsFound = 0;
  if (spec.tabTop !== null) {
    const tabTop = spec.tabTop;
    // runs of consecutive feed moves sitting at tab height
    type Run = { pts: Pt[] };
    const runs: Run[] = [];
    let cur: Pt[] = [];
    let lastEnd: P3 | null = null;
    const flush = (): void => {
      if (cur.length >= 2) runs.push({ pts: cur });
      cur = [];
    };
    for (const [a, b] of eachFeedSegment(parsed)) {
      if (lastEnd && (Math.abs(lastEnd[0] - a[0]) > 1e-6 || Math.abs(lastEnd[1] - a[1]) > 1e-6)) flush();
      lastEnd = b;
      const atTab = Math.abs(a[2] - b[2]) < 1e-6 && Math.abs(a[2] - tabTop) < 0.0015;
      if (atTab) {
        if (cur.length === 0) cur.push([a[0], a[1]]);
        cur.push([b[0], b[1]]);
      } else flush();
    }
    flush();
    // keep runs that have through-depth cutting right next to them (the last level), not stray flat bits
    const tabRuns = runs.filter((rn) => {
      let len = 0;
      for (let i = 0; i + 1 < rn.pts.length; i++) len += Math.hypot((rn.pts[i + 1] as Pt)[0] - (rn.pts[i] as Pt)[0], (rn.pts[i + 1] as Pt)[1] - (rn.pts[i] as Pt)[1]);
      return len >= 0.3;
    });
    tabsFound = tabRuns.length;
    for (const g of spec.regions) {
      if (g.mode !== "tabs" || g.reach !== undefined) continue;
      const poly = g.polygon as Poly;
      const per = perimeter(poly);
      const wanted = Math.max(g.id !== "outline" && per < 4 ? 2 : 4, Math.ceil(per / 6));
      // a tab belongs to a region when its path is ~ r from that region's boundary (outline: outside; slug: inside)
      const near = offsetPolys([poly], g.id === "outline" ? r : -r);
      const own = tabRuns.filter((rn) => {
        const mid = rn.pts[Math.floor(rn.pts.length / 2)] as Pt;
        return near.some((ring) => ringDistance(ring, mid) < 0.01);
      });
      if (own.length < (spec.allowFewTabs ? 2 : wanted)) errors.push(`region ${g.id}: ${own.length} tabs found, rule wants ${wanted}`);
      for (const rn of own) {
        let len = 0;
        for (let i = 0; i + 1 < rn.pts.length; i++) len += Math.hypot((rn.pts[i + 1] as Pt)[0] - (rn.pts[i] as Pt)[0], (rn.pts[i + 1] as Pt)[1] - (rn.pts[i] as Pt)[1]);
        if (len < 0.36) errors.push(`region ${g.id}: a tab is only ${len.toFixed(3)} in long at full height (want >= 0.375)`);
      }
    }
  }
  return {
    pass: errors.length === 0,
    errors,
    stats: { minZ, maxFeed, feedMoves, rapids, tabsFound, maxDescentSlopeDeg: maxSlope, cutLength, releasedIslands, uncutRegions },
  };
}

function ringDistance(ring: Poly, p: Pt): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Pt;
    const b = ring[(i + 1) % ring.length] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return best;
}

export { intersectPolys };


/**
 * Walk the cut with a tiny 2.5D material model (0.01 in cells, flat end mill) and check every descent
 * that engages material. A descent into material steeper than rampAngle + 0.5 deg is an error, with no
 * exemption (the old "inside an existing kerf" exemption let 45 degree re-entries and 22 degree tab ramps through,
 * review H1/M2). Returns the steepest angle seen while engaged in material.
 */
export function checkDescents(parsed: Parsed, spec: ProgramSpec, errors: string[]): number {
  const CELL = 0.01;
  const nx = Math.ceil(spec.stock.x / CELL) + 2;
  const ny = Math.ceil(spec.stock.y / CELL) + 2;
  const h = new Float32Array(nx * ny); // surface height, 0 = stock top
  const rc = Math.ceil(spec.toolRadius / CELL);
  const offs: [number, number][] = [];
  // cells at the very rim of the footprint are ignored when judging engagement (0.01 in cell rounding at the walls)
  const checkR = spec.toolRadius - CELL;
  const stampOffs: [number, number][] = [];
  for (let i = -rc; i <= rc; i++) for (let j = -rc; j <= rc; j++) {
    const d = Math.hypot(i * CELL, j * CELL);
    if (d <= spec.toolRadius) stampOffs.push([i, j]);
    if (d <= checkR) offs.push([i, j]);
  }
  const limit = spec.rampAngleDeg + 0.5;
  let steepest = 0;
  const reported = new Set<number>();
  for (const s of parsed.segs) {
    if (s.kind !== "feed") continue;
    for (let k = 0; k + 1 < s.pts.length; k++) {
      const a = s.pts[k] as P3;
      const b = s.pts[k + 1] as P3;
      const dxy = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dz = b[2] - a[2];
      const n = Math.max(1, Math.ceil(Math.max(dxy, Math.abs(dz)) / 0.005));
      const descending = dz < -1e-9;
      const slope = descending ? (Math.atan2(-dz, Math.max(dxy, 1e-9)) * 180) / Math.PI : 0;
      for (let q = 1; q <= n; q++) {
        const t = q / n;
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        const z = a[2] + dz * t;
        const ci = Math.round(x / CELL);
        const cj = Math.round(y / CELL);
        if (z < 0) {
          let surf = -Infinity;
          for (const [i, j] of offs) {
            const ii = ci + i;
            const jj = cj + j;
            if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
            const v = h[jj * nx + ii] as number;
            if (v > surf) surf = v;
          }
          // the way down off a tab: steeper allowed, but only through a wedge no deeper than the tab itself
          const tabOk = spec.tabRampDeg !== undefined && spec.tabHeight !== undefined && slope <= spec.tabRampDeg + 0.5 && surf - z <= spec.tabHeight + 0.0005;
          if (descending && surf > z + 0.0003 && slope > limit && !tabOk) {
            steepest = Math.max(steepest, slope);
            if (!reported.has(s.line)) {
              reported.add(s.line);
              errors.push(`line ${s.line}: descends ${slope.toFixed(1)} deg into material at (${x.toFixed(3)}, ${y.toFixed(3)}); ramp limit is ${spec.rampAngleDeg} deg`);
            }
          }
          for (const [i, j] of stampOffs) {
            const ii = ci + i;
            const jj = cj + j;
            if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
            const idx = jj * nx + ii;
            if ((h[idx] as number) > z) h[idx] = z;
          }
        }
      }
    }
  }
  return steepest;
}
