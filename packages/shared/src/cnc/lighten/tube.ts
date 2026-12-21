/**
 * 6b tube pattern generator (shared TS, pure, deterministic; browser and server).
 *
 * Face frame = report.ts: x along the tube from the START end (against the jig stop), y across the face from its front
 * edge, seen from outside. faceWidth = width for top/bottom, height for front/back.
 *
 * Rules:
 *  - usable x = [max(startOffset, MACHINE.tubeKeepOutStart), length - max(endOffset, MACHINE.tubeKeepOutEnd)]. The side
 *    clamps press on the tube's sides and the whole top face is cut (the student checks the spindle clears every clamp), so there are NO clamp no-cut gaps (phase 7);
 *    clampX is a setup note only.
 *  - Round / slot / triangle features lie wholly inside the usable range.
 *  - The pattern is centred in the range so it looks deliberate. Grid holes sit exactly on x = k x 0.5, rows
 *    centred across the face on 0.5 spacing.
 *  - Nothing nearer than edgeMargin to a face edge (the tube's corners are rounded), webs >= LIGHTEN_MIN.rib.
 */
import { CLEAR_CUTOUT_MAX_AREA, HEIGHTS, MACHINE, TOOL } from "../machine";
import { MATERIALS } from "../materials";
import type { Loop, Point2, TubeFaceName } from "../report";
import { isFarEndX, sortTubeFaces, tubeStepInstruction, tubeSteps } from "../tubeSetup";
import type { TubeStep } from "../tubeSetup";
import { polyToLoop, roundedTriangleLoop, slotLoop } from "./arcs";
import { difference, intersect, loopPoly, disc, offset, rectPoly, signedArea, strokes, union } from "./geo";
import { planTexts, tubeTextItem } from "./textPlace";
import { PLUG_HOLE_FROM_END, PLUG_PARTS, PLUG_WALL_HOLE, plugBoltYs, plugFor } from "./plugData";
import { vendorFitProblem } from "./vendorTubes";
import type { Poly, Pt } from "./geo";
import { CLAMP_GAP_MIN, DENSITY_LB_PER_IN3, LIGHTEN_LIMITS, LIGHTEN_MIN, tubeSpecSchema } from "./contract";
import type { BuildTube, DefaultTubeSpec, LightenIssue, LightenStats, TextCut, TubeFaceFeatures, TubeFaceSpec, TubeSpec } from "./contract";

/** The 1/2 in hole grid of pre-drilled FRC tube (AndyMark, WCP, REV: research-patterns.md section 3). */
export const TUBE_GRID = 0.5;
/** Hole size of that grid: #10 clearance (AndyMark 0.201). */
const GRID_HOLE = 0.201;
/** Clamp plates bolt to jig inserts at cx +- 2, which are odd whole inches (build_jig.py CLAMP_XS). */

/**
 * Outer corner radius assumed for the generated tube and for the volume numbers. DERIVED (no vendor drawing was readable,
 * research-patterns.md section 5): 1/8 wall box tube has about a 1/8 in outer radius (CAM FACE_EDGE_MARGIN uses the same),
 * 1/16 wall tube about 1/16.
 */
export function tubeOuterRadius(wall: number): number {
  return wall >= 0.11 ? 0.125 : 0.0625;
}

const issue = (code: string, severity: LightenIssue["severity"], message: string, at: Point2 | null = null, face?: TubeFaceName): LightenIssue => (face ? { code, severity, message, at, face } : { code, severity, message, at });

const round6 = (x: number): number => Math.round(x * 1e6) / 1e6;

/* ------------------------------------------------------------------------------------------------------------------
 * Defaults
 * ---------------------------------------------------------------------------------------------------------------- */

/**
 * Default: the most common FRC thing, #10 holes (0.201) on the 1/2 in grid, on all four faces. 2x1: 3 rows across the 2 in
 * faces, 1 row on the 1 in faces; 1x1: 1 row. 1/8 wall. First hole at x = 0.5 (the jig keeps 0.5 from the stop end), last
 * hole at least 1 in from the far end (MACHINE.tubeKeepOutEnd); edge margin 0.125 (rounded corners).
 */
export const defaultTubeSpec: DefaultTubeSpec = (size, length) => {
  const width = size === "2x1" ? 2 : 1;
  const faceFor = (face: TubeFaceName): TubeFaceSpec => ({
    face,
    pattern: { kind: "grid_holes", diameter: GRID_HOLE, rows: (face === "top" || face === "bottom" ? width : 1) >= 2 ? 3 : 1, every: 1 },
    startOffset: MACHINE.tubeKeepOutStart,
    endOffset: MACHINE.tubeKeepOutEnd,
    edgeMargin: 0.125,
  });
  const faces = (["top", "front", "bottom", "back"] as const).map(faceFor);
  const len = Math.min(MACHINE.maxTubeLength, Math.max(2, length));
  return { version: 1, name: `${size} tube`, width, height: 1, wall: 0.125, length: len, faces, clampX: defaultClampX(len, faces) };
};

/** Usable pattern range of one face spec. */
function usableRange(length: number, f: TubeFaceSpec): [number, number] {
  return [Math.max(f.startOffset, MACHINE.tubeKeepOutStart), length - Math.max(f.endOffset, MACHINE.tubeKeepOutEnd)];
}

/**
 * Clamp positions (a setup note only; the clamps press the tube's sides). Rules (the jig fixes the first two):
 *  - centres are ODD whole inches (clamp plates bolt to inserts at cx +- 2),
 *  - 2 clamps up to 24 in of tube, 3 beyond,
 *  - at the balanced spots (1/4 and 3/4 of the length; 1/6, 1/2, 5/6 for three), moved to the nearest odd inch that is
 *    1 in from the ends and CLAMP_GAP_MIN from the previous clamp.
 */
export function defaultClampX(length: number, _faces?: TubeFaceSpec[]): number[] {
  const n = length <= 24 ? 2 : 3;
  const aims = n === 2 ? [length / 4, (3 * length) / 4] : [length / 6, length / 2, (5 * length) / 6];
  const out: number[] = [];
  for (const aim of aims) {
    const prev = out[out.length - 1];
    const lo = Math.max(1, prev === undefined ? 1 : prev + CLAMP_GAP_MIN);
    const hi = Math.max(1, Math.floor(length - 1));
    let best: number | null = null;
    for (let cx = lo; cx <= hi; cx++) {
      if (cx % 2 === 0) continue;
      if (best === null || Math.abs(cx - aim) < Math.abs(best - aim)) best = cx;
    }
    if (best !== null) out.push(best);
    else {
      let cx = Math.max(1, Math.round(aim));
      if (cx % 2 === 0) cx += 1;
      out.push(Math.min(Math.max(1, Math.floor(length)), prev === undefined ? cx : Math.max(cx, prev + 2)));
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------
 * Patterns
 * ---------------------------------------------------------------------------------------------------------------- */

interface FaceBuild {
  holes: { center: Point2; diameter: number }[];
  loops: Loop[];
  /** thinnest web the pattern leaves between its own features (null = none) */
  web: number | null;
  /** total area removed, sq in */
  area: number;
}

/** How many features of extent `w` at `pitch` fit in a stretch of length `len`, and where the first one's centre is, centred. */
function fitRun(s0: number, s1: number, w: number, pitch: number): { n: number; first: number } {
  const len = s1 - s0;
  if (len + 1e-9 < w) return { n: 0, first: 0 };
  const n = Math.floor((len - w) / pitch + 1e-9) + 1;
  const span = (n - 1) * pitch + w;
  return { n, first: s0 + (len - span) / 2 + w / 2 };
}

/**
 * Width of the base half (u) of a truss triangle so neighbours of opposite orientation leave a perpendicular web of
 * `rib`: horizontal centre spacing p = u + rib * sqrt(h^2 + u^2) / h, solved for u.
 */
function trussHalfBase(h: number, p: number, rib: number): number | null {
  if (h <= rib) return null;
  const u = (p * h * h - h * rib * Math.sqrt(h * h + p * p - rib * rib)) / (h * h - rib * rib);
  return u > 0 && u < p ? u : null;
}

/**
 * Rib centre lines of the rib-and-pocket patterns, in the usable box [a, b] x [y0, y1]. null = the pitch is too big for
 * the length. Bays are `pitch` long, centred in the box.
 */
type RibKind = "diamonds" | "x_truss" | "chevrons" | "double_triangles" | "nested_triangles";
function ribPaths(kind: RibKind, a: number, b: number, y0: number, y1: number, pitch: number): Pt[][] | null {
  const bays = Math.floor((b - a) / pitch + 1e-9);
  if (bays < 1) return null;
  const xs = (b - a - bays * pitch) / 2 + a;
  const ym = (y0 + y1) / 2;
  const p: Pt[][] = [];
  const x = (k: number): number => xs + k * pitch;
  if (kind === "chevrons") {
    // arrow heads: each rib goes bottom -> middle -> top, bent by half the face height
    const sh = (y1 - y0) / 2;
    for (let k = 0; k <= bays; k++) p.push([[x(k), y0], [x(k) + sh, ym], [x(k), y1]]);
    return p;
  }
  if (kind === "x_truss") {
    for (let k = 0; k <= bays; k++) p.push([[x(k), y0], [x(k), y1]]);
    for (let k = 0; k < bays; k++) p.push([[x(k), y0], [x(k + 1), y1]], [[x(k), y1], [x(k + 1), y0]]);
    return p;
  }
  if (kind === "diamonds") {
    // both diagonal families run the whole box; they cross every half pitch
    for (let k = 0; k < bays; k++) {
      p.push([[x(k), y0], [x(k) + pitch / 2, y1]], [[x(k) + pitch / 2, y0], [x(k + 1), y1]]);
      p.push([[x(k), y1], [x(k) + pitch / 2, y0]], [[x(k) + pitch / 2, y1], [x(k + 1), y0]]);
    }
    return p;
  }
  // double_triangles / nested_triangles: Warren zigzag, lows on y0 at even k, highs on y1 at odd k
  const zig: Pt[] = [];
  for (let k = 0; k <= bays; k++) zig.push([x(k), k % 2 === 0 ? y0 : y1]);
  p.push(zig);
  if (kind === "double_triangles") {
    for (let k = 0; k <= bays; k++) p.push([[x(k), y0], [x(k), y1]]);
    return p;
  }
  for (let k = 0; k + 2 <= bays; k++) {
    const t: Pt[] = [zig[k] as Pt, zig[k + 2] as Pt, zig[k + 1] as Pt];
    const m: Pt = [(t[0]![0] + t[1]![0] + t[2]![0]) / 3, (t[0]![1] + t[1]![1] + t[2]![1]) / 3];
    const inner = t.map((v): Pt => [m[0] + (v[0] - m[0]) / 2, m[1] + (v[1] - m[1]) / 2]);
    for (let i = 0; i < 3; i++) {
      p.push([inner[i] as Pt, inner[(i + 1) % 3] as Pt]);
      p.push([t[i] as Pt, inner[i] as Pt]);
    }
  }
  return p;
}

/** Pockets = region minus ribs of width `rib`, corners rounded to `fillet` (opening), then fitted to arcs. */
function ribPockets(region: Poly[], paths: Pt[][], rib: number, fillet: number): Loop[] {
  const pockets = difference(region, strokes(paths, rib / 2));
  const eroded = offset(pockets, -fillet);
  const opened = eroded.length > 0 ? offset(eroded, fillet) : [];
  const out: Loop[] = [];
  for (const ring of opened) {
    if (signedArea(ring) < 0.05) continue;
    const loop = polyToLoop(ring, { radii: [fillet] });
    if (loop) out.push(loop);
  }
  return out;
}

function buildFace(spec: TubeSpec, f: TubeFaceSpec, faceWidth: number, issues: LightenIssue[]): FaceBuild {
  const out: FaceBuild = { holes: [], loops: [], web: null, area: 0 };
  const face = f.face;
  const [a, b] = usableRange(spec.length, f);
  const room = faceWidth - 2 * f.edgeMargin;
  const cy = faceWidth / 2;
  const pat = f.pattern;
  if (b - a < 0.1) {
    issues.push(issue("no_room", "error", `${face} face: the start and end offsets leave no room along the tube.`, null, face));
    return out;
  }
  const tooWide = (what: string, extent: number): boolean => {
    if (extent > room + 1e-9) {
      issues.push(issue("feature_too_wide", "error", `${face} face: ${what} is ${extent.toFixed(3)} in across, but this ${faceWidth} in face only has ${Math.max(0, room).toFixed(3)} in between the edge margins (${f.edgeMargin} in each side).`, [a, cy], face));
      return true;
    }
    return false;
  };
  const webCheck = (what: string, web: number): boolean => {
    out.web = out.web === null ? web : Math.min(out.web, web);
    if (web < LIGHTEN_MIN.rib - 1e-9) {
      issues.push(issue("web_thin", "error", `${face} face: the web between ${what} is ${web.toFixed(3)} in. The minimum is ${LIGHTEN_MIN.rib} in.`, [a, cy], face));
      return true;
    }
    return false;
  };
  const room_for = (n: number): boolean => {
    if (out.holes.length + out.loops.length + n > LIGHTEN_LIMITS.maxTubeFeaturesPerFace) {
      issues.push(issue("too_many_features", "error", `${face} face: more than ${LIGHTEN_LIMITS.maxTubeFeaturesPerFace} features. Use a bigger pitch.`, null, face));
      return false;
    }
    return true;
  };

  if (pat.kind === "grid_holes") {
    const d = pat.diameter;
    const step = TUBE_GRID * pat.every;
    if (tooWide(`a row of holes (${pat.rows} row${pat.rows === 1 ? "" : "s"})`, (pat.rows - 1) * TUBE_GRID + d)) return out;
    if (webCheck("grid holes", step - d)) return out;
    if (pat.rows > 1 && webCheck("grid rows", TUBE_GRID - d)) return out;
    const first = Math.ceil(a / TUBE_GRID - 1e-9) * TUBE_GRID;
    const count = Math.max(0, Math.floor((b - first) / step + 1e-9) + 1);
    if (!room_for(count * pat.rows)) return out;
    for (let k = 0; k < count; k++) {
      const x = first + k * step;
      for (let r = 0; r < pat.rows; r++) out.holes.push({ center: [round6(x), round6(cy + (r - (pat.rows - 1) / 2) * TUBE_GRID)], diameter: d });
    }
    out.area = out.holes.length * Math.PI * d * d / 4;
    return out;
  }

  const runs: [number, number][] = b > a ? [[a, b]] : [];
  if (pat.kind === "circles") {
    const d = pat.diameter;
    if (tooWide("a round hole", d)) return out;
    if (pat.pitch - d < 0 || webCheck("round holes", pat.pitch - d)) return out;
    for (const [s0, s1] of runs) {
      const { n, first } = fitRun(s0, s1, d, pat.pitch);
      if (!room_for(n)) return out;
      for (let k = 0; k < n; k++) out.holes.push({ center: [round6(first + k * pat.pitch), cy], diameter: d });
    }
    out.area = out.holes.length * Math.PI * d * d / 4;
    return out;
  }
  if (pat.kind === "slots") {
    const w = pat.width;
    if (pat.length < w) {
      issues.push(issue("slot_short", "error", `${face} face: a slot ${pat.length} in long and ${w} in wide is shorter than it is wide.`, null, face));
      return out;
    }
    if (tooWide("a slot", w)) return out;
    if (webCheck("slots", pat.pitch - pat.length)) return out;
    const half = (pat.length - w) / 2;
    for (const [s0, s1] of runs) {
      const { n, first } = fitRun(s0, s1, pat.length, pat.pitch);
      if (!room_for(n)) return out;
      for (let k = 0; k < n; k++) {
        const x = first + k * pat.pitch;
        const loop = slotLoop([round6(x - half), cy], [round6(x + half), cy], w);
        out.loops.push(loop);
        out.area += loop.area;
      }
    }
    return out;
  }
  if (pat.kind === "stagger_circles") {
    const d = pat.diameter;
    const off = (room - d) / 2;
    if (tooWide("a round hole", d)) return out;
    if (webCheck("staggered holes", Math.min(Math.hypot(pat.pitch, 2 * off) - d, 2 * pat.pitch - d))) return out;
    for (const [s0, s1] of runs) {
      const { n, first } = fitRun(s0, s1, d, pat.pitch);
      if (!room_for(n)) return out;
      for (let k = 0; k < n; k++) out.holes.push({ center: [round6(first + k * pat.pitch), round6(cy + (k % 2 === 0 ? -off : off))], diameter: d });
    }
    out.area = out.holes.length * Math.PI * d * d / 4;
    return out;
  }
  if (pat.kind === "bore_grid") {
    // bores on the centreline, grid holes (rows across the face) in the solid between them
    const bd = pat.boreDiameter;
    const hd = pat.holeDiameter;
    if (tooWide("a bearing bore", bd)) return out;
    if (webCheck("bores", pat.borePitch - bd)) return out;
    const { n, first } = fitRun(a, b, bd, pat.borePitch);
    if (!room_for(n)) return out;
    const bores: number[] = [];
    for (let k = 0; k < n; k++) bores.push(round6(first + k * pat.borePitch));
    for (const x of bores) out.holes.push({ center: [x, cy], diameter: bd });
    // small holes: on the 1/2 in grid, centred rows on 1/2 in spacing, every grid step that keeps a web off every bore
    const rowsY: number[] = [];
    for (let r = 0; r < pat.rows; r++) rowsY.push(round6(cy + (r - (pat.rows - 1) / 2) * TUBE_GRID));
    const fits = (y: number): boolean => y - hd / 2 >= f.edgeMargin - 1e-9 && y + hd / 2 <= faceWidth - f.edgeMargin + 1e-9;
    for (let x = Math.ceil(a / TUBE_GRID - 1e-9) * TUBE_GRID; x <= b + 1e-9; x += TUBE_GRID) {
      for (const y of rowsY) {
        if (!fits(y)) continue;
        const clear = bores.every((bx) => Math.hypot(x - bx, y - cy) - bd / 2 - hd / 2 >= LIGHTEN_MIN.rib - 1e-9);
        if (!clear) continue;
        if (!room_for(1)) return out;
        out.holes.push({ center: [round6(x), y], diameter: hd });
      }
    }
    out.web = out.web === null ? LIGHTEN_MIN.rib : Math.min(out.web, LIGHTEN_MIN.rib);
    out.area = out.holes.reduce((sum, h) => sum + Math.PI * h.diameter * h.diameter / 4, 0);
    return out;
  }
  if (pat.kind === "diamonds" || pat.kind === "x_truss" || pat.kind === "chevrons" || pat.kind === "double_triangles" || pat.kind === "nested_triangles") {
    const y0 = f.edgeMargin;
    const y1 = faceWidth - f.edgeMargin;
    const paths = ribPaths(pat.kind, a, b, y0, y1, pat.pitch);
    if (paths === null) {
      issues.push(issue("pattern_fit", "error", `${face} face: this pattern does not fit the length at a ${pat.pitch} in pitch. Use a smaller pitch or fewer offsets.`, null, face));
      return out;
    }
    const built = ribPockets([rectPoly(a, y0, b, y1)], paths, pat.rib, pat.fillet);
    if (built.length === 0) {
      issues.push(issue("pattern_fit", "error", `${face} face: no pocket is left with ${pat.rib} in ribs and ${pat.fillet} in corners. Use a bigger pitch or thinner ribs.`, null, face));
      return out;
    }
    if (!room_for(built.length)) return out;
    out.web = out.web === null ? pat.rib : Math.min(out.web, pat.rib);
    for (const loop of built) {
      out.loops.push(loop);
      out.area += loop.area;
    }
    return out;
  }
  // triangles: bases on the margin lines, apexes on the opposite margin line, alternating up / down
  const h = room;
  const u = trussHalfBase(h, pat.pitch, pat.rib);
  if (u === null) {
    issues.push(issue("triangle_fit", "error", `${face} face: triangles ${h.toFixed(2)} in tall with ${pat.rib} in ribs do not fit at a ${pat.pitch} in pitch. Use a bigger pitch or a smaller edge margin.`, null, face));
    return out;
  }
  out.web = out.web === null ? pat.rib : Math.min(out.web, pat.rib);
  const y0 = f.edgeMargin;
  const y1 = faceWidth - f.edgeMargin;
  for (const [s0, s1] of runs) {
    const { n, first } = fitRun(s0, s1, 2 * u, pat.pitch);
    if (!room_for(n)) return out;
    for (let k = 0; k < n; k++) {
      const cx = first + k * pat.pitch;
      const up = k % 2 === 0;
      const tri: [Point2, Point2, Point2] = up
        ? [[round6(cx - u), y0], [round6(cx + u), y0], [round6(cx), y1]]
        : [[round6(cx - u), y1], [round6(cx), y0], [round6(cx + u), y1]];
      const loop = roundedTriangleLoop(tri, pat.fillet);
      if (!loop) {
        issues.push(issue("triangle_fillet", "error", `${face} face: a ${(2 * u).toFixed(2)} in wide triangle is too small for a ${pat.fillet} in corner radius. Use a smaller fillet or a bigger pitch.`, [cx, cy], face));
        return out;
      }
      out.loops.push(loop);
      out.area += loop.area;
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------
 * buildTube
 * ---------------------------------------------------------------------------------------------------------------- */

/** Cross-section area of the box tube with rounded outer corners (outer radius Ro, inner radius Ro - wall). */
function crossSection(width: number, height: number, wall: number): number {
  const ro = tubeOuterRadius(wall);
  const ri = Math.max(0, ro - wall);
  const k = 4 - Math.PI;
  const outer = width * height - k * ro * ro;
  const inner = (width - 2 * wall) * (height - 2 * wall) - k * ri * ri;
  return outer - inner;
}

/**
 * Cutting time (min), documented estimate: through depth = wall + HEIGHTS.tubeOvercut. A hole up to 0.26 in is one helix
 * (path = depth / tan(ramp angle) at the ramp feed, like the CAM). Anything else is cleared: levels = ceil(depth / doc),
 * path per level = area / stepover + perimeter, at the cut feed, plus one ramp entry per level, plus 0.1 min each for
 * rapids and retracts. The real number comes from the CAM.
 */
function estimateMinutes(wall: number, holes: { diameter: number }[], loops: Loop[]): number {
  const mat = MATERIALS.al6061_tube;
  const depth = wall + HEIGHTS.tubeOvercut;
  const levels = Math.max(1, Math.ceil(depth / mat.doc));
  const tan = Math.tan((mat.rampAngleDeg * Math.PI) / 180);
  const rampLen = mat.doc / tan;
  let min = 0;
  for (const h of holes) {
    if (h.diameter <= 0.26) min += depth / tan / mat.rampFeed + 0.05;
    else {
      const area = (Math.PI * h.diameter * h.diameter) / 4;
      const per = Math.max(0, Math.PI * h.diameter - 8 * TOOL.radius);
      min += (levels * (area / mat.stepover + per)) / mat.feed + (levels * rampLen) / mat.rampFeed + 0.1;
    }
  }
  for (const l of loops) {
    // perimeter from the segments
    let per = 0;
    for (const s of l.segments) {
      if (s.kind === "line") per += Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
      else {
        const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
        let sw = s.ccw ? Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]) - Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]) : Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]) - Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
        while (sw < 0) sw += 2 * Math.PI;
        per += r * sw;
      }
    }
    per = Math.max(0, per - 8 * TOOL.radius);
    const clear = l.area <= CLEAR_CUTOUT_MAX_AREA;
    min += (levels * ((clear ? l.area / mat.stepover : 0) + per)) / mat.feed + (levels * rampLen) / mat.rampFeed + 0.1;
  }
  return min;
}

const faceWidthOf = (spec: TubeSpec, face: TubeFaceName): number => (face === "top" || face === "bottom" ? spec.width : spec.height);

export const buildTube: BuildTube = (spec) => {
  const parsed = tubeSpecSchema.safeParse(spec);
  const noStats = (): LightenStats => ({ areaBefore: 0, areaAfter: 0, weightBefore: 0, weightAfter: 0, percentSaved: 0, minRib: null, minBorder: null, minBoss: null, pocketCount: 0, addedMinutes: 0 });
  if (!parsed.success) {
    return { faces: [], clampGaps: [], flipOrder: [], stats: noStats(), issues: parsed.error.issues.map((i) => issue("spec_invalid", "error", `${i.path.join(".") || "settings"}: ${i.message}`)) };
  }
  const s = parsed.data;
  const issues: LightenIssue[] = [];
  if (s.length > MACHINE.maxTubeLength) {
    issues.push(issue("too_long", "error", `A ${s.length} in tube is longer than the ${MACHINE.maxTubeLength} in the tube board takes in one setup.`));
  }
  if (Math.max(s.width, s.height) > MACHINE.maxTubeSize) {
    issues.push(issue("too_big", "error", `A ${s.width} x ${s.height} in tube is bigger than the ${MACHINE.maxTubeSize} in the machine's Z travel was checked for.`));
  }
  // The bit goes HEIGHTS.tubeOvercut past the wall and has a radius: with less room than that inside, it would cut the far
  // wall. Same rule as the CAM's report check (cam/sanity.ts), so a tube made here is never refused later.
  if (s.wall + HEIGHTS.tubeOvercut + TOOL.radius > Math.min(s.width, s.height) / 2) {
    issues.push(issue("cavity_too_small", "error", `The wall is too thick for this tube: the bit goes ${HEIGHTS.tubeOvercut} in past the wall and would cut the far side. Use a bigger tube or a thinner wall.`));
  }
  if (s.vendorPreset) {
    const problem = vendorFitProblem(s.vendorPreset, s);
    if (problem) issues.push(issue("vendor_size", "error", problem));
  }
  // Tube plug bolt holes (phase 8): per end, per face. They sit 0.5 in from the end (PLUG_HOLE_FROM_END) on the plug's hole grid.
  const plugByFace = new Map<TubeFaceName, { center: Point2; diameter: number }[]>();
  const plugPart = plugFor(s.width, s.height, s.wall);
  for (const end of ["start", "end"] as const) {
    const pe = s.plugs?.[end];
    if (!pe || !pe.on) continue;
    if (!plugPart) {
      issues.push(issue("plug_size", "error", `There is no WCP tube plug for a ${s.width} x ${s.height} in tube (plugs exist for ${[...new Set(PLUG_PARTS.map((p) => `${p.tube.width} x ${p.tube.height}`))].join(", ")} in). Turn the ${end === "start" ? "start" : "far"}-end plug holes off.`));
      continue;
    }
    if (Math.abs(plugPart.wall - s.wall) > 0.0006) {
      issues.push(issue("plug_wall", "info", `${plugPart.part} is the plug for a ${plugPart.wall} in wall. The bolt holes are the same for other walls, but order the plug made for ${s.wall} in wall.`));
    }
    const x = end === "start" ? PLUG_HOLE_FROM_END : s.length - PLUG_HOLE_FROM_END;
    for (const face of pe.faces) {
      for (const y of plugBoltYs(plugPart, face, pe.bolts)) {
        const list = plugByFace.get(face) ?? [];
        list.push({ center: [round6(x), round6(y)], diameter: PLUG_WALL_HOLE });
        plugByFace.set(face, list);
      }
    }
  }
  if (plugByFace.size > 0) {
    issues.push(issue("plug_keepout", "info", `Plug holes are ${PLUG_HOLE_FROM_END} in from the tube end (assuming the plug is flush with the end). The far-end holes are in the jig's last ${MACHINE.tubeKeepOutEnd} in, so they are cut after an END-SWAP (tube turned end for end, far end on the stop) and measured from the stop. The keep-out is unchanged.`));
  }
  // faces that only carry plug holes get an empty pattern
  const patternless = new Set<TubeFaceName>();
  const faceSpecs: TubeFaceSpec[] = [...s.faces];
  for (const face of plugByFace.keys()) {
    if (!faceSpecs.some((f) => f.face === face)) {
      patternless.add(face);
      faceSpecs.push({ face, pattern: { kind: "grid_holes", diameter: GRID_HOLE, rows: 1, every: 1 }, startOffset: 0, endOffset: 0, edgeMargin: 0.125 });
    }
  }
  const faces: TubeFaceFeatures[] = [];
  const webs: number[] = [];
  const borders: number[] = [];
  let removed = 0;
  let cutArea = 0;
  let count = 0;
  let textThrough = 0;
  let textVolume = 0;
  let textPieces = 0;
  const holesAll: { diameter: number }[] = [];
  const loopsAll: Loop[] = [];
  for (const f of sortTubeFaces(faceSpecs)) {
    const fw = faceWidthOf(s, f.face);
    const built = patternless.has(f.face) ? ({ holes: [], loops: [], web: null, area: 0 } as FaceBuild) : buildFace(s, f, fw, issues);
    const plugHoles = plugByFace.get(f.face) ?? [];
    // pattern features stay a rib (LIGHTEN_MIN.rib) away from the plug holes
    const dropFeatures = (blocked: Poly[], what: string): number => {
      const clear = (ring: Poly): boolean => intersect(blocked, [ring]).length === 0;
      const before = built.holes.length + built.loops.length;
      built.holes = built.holes.filter((h) => clear(disc(h.center, h.diameter / 2)));
      built.loops = built.loops.filter((l) => clear(loopPoly(l)));
      const dropped = before - built.holes.length - built.loops.length;
      if (dropped > 0) {
        built.area = built.holes.reduce((sum, h) => sum + (Math.PI * h.diameter * h.diameter) / 4, 0) + built.loops.reduce((sum, l) => sum + l.area, 0);
        issues.push(issue(what === "plug" ? "plug_cleared" : "text_cleared", "info", `${f.face} face: left out ${dropped} pattern feature${dropped === 1 ? "" : "s"} that were ${what === "plug" ? `closer than ${LIGHTEN_MIN.rib} in to a plug hole` : "inside a text's clear zone or closer than " + LIGHTEN_MIN.rib + " in to the text"}.`, null, f.face));
      }
      return dropped;
    };
    const plugBlock = plugHoles.length > 0 ? union(plugHoles.map((h) => offset([disc(h.center, h.diameter / 2)], LIGHTEN_MIN.rib)[0] as Poly)) : [];
    if (plugBlock.length > 0) dropFeatures(plugBlock, "plug");
    // text (phase 7, clear zone phase 8): sits inside the usable box and off the plug holes; pattern features inside the
    // text's clear zone, or closer than a rib to the letters, are left out
    let textCuts: TextCut[] = [];
    if (f.texts && f.texts.length > 0) {
      const [ta, tb] = usableRange(s.length, f);
      // "along" / "across" decide the angle on a tube
      const items = f.texts.map(tubeTextItem);
      const ok = difference([rectPoly(ta, f.edgeMargin, tb, fw - f.edgeMargin)], plugBlock);
      const plan = planTexts(items, ok, `${f.face} face `, f.face, s.wall);
      issues.push(...plan.issues);
      if (plan.region.length > 0) dropFeatures(union(offset(plan.region, LIGHTEN_MIN.rib), plan.zones), "text");
      textCuts = plan.cuts;
      textThrough += plan.throughArea;
      textVolume += plan.engravedVolume;
      textPieces += plan.cuts.filter((c) => c.depth === null).length;
    }
    built.holes.push(...plugHoles);
    built.area += plugHoles.reduce((sum, h) => sum + (Math.PI * h.diameter * h.diameter) / 4, 0);
    if (built.holes.length + built.loops.length + textCuts.length === 0) {
      if (!issues.some((i) => i.face === f.face && i.severity === "error")) {
        issues.push(issue("no_features", "warning", `${f.face} face: no feature fits between the offsets and the ends, so this face is left uncut.`, null, f.face));
      }
      continue;
    }
    faces.push({ face: f.face, faceWidth: fw, holes: built.holes, loops: built.loops, ...(textCuts.length > 0 ? { textCuts } : {}), ...(plugHoles.length > 0 ? { plugHoles } : {}) });
    if (built.web !== null) webs.push(built.web);
    borders.push(f.edgeMargin);
    cutArea += built.area;
    removed += built.area * s.wall;
    count += built.holes.length + built.loops.length;
    holesAll.push(...built.holes);
    loopsAll.push(...built.loops);
    const lightening = f.pattern.kind !== "grid_holes";
    if (lightening && s.wall < 0.07) {
      issues.push(issue("thin_wall_lightening", "warning", `${f.face} face: lightening cuts in 1/16 in wall tube tend to crumple (research: Oblarg, dardeshna). Holes on the grid are fine; slots, circles and triangles are risky.`, null, f.face));
    }
    if (lightening && Math.max(s.width, s.height) >= 1.5 && fw <= 1.01) {
      issues.push(issue("narrow_face", "info", `${f.face} face: this is a 1 in face of a 2x1. Lighten the 2 in faces (research: it is where the material is); the 1 in faces are usually left for bolts.`, null, f.face));
    }
  }

  // run order: only faces that have features. Holes in the last MACHINE.tubeKeepOutEnd (the far-end plug holes) are cut in
  // their own programs after an END-SWAP, with the far end on the stop (tubeSetup.ts).
  const nearFaces = faces.filter((f) => f.holes.some((h) => !isFarEndX(h.center[0], s.length)) || f.loops.length > 0 || (f.textCuts?.length ?? 0) > 0).map((f) => f.face);
  const farFaces = faces.filter((f) => f.holes.some((h) => isFarEndX(h.center[0], s.length))).map((f) => f.face);
  const flipOrder: { face: TubeFaceName; instruction: string; farEnd?: boolean; minutes?: number }[] = [];
  let prev: TubeStep | null = null;
  for (const st of tubeSteps(nearFaces, farFaces)) {
    // rough cutting minutes for this program (same model as stats.addedMinutes); the exact time comes from the G-code
    const fd = faces.find((f) => f.face === st.face);
    const stepHoles = fd ? fd.holes.filter((h) => isFarEndX(h.center[0], s.length) === Boolean(st.farEnd)) : [];
    const stepLoops = fd && !st.farEnd ? fd.loops : [];
    const minutes = Math.round(estimateMinutes(s.wall, stepHoles, stepLoops) * 10) / 10;
    flipOrder.push({ face: st.face, instruction: tubeStepInstruction(st, prev), ...(st.farEnd ? { farEnd: true } : {}), minutes });
    prev = st;
  }

  const volume = crossSection(s.width, s.height, s.wall) * s.length;
  const density = DENSITY_LB_PER_IN3.al6061_tube;
  const weightBefore = volume * density;
  removed += textThrough * s.wall + textVolume;
  cutArea += textThrough;
  count += textPieces;
  const weightAfter = Math.max(0, weightBefore - removed * density);
  const faceArea = 2 * s.length * s.width + 2 * s.length * s.height;
  if (count > 0 && !issues.some((i) => i.severity === "error")) {
    issues.push(issue("thinner_wall", "info", "A thinner wall saves more than pocketing (research: it is the most common weight saving in FRC)."));
  }
  issues.push(issue("no_fea", "info", "No FEA: re-check stress spots (joints, bearings and the faces that carry the bending load)."));

  const stats: LightenStats = {
    areaBefore: faceArea,
    areaAfter: Math.max(0, faceArea - cutArea),
    weightBefore,
    weightAfter,
    percentSaved: weightBefore > 0 ? (100 * (weightBefore - weightAfter)) / weightBefore : 0,
    minRib: webs.length > 0 ? Math.min(...webs) : null,
    minBorder: borders.length > 0 ? Math.min(...borders) : null,
    minBoss: null,
    pocketCount: count,
    addedMinutes: estimateMinutes(s.wall, holesAll, loopsAll),
  };
  return { faces, clampGaps: [], flipOrder, stats, issues };
};
