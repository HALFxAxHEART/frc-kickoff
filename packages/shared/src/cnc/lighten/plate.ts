/**
 * 6a plate auto-lightening generator (shared TS: runs in the browser on every drag frame and on the server, which
 * re-runs it on the submitted spec). Pure and deterministic: no DOM, no Node APIs, no randomness, stable ids.
 *
 * Pipeline of buildPlatePockets (rib patterns):
 *   allowed  = outline inset by `border`
 *              - every hole grown by boltBoss (diameter < 0.3) or bearingRing (others)
 *              - existing cutouts / pockets grown by ribWidth
 *              - keep-outs
 *   ribs     = the layout's rib graph, every rib thickened to ribWidth with round ends
 *   pockets  = allowed - ribs. A pocket that would swallow a boss / cutout (an "island": the loop contract has no holes
 *              inside a pocket) gets a tie-in rib to its outer boundary first.
 *   opening  = offset -fillet then +fillet (round joins, arc tolerance 1e-4): every pocket corner has radius >= fillet
 *              and nothing narrower than 2 x fillet survives. Ribs only get thicker from this, never thinner.
 *   dropped  = pockets under 0.05 sq in, or with an inscribed circle under 0.25 in (no micropockets: after the opening
 *              every survivor contains a disc of radius `fillet`, so for fillet >= 0.125 that is already true; for a
 *              smaller fillet each survivor is eroded by 0.125 and dropped if nothing is left).
 *   loops    = polylines -> line + arc loops (arcs.ts), CCW.
 * Shape patterns (circles, slots) place exact shapes and keep only those that fit wholly inside `allowed`.
 */
import { CLEAR_CUTOUT_MAX_AREA, HEIGHTS, TOOL } from "../machine";
import { MATERIALS } from "../materials";
import type { Loop, Point2 } from "../report";
import { rdpRing } from "../cam/geom";
import {
  DENSITY_LB_PER_IN3,
  LIGHTEN_LIMITS,
  LIGHTEN_MIN,
  plateLightenParamsSchema,
} from "./contract";
import type {
  AutoLayout,
  BuildPlatePockets,
  CutShape,
  DefaultPlateParams,
  LightenIssue,
  LightenSource,
  LightenStats,
  PlateLayout,
  PlateLightenParams,
  PlateLightenResult,
  PlatePattern,
  RibGraph,
} from "./contract";
import { circleLoop, loopIsContinuous, polyToLoop, slotLoop } from "./arcs";
import { planTexts, textClearZone } from "./textPlace";
import { buildTextCached } from "./text";
import { delaunay } from "./delaunay";
import {
  ARC_TOL,
  bbox,
  clipSegmentToRegion,
  difference,
  disc,
  distPointSeg,
  loopPoly,
  offset,
  pointInPolys,
  rectPoly,
  ringLength,
  signedArea,
  strokes,
  union,
} from "./geo";
import type { Poly, Pt } from "./geo";

/* ------------------------------------------------------------------------------------------------------------------
 * Constants (each one with where it comes from)
 * ---------------------------------------------------------------------------------------------------------------- */

/** Bolt-size holes get the boss, everything else the bearing ring (rules.ts BOLT_SIZE_MAX). */
const BOLT_SIZE_MAX = 0.3;
/** Pockets under this area are not worth cutting (contract; brief). */
const MIN_POCKET_AREA = 0.12;
/**
 * A pocket must hold a circle of this diameter: no micropockets (research-patterns.md, Alex_Y). 0.25 was enough for the
 * geometry but not for the CAM: a 0.26 in wide pocket (bit 0.125) came out of the real CAM with its wall ring cut only
 * part way on the last level and the program was refused by its own safety check (5090 gearbox plate, c47). 0.375 =
 * 3 bit diameters leaves room for two tool rings. The CAM check is NOT changed; the generator never hands it such a pocket.
 */
const MIN_INSCRIBED_DIAMETER = 0.375;
/** Blind pocket floor minimum (rules.ts FLOOR_MIN). */
const FLOOR_MIN = 0.03;
/** Floor a default blind pocket leaves in 1/4 in and thicker plate (research-patterns.md section 2, Penn 135). */
/** floor left by a blind pocket when a student picks one */
export const DEFAULT_FLOOR = 0.0625;
/** Longest rib before a buckling warning (research: Euler, 2-4 in unsupported in 1/8 in plate). */
const RIB_WARN_LENGTH = 4;
/** Measured minimums may undershoot the limit by this much before they are an error (tessellation 1e-4 + clipper 1e-6). */
const MEASURE_SLACK = 0.001;
/** Chord tolerance for tessellating output loops to measure them (error 3e-4 is well under MEASURE_SLACK). */
const MEASURE_TOL = 3e-4;
/** Largest rib count the auto layouts will produce (contract LIGHTEN_LIMITS). */
const MAX_EDGES = LIGHTEN_LIMITS.maxRibs;
/** A lattice edge shorter than this after clipping to the plate is dropped. */
const MIN_EDGE = 0.05;
/** Rib region grown by this so anchors lying on its boundary count as inside. */
const REGION_TOL = 0.02;
const STEP_STRIDE = 0.5;
/** Smallest circle the stagger pattern puts in a gap (the circles pattern minimum). */
const STAGGER_MIN_SMALL = 0.5;

type RibPattern = Exclude<PlatePattern, "circles" | "slots" | "stagger_circles">;
const isRibPattern = (p: PlatePattern): p is RibPattern => p !== "circles" && p !== "slots" && p !== "stagger_circles";

/* ------------------------------------------------------------------------------------------------------------------
 * Defaults
 * ---------------------------------------------------------------------------------------------------------------- */

/**
 * Research defaults (research-patterns.md section 2): rib 0.20, fillet 0.125, border 0.1875, through; the CAD standards'
 * minimums (rib 0.14, border 0.125, bearing ring 0.20, bolt boss 0.30, fillet 0.10) are the slider floors. Bolt boss
 * 0.30 in radial web from the hole edge (rules.ts reads it that way). Cell sizes per pattern:
 *   truss    cellSize = longest rib (3.5 in; the research says 2-4 in), cellSize2 unused
 *   isogrid  cellSize = triangle side, 1.5 in (range 1.0-2.5)
 *   hex      cellSize = flat to flat, 0.75 in (range 0.5-1.25)
 *   radial   cellSize = ring spacing 1.5 in, cellSize2 = 6 spokes (research: 3-6)
 *   circles  cellSize = diameter 0.625 in (>= 0.5), cellSize2 = pitch 0.875 in (web 0.25)
 *   slots    cellSize = width 0.375 in (>= 0.375), cellSize2 = length 1.5 in
 * Every thickness defaults to THROUGH cuts (profiled with tabs, slugs drop out): clearing blind pockets with the 1/8 in
 * bit took ~15 h on the 5090 plate. Blind pockets (0.0625 floor) stay available as an option on 1/4 in and thicker.
 */
export const defaultPlateParams: DefaultPlateParams = (_source, pattern = "truss") => {
  const cells: Record<PlatePattern, [number, number]> = {
    truss: [3.5, 0],
    isogrid: [1.5, 0],
    hex: [0.75, 0],
    radial: [1.5, 6],
    circles: [0.625, 0.875],
    slots: [0.375, 1.5],
    // the new patterns (phase 7); cellSize2 = 0 means "default" where noted
    diamonds: [1.25, 0],
    x_truss: [2, 0],
    chevrons: [0.75, 1.25],
    alt_triangles: [1.75, 1.25],
    double_triangles: [1.75, 1.25],
    nested_triangles: [4, 0],
    stagger_circles: [0.75, 1.5],
  };
  const [cellSize, cellSize2] = cells[pattern];
  return {
    pattern,
    ribWidth: 0.2,
    fillet: 0.125,
    border: 0.1875,
    boltBoss: 0.3,
    bearingRing: 0.2,
    cellSize,
    cellSize2,
    angleDeg: 0,
    offset: [0, 0],
    depth: { kind: "through" },
    keepOuts: [],
  };
};

/** Milliseconds per stage of the last buildPlatePockets call (for the proof and for tuning; not part of the contract). */
export const lastTiming: Record<string, number> = {};
const lap = (name: string, t0: number): number => {
  const t = performance.now();
  lastTiming[name] = (lastTiming[name] ?? 0) + (t - t0);
  return t;
};

/** Polyline rings of the pockets of the last rib-pattern build (before the arc fit), for the arc-fit proof. */
export const lastRings: { rings: Poly[] } = { rings: [] };



/* ------------------------------------------------------------------------------------------------------------------
 * Regions
 * ---------------------------------------------------------------------------------------------------------------- */

interface Regions {
  outline: Poly;
  /** outline inset by the border */
  inset: Poly[];
  /** existing cutouts and pockets grown by ribWidth */
  cutGrown: Poly[];
  /** inset minus cutGrown: where ribs may run (anchors lie on its boundary) */
  ribRegion: Poly[];
  /** ribRegion grown by REGION_TOL, for edge tests */
  ribRegionTol: Poly[];
  /** the area pockets may use (text and a rib around it taken out) */
  allowed: Poly[];
  /** the area before the text was taken out: where text may go */
  allowedBase: Poly[];
  /** the text that was placed (builds, for the cuts) */
  textRegion: Poly[];
  /** boss/ring radius per hole (hole radius + boss or ring) */
  holeReach: number[];
}

const ccw = (p: Poly): Poly => (signedArea(p) < 0 ? [...p].reverse() : p);

const holeBoss = (d: number, p: PlateLightenParams): number => (d < BOLT_SIZE_MAX ? p.boltBoss : p.bearingRing);

function regionsFor(source: LightenSource, params: PlateLightenParams): Regions {
  const outline = ccw(loopPoly(source.outline, ARC_TOL));
  const inset = offset([outline], -params.border);
  const existing = [...source.cutouts, ...source.pockets].map((l) => ccw(loopPoly(l, ARC_TOL)));
  const cutGrown = existing.length > 0 ? offset(union(existing), params.ribWidth) : [];
  const ribRegion = difference(inset, cutGrown);
  const holeReach = source.holes.map((h) => h.diameter / 2 + holeBoss(h.diameter, params));
  const bosses = source.holes.map((h, i) => disc(h.center, holeReach[i] as number));
  const keep: Poly[] = params.keepOuts.map((k) => (k.kind === "rect" ? rectPoly(k.min[0], k.min[1], k.max[0], k.max[1]) : disc(k.center, k.radius)));
  const allowedBase = difference(ribRegion, [...bosses, ...keep]);
  // text (phase 7): its cut area, and a rib around it, is not for the pattern. Text that is invalid or outside the area is
  // reported by buildPlatePockets; here it only keeps the pattern off.
  const textRegion: Poly[] = [];
  const textZones: Poly[] = [];
  for (const t of params.texts ?? []) {
    const b = buildTextCached(t);
    if (b.problems.length === 0) {
      textRegion.push(...b.region);
      textZones.push(...textClearZone(t, b.region)); // phase 8: the clear zone, no pattern pocket inside it
    }
  }
  const allowed = textRegion.length > 0 ? difference(allowedBase, union(offset(textRegion, params.ribWidth), textZones)) : allowedBase;
  return { outline, inset, cutGrown, ribRegion, ribRegionTol: offset(ribRegion, REGION_TOL), allowed, allowedBase, textRegion, holeReach };
}

/* ------------------------------------------------------------------------------------------------------------------
 * Rib graph builder
 * ---------------------------------------------------------------------------------------------------------------- */

class GraphBuilder {
  nodes: { id: string; at: Point2 }[] = [];
  ribs: { a: string; b: string }[] = [];
  private byKey = new Map<string, string>();
  private ribKeys = new Set<string>();

  node(p: Pt): string {
    const key = `${Math.round(p[0] * 2000)},${Math.round(p[1] * 2000)}`;
    const have = this.byKey.get(key);
    if (have) return have;
    const id = `n${this.nodes.length + 1}`;
    this.nodes.push({ id, at: [round6(p[0]), round6(p[1])] });
    this.byKey.set(key, id);
    return id;
  }

  rib(a: string, b: string): void {
    if (a === b) return;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (this.ribKeys.has(key)) return;
    this.ribKeys.add(key);
    this.ribs.push({ a, b });
  }

  get full(): boolean {
    return this.ribs.length >= MAX_EDGES || this.nodes.length >= LIGHTEN_LIMITS.maxNodes - 2;
  }

  graph(): RibGraph {
    // drop nodes nothing is attached to
    const used = new Set<string>();
    for (const r of this.ribs) {
      used.add(r.a);
      used.add(r.b);
    }
    return { nodes: this.nodes.filter((n) => used.has(n.id)), ribs: this.ribs };
  }
}

const round6 = (x: number): number => Math.round(x * 1e6) / 1e6;

/** Add the parts of the segment p-q that lie in the rib region as ribs. */
function addClipped(g: GraphBuilder, p: Pt, q: Pt, region: Poly[]): void {
  for (const [t0, t1] of clipSegmentToRegion(p, q, region)) {
    const a: Pt = [p[0] + (q[0] - p[0]) * t0, p[1] + (q[1] - p[1]) * t0];
    const b: Pt = [p[0] + (q[0] - p[0]) * t1, p[1] + (q[1] - p[1]) * t1];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < MIN_EDGE) continue;
    if (g.full) return;
    g.rib(g.node(a), g.node(b));
  }
}

/* ------------------------------------------------------------------------------------------------------------------
 * Patterns: rib graphs
 * ---------------------------------------------------------------------------------------------------------------- */

/** Rotation helper: lattice (u, v) -> plate (x, y). */
function lattice(params: PlateLightenParams): (u: number, v: number) => Pt {
  const a = (params.angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return (u, v) => [c * u - s * v + params.offset[0], s * u + c * v + params.offset[1]];
}

/** The lattice-frame bounding box (u0, v0, u1, v1) of the region. */
function latticeBounds(params: PlateLightenParams, region: Poly[]): [number, number, number, number] {
  const [x0, y0, x1, y1] = bbox(region.flat());
  const a = (-params.angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as Pt[]) {
    const dx = x - params.offset[0];
    const dy = y - params.offset[1];
    const u = c * dx - s * dy;
    const v = s * dx + c * dy;
    u0 = Math.min(u0, u);
    v0 = Math.min(v0, v);
    u1 = Math.max(u1, u);
    v1 = Math.max(v1, v);
  }
  return [u0, v0, u1, v1];
}

interface TriOpts {
  /** row height (default equilateral: s * sqrt 3 / 2) */
  h?: number;
  /** vertical ribs from each even-row node to the node two rows up (right-triangle pairs) */
  verticals?: boolean;
  /** an inner triangle (half size) in every triangle, tied to the outer corners */
  nested?: boolean;
}

function isogridGraph(r: Regions, params: PlateLightenParams, o: TriOpts = {}): RibGraph {
  const s = params.cellSize;
  const h = o.h ?? (s * Math.sqrt(3)) / 2;
  const at = lattice(params);
  const [u0, v0, u1, v1] = latticeBounds(params, r.ribRegion);
  const g = new GraphBuilder();
  const rows0 = Math.floor(v0 / h) - 1;
  const rows1 = Math.ceil(v1 / h) + 1;
  // estimate before generating: three edge families (plus the extras), each ~ area / (s * h)
  const est = ((3 + (o.verticals ? 1 : 0) + (o.nested ? 12 : 0)) * (u1 - u0) * (v1 - v0)) / (s * h);
  if (est > MAX_EDGES * 1.5) return { nodes: [], ribs: [] };
  const shiftOf = (j: number): number => (((j % 2) + 2) % 2 === 0 ? 0 : s / 2);
  const nest = (a: [number, number], b: [number, number], c: [number, number]): void => {
    const m: [number, number] = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    const inner = ([a, b, c] as [number, number][]).map((p): [number, number] => [m[0] + (p[0] - m[0]) / 2, m[1] + (p[1] - m[1]) / 2]);
    for (let i = 0; i < 3; i++) {
      const p = inner[i] as [number, number];
      const q = inner[(i + 1) % 3] as [number, number];
      addClipped(g, at(p[0], p[1]), at(q[0], q[1]), r.ribRegionTol);
      const corner = ([a, b, c] as [number, number][])[i] as [number, number];
      addClipped(g, at(corner[0], corner[1]), at(p[0], p[1]), r.ribRegionTol);
    }
  };
  for (let j = rows0; j <= rows1; j++) {
    const shift = shiftOf(j);
    const k0 = Math.floor((u0 - shift) / s) - 1;
    const k1 = Math.ceil((u1 - shift) / s) + 1;
    for (let k = k0; k <= k1; k++) {
      const x = k * s + shift;
      const p = at(x, j * h);
      // horizontal edge to the right, and the two edges up
      addClipped(g, p, at(x + s, j * h), r.ribRegionTol);
      addClipped(g, p, at(x + s / 2, (j + 1) * h), r.ribRegionTol);
      addClipped(g, p, at(x - s / 2, (j + 1) * h), r.ribRegionTol);
      if (o.verticals && ((j % 2) + 2) % 2 === 0) addClipped(g, p, at(x, (j + 2) * h), r.ribRegionTol);
      if (o.nested) {
        nest([x, j * h], [x + s, j * h], [x + s / 2, (j + 1) * h]);
        const t0 = k * s + shiftOf(j + 1);
        nest([t0, (j + 1) * h], [t0 + s, (j + 1) * h], [t0 + s / 2, j * h]);
      }
      if (g.full) return g.graph();
    }
  }
  return g.graph();
}

/** Square lattice of side s turned by `turn` degrees on top of the pattern angle; optional diagonals through each cell. */
function squareGraph(r: Regions, params: PlateLightenParams, turn: number, crossed: boolean): RibGraph {
  const s = params.cellSize;
  const a = (turn * Math.PI) / 180;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const at = lattice(params);
  const pt = (i: number, j: number): Pt => at(ca * i * s - sa * j * s, sa * i * s + ca * j * s);
  const [u0, v0, u1, v1] = latticeBounds(params, r.ribRegion);
  const cx = (u0 + u1) / 2;
  const cy = (v0 + v1) / 2;
  const radius = Math.hypot(u1 - u0, v1 - v0) / 2 + s;
  const est = ((crossed ? 4 : 2) * Math.PI * radius * radius) / (s * s) / (turn === 0 ? 1.5 : 1);
  if (est > MAX_EDGES * 2.5) return { nodes: [], ribs: [] };
  // lattice index range covering the box: the box centre in the turned frame +- radius
  const ci = (cx * ca + cy * sa) / s;
  const cj = (-cx * sa + cy * ca) / s;
  const n = Math.ceil(radius / s);
  const g = new GraphBuilder();
  for (let i = Math.floor(ci) - n; i <= Math.ceil(ci) + n; i++) {
    for (let j = Math.floor(cj) - n; j <= Math.ceil(cj) + n; j++) {
      const p = pt(i, j);
      addClipped(g, p, pt(i + 1, j), r.ribRegionTol);
      addClipped(g, p, pt(i, j + 1), r.ribRegionTol);
      if (crossed) {
        const m = pt(i + 0.5, j + 0.5);
        for (const c of [pt(i, j), pt(i + 1, j), pt(i, j + 1), pt(i + 1, j + 1)]) addClipped(g, c, m, r.ribRegionTol);
      }
      if (g.full) return g.graph();
    }
  }
  return g.graph();
}

/** Zigzag bands: lines through points (k * cellSize, j * cellSize2 + (k odd ? cellSize : 0)). */
function chevronGraph(r: Regions, params: PlateLightenParams): RibGraph {
  const s = params.cellSize;
  const pitch = Math.max(params.cellSize2, 0.25);
  const rise = s;
  const at = lattice(params);
  const [u0, v0, u1, v1] = latticeBounds(params, r.ribRegion);
  const est = (((u1 - u0) / s) * ((v1 - v0 + rise) / pitch));
  if (est > MAX_EDGES * 1.5) return { nodes: [], ribs: [] };
  const g = new GraphBuilder();
  const y = (j: number, k: number): number => j * pitch + (Math.abs(k) % 2 === 1 ? rise : 0);
  for (let j = Math.floor((v0 - rise) / pitch) - 1; j <= Math.ceil(v1 / pitch) + 1; j++) {
    for (let k = Math.floor(u0 / s) - 1; k <= Math.ceil(u1 / s) + 1; k++) {
      addClipped(g, at(k * s, y(j, k)), at((k + 1) * s, y(j, k + 1)), r.ribRegionTol);
      if (g.full) return g.graph();
    }
  }
  return g.graph();
}

function hexGraph(r: Regions, params: PlateLightenParams): RibGraph {
  // cellSize = across flats f. Honeycomb with pointy-top cells: side a = f / sqrt 3, column pitch f, row pitch 1.5 a.
  const f = params.cellSize;
  const a = f / Math.sqrt(3);
  const at = lattice(params);
  const [u0, v0, u1, v1] = latticeBounds(params, r.ribRegion);
  const est = (3 * (u1 - u0) * (v1 - v0)) / (f * 1.5 * a);
  if (est > MAX_EDGES * 1.5) return { nodes: [], ribs: [] };
  const g = new GraphBuilder();
  const rowPitch = 1.5 * a;
  const j0 = Math.floor(v0 / rowPitch) - 1;
  const j1 = Math.ceil(v1 / rowPitch) + 1;
  for (let j = j0; j <= j1; j++) {
    const shift = j % 2 === 0 ? 0 : f / 2;
    const k0 = Math.floor((u0 - shift) / f) - 1;
    const k1 = Math.ceil((u1 - shift) / f) + 1;
    for (let k = k0; k <= k1; k++) {
      const cx = k * f + shift;
      const cy = j * rowPitch;
      const vert: Pt[] = [];
      for (let i = 0; i < 6; i++) {
        const ang = Math.PI / 6 + (i * Math.PI) / 3;
        vert.push(at(cx + a * Math.cos(ang), cy + a * Math.sin(ang)));
      }
      // every cell adds its own 6 edges; shared edges dedupe through the node keys
      for (let i = 0; i < 6; i++) addClipped(g, vert[i] as Pt, vert[(i + 1) % 6] as Pt, r.ribRegionTol);
      if (g.full) return g.graph();
    }
  }
  return g.graph();
}

/** The bearing bore: the largest hole of 0.5 in or more. */
function bearingBore(source: LightenSource): LightenSource["holes"][number] | null {
  let best: LightenSource["holes"][number] | null = null;
  for (const h of source.holes) if (h.diameter >= 0.5 && (best === null || h.diameter > best.diameter)) best = h;
  return best;
}

function radialGraph(source: LightenSource, r: Regions, params: PlateLightenParams): RibGraph {
  const bore = bearingBore(source);
  if (!bore) return { nodes: [], ribs: [] };
  const c = bore.center;
  const spokes = Math.max(3, Math.min(24, Math.round(params.cellSize2 > 0 ? params.cellSize2 : 6)));
  const per = Math.ceil(12 / spokes); // ring nodes per spoke gap, so rings look round
  const around = spokes * per;
  const [x0, y0, x1, y1] = bbox(r.ribRegion.flat());
  const far = Math.max(...[[x0, y0], [x1, y0], [x1, y1], [x0, y1]].map(([x, y]) => Math.hypot((x as number) - c[0], (y as number) - c[1])));
  const a0 = (params.angleDeg * Math.PI) / 180;
  const g = new GraphBuilder();
  const centre = g.node(c);
  const firstRing = bore.diameter / 2 + params.bearingRing + params.cellSize;
  const ringRadii: number[] = [];
  for (let rad = firstRing; rad < far + params.cellSize && ringRadii.length < 40; rad += params.cellSize) ringRadii.push(rad);
  const pt = (rad: number, i: number): Pt => [c[0] + rad * Math.cos(a0 + (2 * Math.PI * i) / around), c[1] + rad * Math.sin(a0 + (2 * Math.PI * i) / around)];
  for (let s = 0; s < spokes; s++) addClipped(g, c, pt(far + params.cellSize, s * per), r.ribRegionTol);
  for (const rad of ringRadii) for (let i = 0; i < around; i++) addClipped(g, pt(rad, i), pt(rad, i + 1), r.ribRegionTol);
  void centre;
  // other holes: tie each one that no rib touches to the nearest spoke/ring node (never leaves a boss floating)
  const graph = g.graph();
  return tieHoles(source, r, params, graph, bore.id);
}

/** Connect every hole whose boss no rib reaches to the nearest graph node, if that rib lies in the region. */
function tieHoles(source: LightenSource, r: Regions, params: PlateLightenParams, graph: RibGraph, skipId: string): RibGraph {
  if (graph.nodes.length === 0) return graph;
  const g = new GraphBuilder();
  const idMap = new Map<string, string>();
  for (const n of graph.nodes) idMap.set(n.id, g.node(n.at));
  for (const e of graph.ribs) g.rib(idMap.get(e.a) as string, idMap.get(e.b) as string);
  source.holes.forEach((h, i) => {
    if (h.id === skipId) return;
    const reach = (r.holeReach[i] as number) + params.ribWidth / 2 + 0.02;
    let touched = false;
    for (const e of graph.ribs) {
      const a = graph.nodes.find((n) => n.id === e.a);
      const b = graph.nodes.find((n) => n.id === e.b);
      if (a && b && distPointSeg(h.center, a.at, b.at) <= reach) {
        touched = true;
        break;
      }
    }
    if (touched || !pointInPolys(h.center, r.ribRegionTol)) return;
    let best: { d: number; at: Point2 } | null = null;
    for (const n of graph.nodes) {
      const d = Math.hypot(n.at[0] - h.center[0], n.at[1] - h.center[1]);
      if (best === null || d < best.d) best = { d, at: n.at };
    }
    if (best) addClipped(g, h.center, best.at, r.ribRegionTol);
  });
  return g.graph();
}

/** Spacing for border / contour anchors, resampled along a ring. Corners (RDP vertices) are always kept. */
function resampleRing(ring: Poly, spacing: number): Pt[] {
  const simple = rdpRing(ring, 0.02);
  const out: Pt[] = [];
  for (let i = 0; i < simple.length; i++) {
    const a = simple[i] as Pt;
    const b = simple[(i + 1) % simple.length] as Pt;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / spacing));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * "Load path" truss: anchors = hole centres (bolt + bearing), the corners of the border line (outline pulled inside by the
 * border) and of the contours around existing cutouts, plus extra points along long edges so no rib is longer than
 * cellSize (default 3.5 in). Delaunay triangulation, keep edges inside the rib region, then refine: any triangle with an
 * edge over cellSize gets its circumcentre added (a few passes). Reads like what a person would draw in Part Lighten:
 * triangles between the holes.
 */
function trussGraph(source: LightenSource, r: Regions, params: PlateLightenParams): RibGraph {
  const maxLen = Math.max(1, params.cellSize);
  const anchors: Pt[] = [];
  const near = (p: Pt, d: number): boolean => anchors.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < d);
  const inside = (p: Pt): boolean => pointInPolys(p, r.ribRegionTol);
  for (const h of source.holes) if (inside(h.center) && !near(h.center, 0.05)) anchors.push(h.center);
  const holeCount = anchors.length;
  const contours: Poly[] = [...r.inset, ...r.cutGrown];
  for (const ring of contours) {
    for (const p of resampleRing(ring, maxLen)) {
      // keep contour anchors off the holes' own anchors (the hole is the better anchor) and inside the region
      if (inside(p) && !near(p, Math.min(0.25, maxLen / 6))) anchors.push(p);
    }
  }
  if (anchors.length < 3) return { nodes: [], ribs: [] };

  type Tri = [number, number, number];
  let tris: Tri[] = delaunay(anchors);
  for (let pass = 0; pass < 6 && anchors.length < LIGHTEN_LIMITS.maxNodes / 2; pass++) {
    const add: Pt[] = [];
    const ranked = tris
      .map((t) => {
        const [a, b, c] = [anchors[t[0]] as Pt, anchors[t[1]] as Pt, anchors[t[2]] as Pt];
        const longest = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(c[0] - b[0], c[1] - b[1]), Math.hypot(a[0] - c[0], a[1] - c[1]));
        return { t, longest, centroid: [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3] as Pt };
      })
      .filter((x) => x.longest > maxLen * 1.05 && inside(x.centroid))
      .sort((p, q) => q.longest - p.longest);
    for (const x of ranked) {
      const [a, b, c] = [anchors[x.t[0]] as Pt, anchors[x.t[1]] as Pt, anchors[x.t[2]] as Pt];
      const cc = circumcentre(a, b, c);
      let p: Pt = cc && inside(cc) ? cc : x.centroid;
      // a circumcentre far outside a skinny triangle: fall back to the centroid
      if (Math.hypot(p[0] - x.centroid[0], p[1] - x.centroid[1]) > maxLen) p = x.centroid;
      if (near(p, maxLen * 0.3) || add.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < maxLen * 0.3)) continue;
      add.push(p);
    }
    if (add.length === 0) break;
    anchors.push(...add);
    tris = delaunay(anchors);
  }

  const g = new GraphBuilder();
  const seen = new Set<string>();
  for (const t of tris) {
    for (let e = 0; e < 3; e++) {
      const i = t[e] as number;
      const j = t[(e + 1) % 3] as number;
      const key = i < j ? `${i}_${j}` : `${j}_${i}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const p = anchors[i] as Pt;
      const q = anchors[j] as Pt;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len > maxLen * 2.2) continue;
      // two hole bosses that already touch: the rib would lie inside solid material
      if (i < holeCount && j < holeCount) {
        const gap = len - (r.holeReach[source.holes.findIndex((h) => h.center === p)] ?? 0) - (r.holeReach[source.holes.findIndex((h) => h.center === q)] ?? 0);
        if (gap < params.ribWidth * 0.5) continue;
      }
      const iv = clipSegmentToRegion(p, q, r.ribRegionTol);
      if (iv.length !== 1 || (iv[0] as [number, number])[0] > 1e-6 || (iv[0] as [number, number])[1] < 1 - 1e-6) continue;
      if (g.full) break;
      g.rib(g.node(p), g.node(q));
    }
  }
  return g.graph();
}

function circumcentre(a: Pt, b: Pt, c: Pt): Pt | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a[0] * a[0] + a[1] * a[1];
  const b2 = b[0] * b[0] + b[1] * b[1];
  const c2 = c[0] * c[0] + c[1] * c[1];
  return [(a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d, (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d];
}

/* ------------------------------------------------------------------------------------------------------------------
 * Patterns: shapes
 * ---------------------------------------------------------------------------------------------------------------- */

function shapesFor(r: Regions, params: PlateLightenParams): CutShape[] {
  const at = lattice(params);
  const [u0, v0, u1, v1] = latticeBounds(params, r.allowed);
  const out: CutShape[] = [];
  const a = (params.angleDeg * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = Math.sin(a);
  if (params.pattern === "circles") {
    const d = params.cellSize;
    const pitch = Math.max(params.cellSize2, d + 0.05);
    const rowH = (pitch * Math.sqrt(3)) / 2;
    if (((u1 - u0) * (v1 - v0)) / (pitch * rowH) > LIGHTEN_LIMITS.maxShapes * 4) return [];
    const eroded = offset(r.allowed, -d / 2);
    for (let j = Math.floor(v0 / rowH) - 1; j <= Math.ceil(v1 / rowH) + 1; j++) {
      const shift = j % 2 === 0 ? 0 : pitch / 2;
      for (let k = Math.floor((u0 - shift) / pitch) - 1; k <= Math.ceil((u1 - shift) / pitch) + 1; k++) {
        const c = at(k * pitch + shift, j * rowH);
        if (!pointInPolys(c, eroded)) continue;
        if (out.length >= LIGHTEN_LIMITS.maxShapes) return out;
        out.push({ kind: "circle", id: `s${out.length + 1}`, center: [round6(c[0]), round6(c[1])], diameter: d });
      }
    }
    return out;
  }
  if (params.pattern === "stagger_circles") {
    // big circles on a hex lattice (diameter cellSize, pitch cellSize2) and a small circle in every gap between three
    const d = params.cellSize;
    const pitch = Math.max(params.cellSize2, d + 0.05);
    const rowH = (pitch * Math.sqrt(3)) / 2;
    // centre of a gap triangle is pitch / sqrt 3 from each big centre
    const small = 2 * (pitch / Math.sqrt(3) - d / 2 - params.ribWidth);
    if (((u1 - u0) * (v1 - v0)) / (pitch * rowH) > LIGHTEN_LIMITS.maxShapes * 2) return [];
    const eroded = offset(r.allowed, -d / 2);
    const erodedSmall = small >= STAGGER_MIN_SMALL ? offset(r.allowed, -small / 2) : [];
    const put = (c: Pt, dia: number, region: Poly[]): void => {
      if (out.length >= LIGHTEN_LIMITS.maxShapes || !pointInPolys(c, region)) return;
      out.push({ kind: "circle", id: `s${out.length + 1}`, center: [round6(c[0]), round6(c[1])], diameter: dia });
    };
    for (let j = Math.floor(v0 / rowH) - 2; j <= Math.ceil(v1 / rowH) + 1; j++) {
      const shift = (((j % 2) + 2) % 2) === 0 ? 0 : pitch / 2;
      for (let k = Math.floor((u0 - shift) / pitch) - 1; k <= Math.ceil((u1 - shift) / pitch) + 1; k++) {
        const x = k * pitch + shift;
        put(at(x, j * rowH), d, eroded);
        if (erodedSmall.length > 0) {
          // the up triangle (x, x + pitch, apex) and the down triangle of this lattice point
          put(at(x + pitch / 2, j * rowH + rowH / 3), small, erodedSmall);
          put(at(x, j * rowH + (2 * rowH) / 3), small, erodedSmall);
        }
      }
    }
    return out;
  }
  // slots: rows along the lattice u axis, brick pattern
  const w = params.cellSize;
  const len = Math.max(params.cellSize2, w);
  const pitchU = len + params.ribWidth;
  const pitchV = w + params.ribWidth;
  if (((u1 - u0) * (v1 - v0)) / (pitchU * pitchV) > LIGHTEN_LIMITS.maxShapes * 4) return [];
  const eroded = offset(r.allowed, -w / 2);
  const half = (len - w) / 2;
  for (let j = Math.floor(v0 / pitchV) - 1; j <= Math.ceil(v1 / pitchV) + 1; j++) {
    const shift = j % 2 === 0 ? 0 : pitchU / 2;
    for (let k = Math.floor((u0 - shift) / pitchU) - 1; k <= Math.ceil((u1 - shift) / pitchU) + 1; k++) {
      const c = at(k * pitchU + shift, j * pitchV);
      const p: Pt = [c[0] - ux * half, c[1] - uy * half];
      const q: Pt = [c[0] + ux * half, c[1] + uy * half];
      const iv = clipSegmentToRegion(p, q, eroded);
      const whole = iv.length === 1 && (iv[0] as [number, number])[0] < 1e-9 && (iv[0] as [number, number])[1] > 1 - 1e-9;
      if (!whole && !(half < 1e-9 && pointInPolys(p, eroded))) continue;
      if (!pointInPolys(p, eroded) || !pointInPolys(q, eroded)) continue;
      if (out.length >= LIGHTEN_LIMITS.maxShapes) return out;
      out.push({ kind: "slot", id: `s${out.length + 1}`, a: [round6(p[0]), round6(p[1])], b: [round6(q[0]), round6(q[1])], width: w });
    }
  }
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------
 * autoLayout
 * ---------------------------------------------------------------------------------------------------------------- */

export const autoLayout: AutoLayout = (source, params) => {
  const r = regionsFor(source, params);
  if (!isRibPattern(params.pattern)) return { kind: "shapes", shapes: shapesFor(r, params) };
  switch (params.pattern) {
    case "truss":
      return { kind: "ribs", graph: trussGraph(source, r, params) };
    case "isogrid":
      return { kind: "ribs", graph: isogridGraph(r, params) };
    case "hex":
      return { kind: "ribs", graph: hexGraph(r, params) };
    case "radial":
      return { kind: "ribs", graph: radialGraph(source, r, params) };
    case "diamonds":
      return { kind: "ribs", graph: squareGraph(r, params, 45, false) };
    case "x_truss":
      return { kind: "ribs", graph: squareGraph(r, params, 0, true) };
    case "chevrons":
      return { kind: "ribs", graph: chevronGraph(r, params) };
    case "alt_triangles":
      return { kind: "ribs", graph: isogridGraph(r, params, { h: params.cellSize2 > 0 ? params.cellSize2 : undefined }) };
    case "double_triangles":
      return { kind: "ribs", graph: isogridGraph(r, params, { h: params.cellSize2 > 0 ? params.cellSize2 : undefined, verticals: true }) };
    case "nested_triangles":
      return { kind: "ribs", graph: isogridGraph(r, params, { nested: true }) };
  }
};

/* ------------------------------------------------------------------------------------------------------------------
 * buildPlatePockets
 * ---------------------------------------------------------------------------------------------------------------- */

const issue = (code: string, severity: LightenIssue["severity"], message: string, at: Point2 | null = null): LightenIssue => ({ code, severity, message, at });

const finite = (p: readonly number[]): boolean => p.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5);

/** Validate the layout against the source: ids, references, numbers, counts. Never throws. */
function validateLayout(source: LightenSource, params: PlateLightenParams, layout: PlateLayout): LightenIssue[] {
  const out: LightenIssue[] = [];
  const wantRibs = isRibPattern(params.pattern);
  if (wantRibs !== (layout.kind === "ribs")) {
    out.push(issue("layout_mismatch", "error", `The layout holds ${layout.kind === "ribs" ? "ribs" : "shapes"} but the pattern is ${params.pattern}. Start the layout again for this pattern.`));
    return out;
  }
  if (layout.kind === "ribs") {
    const g = layout.graph;
    if (g.nodes.length > LIGHTEN_LIMITS.maxNodes) out.push(issue("too_many_nodes", "error", `${g.nodes.length} nodes is more than the ${LIGHTEN_LIMITS.maxNodes} the tool allows. Use a bigger cell size.`));
    if (g.ribs.length > LIGHTEN_LIMITS.maxRibs) out.push(issue("too_many_ribs", "error", `${g.ribs.length} ribs is more than the ${LIGHTEN_LIMITS.maxRibs} the tool allows. Use a bigger cell size.`));
    const ids = new Set<string>();
    for (const n of g.nodes) {
      if (ids.has(n.id)) out.push(issue("node_duplicate", "error", `Two nodes share the id ${n.id}.`, n.at));
      ids.add(n.id);
      if (!finite(n.at)) out.push(issue("node_bad_number", "error", `Node ${n.id} has a bad position.`));
    }
    const at = new Map(g.nodes.map((n) => [n.id, n.at] as const));
    let ribLength = 0;
    for (const e of g.ribs) {
      const a = at.get(e.a);
      const b = at.get(e.b);
      if (!a || !b) out.push(issue("rib_unknown_node", "error", `A rib points at a node that does not exist (${e.a} - ${e.b}).`));
      else if (finite(a) && finite(b)) ribLength += Math.hypot(a[0] - b[0], a[1] - b[1]);
    }
    // Cheap check before any geometry: ribs that would cover several times the plate are nonsense (and slow to build).
    const [x0, y0, x1, y1] = source.outline.bbox;
    const plateArea = Math.max(1e-6, (x1 - x0) * (y1 - y0));
    if (ribLength * params.ribWidth > 4 * plateArea) {
      out.push(issue("too_much_rib", "error", "These ribs would cover far more than the whole plate. Start the layout again (Reset layout) or use a bigger cell size."));
    }
  } else {
    if (layout.shapes.length > LIGHTEN_LIMITS.maxShapes) out.push(issue("too_many_shapes", "error", `${layout.shapes.length} shapes is more than the ${LIGHTEN_LIMITS.maxShapes} the tool allows.`));
    const ids = new Set<string>();
    for (const s of layout.shapes) {
      if (ids.has(s.id)) out.push(issue("shape_duplicate", "error", `Two shapes share the id ${s.id}.`));
      ids.add(s.id);
      const nums = s.kind === "circle" ? [...s.center, s.diameter] : [...s.a, ...s.b, s.width];
      if (!finite(nums) || (s.kind === "circle" ? s.diameter : s.width) <= 0) out.push(issue("shape_bad_number", "error", `Shape ${s.id} has a bad position or size.`));
    }
    const [x0, y0, x1, y1] = source.outline.bbox;
    const plateArea = Math.max(1e-6, (x1 - x0) * (y1 - y0));
    const shapeArea = layout.shapes.reduce((sum, s) => {
      if (s.kind === "circle") return sum + (Math.PI * s.diameter * s.diameter) / 4;
      const len = Math.hypot(s.a[0] - s.b[0], s.a[1] - s.b[1]);
      return sum + len * s.width + (Math.PI * s.width * s.width) / 4;
    }, 0);
    if (Number.isFinite(shapeArea) && shapeArea > 4 * plateArea) out.push(issue("too_much_shape", "error", "These shapes would cover far more than the whole plate. Use a smaller size or a bigger spacing."));
  }
  return out;
}

/** Islands: negative-area rings of a polygon set, each with the positive ring that contains it. */
function findIslands(rings: Poly[]): { hole: Poly; outer: Poly }[] {
  const outers = rings.filter((p) => signedArea(p) > 0);
  const out: { hole: Poly; outer: Poly }[] = [];
  for (const h of rings) {
    if (signedArea(h) >= 0) continue;
    let owner: Poly | null = null;
    for (const o of outers) {
      if (pointInPolys(h[0] as Pt, [o]) && (owner === null || Math.abs(signedArea(o)) < Math.abs(signedArea(owner)))) owner = o;
    }
    if (owner) out.push({ hole: h, outer: owner });
  }
  return out;
}

/** Shortest line from a vertex of `hole` to the boundary of `outer`. */
function bridgeLine(hole: Poly, outer: Poly): [Pt, Pt] {
  let best: { d: number; a: Pt; b: Pt } | null = null;
  for (const p of hole) {
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i] as Pt;
      const b = outer[(i + 1) % outer.length] as Pt;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      const q: Pt = [a[0] + t * dx, a[1] + t * dy];
      const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (best === null || d < best.d) best = { d, a: p, b: q };
    }
  }
  // extend a little into the hole so the stroke really joins it
  const b = best as { d: number; a: Pt; b: Pt };
  return [b.a, b.b];
}

interface PocketBuild {
  rings: Poly[];
  ties: number;
  stuck: number;
}

function ribPockets(r: Regions, graph: RibGraph, params: PlateLightenParams): PocketBuild {
  const at = new Map(graph.nodes.map((n) => [n.id, n.at] as const));
  const paths: Pt[][] = [];
  for (const e of graph.ribs) {
    const a = at.get(e.a);
    const b = at.get(e.b);
    if (a && b && Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-6) paths.push([a, b]);
  }
  const half = params.ribWidth / 2;
  let thick = strokes(paths, half);
  let pockets = difference(r.allowed, thick);
  let ties = 0;
  for (let pass = 0; pass < 8; pass++) {
    const islands = findIslands(pockets);
    if (islands.length === 0) break;
    for (const isl of islands) paths.push([...bridgeLine(isl.hole, isl.outer)]);
    ties += islands.length;
    thick = strokes(paths, half);
    pockets = difference(r.allowed, thick);
  }
  const stuck = findIslands(pockets).length;
  let rings = pockets.filter((p) => signedArea(p) > 0);
  if (stuck > 0) {
    // never output a pocket that still surrounds a boss: drop every pocket that contains an island
    const bad = findIslands(pockets).map((i) => i.outer);
    rings = rings.filter((p) => !bad.includes(p));
  }
  return { rings, ties, stuck };
}

/** Round every pocket corner (opening) and drop micropockets. */
function openAndFilter(rings: Poly[], params: PlateLightenParams): { rings: Poly[]; tooSmall: number } {
  if (rings.length === 0) return { rings: [], tooSmall: 0 };
  const eroded = offset(rings, -params.fillet);
  const opened0 = eroded.length > 0 ? offset(eroded, params.fillet) : [];
  const opened = opened0.filter((p) => signedArea(p) >= MIN_POCKET_AREA && (params.fillet >= MIN_INSCRIBED_DIAMETER / 2 || offset([p], -MIN_INSCRIBED_DIAMETER / 2).length > 0));
  return { rings: opened, tooSmall: opened0.length - opened.length };
}

/**
 * Where two pockets squeeze past each other (typically at a boss in a dense hole pattern) the solid between them can be
 * thinner than a rib even though every pocket respects the opening. Drop the smaller pocket of every such pair: that
 * leaves more material, never less. Repeats until no pair is closer than `min`.
 */
function dropThinWebs(rings: Poly[], min: number): { rings: Poly[]; dropped: number } {
  let cur = rings;
  let dropped = 0;
  for (let pass = 0; pass < 4; pass++) {
    const grid = new SegGrid();
    cur.forEach((r, i) => grid.addRing(r, i));
    const kill = new Set<number>();
    cur.forEach((ring, i) => {
      if (kill.has(i)) return;
      for (const v of ring) {
        const hit = grid.nearestHit(v, min, i);
        if (hit.owner >= 0 && hit.d < min && !kill.has(hit.owner)) {
          const other = hit.owner;
          kill.add(Math.abs(signedArea(cur[other] as Poly)) < Math.abs(signedArea(ring)) ? other : i);
          if (kill.has(i)) return;
        }
      }
    });
    if (kill.size === 0) break;
    dropped += kill.size;
    cur = cur.filter((_, i) => !kill.has(i));
  }
  return { rings: cur, dropped };
}

/** Segments with an owner, in a uniform grid, for fast nearest-distance queries. */
class SegGrid {
  private cells = new Map<number, number[]>();
  private segs: { a: Pt; b: Pt; owner: number }[] = [];
  private stamp: number[] = [];
  private tick = 0;
  constructor(private cell = 0.35) {}

  private key(ix: number, iy: number): number {
    return ix * 100003 + iy;
  }

  addRing(ring: Poly, owner: number): void {
    for (let i = 0; i < ring.length; i++) this.add(ring[i] as Pt, ring[(i + 1) % ring.length] as Pt, owner);
  }

  add(a: Pt, b: Pt, owner: number): void {
    const idx = this.segs.length;
    this.segs.push({ a, b, owner });
    this.stamp.push(0);
    const x0 = Math.floor(Math.min(a[0], b[0]) / this.cell);
    const x1 = Math.floor(Math.max(a[0], b[0]) / this.cell);
    const y0 = Math.floor(Math.min(a[1], b[1]) / this.cell);
    const y1 = Math.floor(Math.max(a[1], b[1]) / this.cell);
    const n = (x1 - x0 + 1) * (y1 - y0 + 1);
    if (n > 4000) {
      // a very long diagonal: register along the line instead of the whole bbox
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (this.cell / 2));
      for (let s = 0; s <= steps; s++) this.put(Math.floor((a[0] + ((b[0] - a[0]) * s) / steps) / this.cell), Math.floor((a[1] + ((b[1] - a[1]) * s) / steps) / this.cell), idx, 1);
      return;
    }
    for (let ix = x0; ix <= x1; ix++) for (let iy = y0; iy <= y1; iy++) this.put(ix, iy, idx, 0);
  }

  private put(ix: number, iy: number, idx: number, spread: number): void {
    for (let dx = -spread; dx <= spread; dx++) {
      for (let dy = -spread; dy <= spread; dy++) {
        const k = this.key(ix + dx, iy + dy);
        const list = this.cells.get(k);
        if (list) {
          if (list[list.length - 1] !== idx) list.push(idx);
        } else this.cells.set(k, [idx]);
      }
    }
  }

  /** Nearest distance from p to any segment whose owner != exclude, up to maxD; Infinity if none. */
  nearest(p: Pt, maxD: number, exclude = -1): number {
    return this.nearestHit(p, maxD, exclude).d;
  }

  nearestHit(p: Pt, maxD: number, exclude = -1): { d: number; owner: number } {
    this.tick++;
    let best = Infinity;
    let owner = -1;
    const x0 = Math.floor((p[0] - maxD) / this.cell);
    const x1 = Math.floor((p[0] + maxD) / this.cell);
    const y0 = Math.floor((p[1] - maxD) / this.cell);
    const y1 = Math.floor((p[1] + maxD) / this.cell);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        const list = this.cells.get(this.key(ix, iy));
        if (!list) continue;
        for (const idx of list) {
          if (this.stamp[idx] === this.tick) continue;
          this.stamp[idx] = this.tick;
          const s = this.segs[idx] as { a: Pt; b: Pt; owner: number };
          if (s.owner === exclude) continue;
          const d = distPointSeg(p, s.a, s.b);
          if (d < best) {
            best = d;
            owner = s.owner;
          }
        }
      }
    }
    return best <= maxD ? { d: best, owner } : { d: Infinity, owner: -1 };
  }
}

interface Measured {
  minRib: number | null;
  minRibAt: Point2 | null;
  minBorder: number | null;
  minBorderAt: Point2 | null;
  minBoss: number | null;
  minBossAt: Point2 | null;
  minRing: number | null;
  minRingAt: Point2 | null;
}

/** Measure the real webs on the OUTPUT geometry (tessellated loops), not the parameters. */
function measure(source: LightenSource, pocketRings: Poly[], r: Regions): Measured {
  const SEARCH = 0.7;
  const pockets = new SegGrid();
  const others = new SegGrid();
  pocketRings.forEach((p, i) => {
    pockets.addRing(p, i);
    others.addRing(p, i);
  });
  const existing = [...source.cutouts, ...source.pockets].map((l) => loopPoly(l, MEASURE_TOL));
  existing.forEach((p, i) => others.addRing(p, 100000 + i));
  const outlineGrid = new SegGrid();
  outlineGrid.addRing(r.outline, 0);

  const m: Measured = { minRib: null, minRibAt: null, minBorder: null, minBorderAt: null, minBoss: null, minBossAt: null, minRing: null, minRingAt: null };
  const upd = (cur: number | null, d: number): boolean => Number.isFinite(d) && (cur === null || d < cur);
  pocketRings.forEach((ring, i) => {
    for (const p of ring) {
      const dr = others.nearest(p, SEARCH, i);
      if (upd(m.minRib, dr)) {
        m.minRib = dr;
        m.minRibAt = p;
      }
      const db = outlineGrid.nearest(p, SEARCH);
      if (upd(m.minBorder, db)) {
        m.minBorder = db;
        m.minBorderAt = p;
      }
    }
  });
  // outline vertices against pocket edges (a corner of the outline can be the closest point)
  for (const p of r.outline) {
    const d = pockets.nearest(p, SEARCH);
    if (upd(m.minBorder, d)) {
      m.minBorder = d;
      m.minBorderAt = p;
    }
  }
  for (const h of source.holes) {
    const d = pockets.nearest(h.center, h.diameter / 2 + SEARCH);
    if (!Number.isFinite(d)) continue;
    const web = d - h.diameter / 2;
    if (h.diameter < BOLT_SIZE_MAX) {
      if (upd(m.minBoss, web)) {
        m.minBoss = web;
        m.minBossAt = h.center;
      }
    } else if (upd(m.minRing, web)) {
      m.minRing = web;
      m.minRingAt = h.center;
    }
  }
  return m;
}

/** Exact area of a loop list. */
const loopsArea = (loops: Loop[]): number => loops.reduce((s, l) => s + l.area, 0);

/**
 * Cutting time estimate (minutes), documented: the real number comes from the CAM.
 * Per pocket: levels = ceil(cut depth / doc); a through pocket over CLEAR_CUTOUT_MAX_AREA (0.75 sq in) is profiled with
 * tabs (perimeter x levels / feed), anything else is cleared (area / stepover of tool path + one finishing perimeter, x
 * levels / feed). Plus one ramp entry per level (doc / tan(ramp angle) at the ramp feed) and 0.1 min per pocket for
 * rapids and retracts. Perimeters are those of the part, not the tool centre line.
 */
function estimateMinutes(source: LightenSource, depth: number | null, loops: Loop[], rings: Poly[]): number {
  const mat = MATERIALS[source.material];
  const cutDepth = depth ?? source.thickness + HEIGHTS.overcut;
  const levels = Math.max(1, Math.ceil(cutDepth / mat.doc));
  const rampLen = mat.doc / Math.tan((mat.rampAngleDeg * Math.PI) / 180);
  let minutes = 0;
  loops.forEach((l, i) => {
    const per = Math.max(0, ringLength(rings[i] as Poly) - 8 * TOOL.radius);
    const profile = depth === null && l.area > CLEAR_CUTOUT_MAX_AREA;
    const length = profile ? per : l.area / mat.stepover + per;
    minutes += (length * levels) / mat.feed + (rampLen * levels) / mat.rampFeed + 0.1;
  });
  return minutes;
}

const emptyStats = (areaBefore: number, weightBefore: number): LightenStats => ({
  areaBefore,
  areaAfter: areaBefore,
  weightBefore,
  weightAfter: weightBefore,
  percentSaved: 0,
  minRib: null,
  minBorder: null,
  minBoss: null,
  pocketCount: 0,
  addedMinutes: 0,
});

function sourceArea(source: LightenSource): number {
  const sub = (l: Loop): number => l.area;
  const holes = source.holes.reduce((s, h) => s + (Math.PI * h.diameter * h.diameter) / 4, 0);
  return Math.max(0, sub(source.outline) - holes - source.cutouts.reduce((s, l) => s + sub(l), 0) - source.pockets.reduce((s, l) => s + sub(l), 0));
}

/** Stable pocket order: bottom to top, left to right (rounded so noise does not reorder). */
function sortRings(rings: Poly[]): Poly[] {
  const key = (p: Poly): [number, number] => {
    const b = bbox(p);
    return [Math.round(b[1] * 100), Math.round(b[0] * 100)];
  };
  return [...rings].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    return ka[0] - kb[0] || ka[1] - kb[1];
  });
}

function shapeRing(s: CutShape): Poly {
  if (s.kind === "circle") return disc(s.center, s.diameter / 2);
  const len = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  if (len < 1e-9) return disc(s.a, s.width / 2);
  const out = strokes([[s.a, s.b]], s.width / 2);
  return out[0] ?? [];
}

export const buildPlatePockets: BuildPlatePockets = (source, params, layout) => {
  const areaBefore = sourceArea(source);
  const density = DENSITY_LB_PER_IN3[source.material];
  const weightBefore = source.volume * density;
  const none = (issues: LightenIssue[], allowed: Loop[] = []): PlateLightenResult => ({
    pockets: [],
    depth: null,
    allowed,
    stats: emptyStats(areaBefore, weightBefore),
    issues,
  });

  // 1. parameters and layout
  const parsed = plateLightenParamsSchema.safeParse(params);
  if (!parsed.success) {
    return none(parsed.error.issues.map((i) => issue("params_invalid", "error", `${i.path.join(".") || "settings"}: ${i.message}`)));
  }
  const p = parsed.data;
  const issues: LightenIssue[] = [];
  if (source.material === "polycarbonate") {
    return none([issue("polycarbonate", "error", "Polycarbonate is never pocketed (5090 standard): it notches and cracks. Leave it solid.")]);
  }
  if (source.material === "al6061_tube") issues.push(issue("not_a_plate", "warning", "This material is box tube, not plate."));
  if (!(source.thickness > 0) || !Number.isFinite(source.thickness) || !(source.volume >= 0)) {
    return none([issue("source_bad", "error", "The source plate has no usable thickness or volume.")]);
  }
  const bad = validateLayout(source, p, layout);
  if (bad.some((i) => i.severity === "error")) return none(bad);
  issues.push(...bad);

  // 2. depth
  let depth: number | null = null;
  if (p.depth.kind === "pocket") {
    depth = p.depth.depth;
    const floor = source.thickness - depth;
    if (floor < FLOOR_MIN - 1e-9) {
      issues.push(issue("floor_thin", "error", `A pocket this deep leaves a floor of only ${floor.toFixed(3)} in. Keep at least ${FLOOR_MIN} in, or cut all the way through.`));
    }
    if (source.thickness <= 0.07) {
      issues.push(issue("pocket_in_1_16", "warning", "Pockets in 1/16 in plate leave almost nothing to hold. Cut through or leave it solid."));
    }
  }

  // 3. pockets
  for (const k of Object.keys(lastTiming)) delete lastTiming[k];
  let tt = performance.now();
  const r = regionsFor(source, p);
  tt = lap('regions', tt);
  const textPlan = planTexts(p.texts, r.allowedBase, "");
  issues.push(...textPlan.issues);
  for (const t of textPlan.placed) {
    if (t.item.mode === "engraved" && source.thickness - t.item.depth < FLOOR_MIN - 1e-9) {
      issues.push(issue("floor_thin", "error", `Engraving "${t.item.text}" ${t.item.depth} in deep leaves a floor of only ${(source.thickness - t.item.depth).toFixed(3)} in. Keep at least ${FLOOR_MIN} in.`, t.item.at));
    }
  }
  const radii: number[] = [p.fillet];
  r.holeReach.forEach((x) => radii.push(x));
  let rings: Poly[] = [];
  let loops: Loop[] = [];
  let longestRib = 0;
  let longestAt: Point2 | null = null;
  const fitRadii = [...new Set(radii.map((x) => round6(x)))];

  if (layout.kind === "ribs") {
    if (p.pattern === "radial" && !bearingBore(source)) {
      issues.push(issue("radial_no_bore", "error", "Radial needs a bearing bore (a hole of 1/2 in or more) to build the spokes around. Pick another pattern."));
    } else if (layout.graph.ribs.length === 0) {
      issues.push(issue("no_ribs", "error", "There are no ribs, so the whole plate would be one pocket. The pattern may be too fine for this plate: use a bigger cell size."));
    }
    const at = new Map(layout.graph.nodes.map((n) => [n.id, n.at] as const));
    for (const e of layout.graph.ribs) {
      const a = at.get(e.a);
      const b = at.get(e.b);
      if (!a || !b) continue;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len > longestRib) {
        longestRib = len;
        longestAt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      }
    }
    if (longestRib > RIB_WARN_LENGTH) {
      issues.push(issue("rib_long", "warning", `A rib is ${longestRib.toFixed(1)} in long between nodes. Over ${RIB_WARN_LENGTH} in it can buckle: add a node in the middle.`, longestAt));
    }
    if (!issues.some((i) => i.severity === "error")) {
      const built = ribPockets(r, layout.graph, p);
      tt = lap('ribPockets', tt);
      if (built.ties > 0) issues.push(issue("tie_in", "info", `Added ${built.ties} tie-in rib${built.ties === 1 ? "" : "s"} so no boss or cutout is left floating inside a pocket.`));
      if (built.stuck > 0) issues.push(issue("island", "error", "A pocket would surround a boss or cutout and could not be tied in. Add a rib to it."));
      const filtered = openAndFilter(built.rings, p);
      let opened = filtered.rings;
      if (filtered.tooSmall > 0) issues.push(issue("small_pocket_dropped", "info", `Left ${filtered.tooSmall} pocket${filtered.tooSmall === 1 ? "" : "s"} out because ${filtered.tooSmall === 1 ? "it was" : "they were"} too small or too narrow for the 1/8 in bit to clear (a pocket needs room for a ${MIN_INSCRIBED_DIAMETER} in circle and ${MIN_POCKET_AREA} sq in). That material stays solid.`));
      const thin = dropThinWebs(opened, LIGHTEN_MIN.rib + 0.005 > p.ribWidth ? p.ribWidth - 0.005 : LIGHTEN_MIN.rib + 0.005);
      opened = thin.rings;
      if (thin.dropped > 0) issues.push(issue("thin_web_dropped", "info", `Left ${thin.dropped} small pocket${thin.dropped === 1 ? "" : "s"} out where two pockets squeezed past a boss and the web between them would have been thinner than ${LIGHTEN_MIN.rib} in.`));
      rings = sortRings(opened);
      lastRings.rings = rings;
      tt = lap('opening', tt);
      for (const ring of rings) {
        const loop = polyToLoop(ring, { radii: fitRadii });
        if (loop) loops.push(loop);
      }
      if (loops.length !== rings.length) rings = rings.filter((ring) => polyToLoop(ring, { radii: fitRadii }) !== null);
      tt = lap('fit', tt);
    }
  } else {
    const erodedCache = new Map<number, Poly[]>();
    const sorted = [...layout.shapes];
    const rs: Poly[] = [];
    for (const s of sorted) {
      const ring = shapeRing(s);
      if (ring.length < 3) continue;
      const radius = s.kind === "circle" ? s.diameter / 2 : s.width / 2;
      if (radius < LIGHTEN_MIN.fillet - 1e-9) {
        issues.push(issue("fillet_small", "error", `Shape ${s.id} has a corner radius of ${radius.toFixed(3)} in. The minimum is ${LIGHTEN_MIN.fillet} in.`, s.kind === "circle" ? s.center : s.a));
        continue;
      }
      // must lie wholly inside the allowed region (never clipped silently): the centre line stays inside `allowed`
      // eroded by the shape's radius (1e-4 slack for the polygon approximation)
      const key = round6(radius - 1e-4);
      let inner = erodedCache.get(key);
      if (!inner) {
        inner = offset(r.allowed, -(radius - 1e-4));
        erodedCache.set(key, inner);
      }
      const ends: Pt[] = s.kind === "circle" ? [s.center] : [s.a, s.b];
      const iv = ends.length === 2 ? clipSegmentToRegion(ends[0] as Pt, ends[1] as Pt, inner) : [];
      const fits = ends.length === 1 ? pointInPolys(ends[0] as Pt, inner) : iv.length === 1 && (iv[0] as [number, number])[0] < 1e-9 && (iv[0] as [number, number])[1] > 1 - 1e-9;
      if (!fits) {
        issues.push(issue("shape_outside", "error", `Shape ${s.id} reaches outside the area that may be cut (border, boss, ring, cutout or keep-out). Move it or delete it.`, s.kind === "circle" ? s.center : s.a));
        continue;
      }
      if (Math.abs(signedArea(ring)) < MIN_POCKET_AREA) continue;
      rs.push(ring);
      loops.push(s.kind === "circle" ? circleLoop(s.center, s.diameter / 2) : slotLoop(s.a, s.b, s.width));
    }
    rings = rs;
    // order like the ring pockets: bottom to top, left to right
    const order = loops.map((l, i) => ({ l, ring: rings[i] as Poly, k: [Math.round(l.bbox[1] * 100), Math.round(l.bbox[0] * 100)] as [number, number] }));
    order.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1]);
    loops = order.map((o) => o.l);
    rings = order.map((o) => o.ring);
    if (p.pattern === "circles") issues.push(issue("circles_info", "info", "Standards: triangles, not swiss cheese. Round holes lighten, but triangles between the bolts carry load better."));
    // shapes touching each other: the web between two shapes
  }

  if (loops.length > LIGHTEN_LIMITS.maxPockets) {
    issues.push(issue("too_many_pockets", "error", `${loops.length} pockets is more than the ${LIGHTEN_LIMITS.maxPockets} the tool allows. Use a bigger cell size.`));
  }
  const segs = loops.reduce((s, l) => s + l.segments.length, 0);
  if (segs > LIGHTEN_LIMITS.maxSegments) {
    issues.push(issue("too_complex", "error", `The pockets have ${segs} segments, more than the ${LIGHTEN_LIMITS.maxSegments} the tool allows. Use a bigger cell size.`));
  }
  if (loops.length === 0 && textPlan.cuts.length === 0 && !issues.some((i) => i.severity === "error")) {
    issues.push(issue("no_pockets", "error", "The pattern does not fit anywhere on this plate. Try a bigger cell size, a thinner rib, a smaller border or fewer keep-outs."));
  }

  // 4. numbers
  const throughText = textPlan.cuts.filter((c) => c.depth === null).map((c) => c.loop);
  const measured = [...loops, ...throughText];
  const m = measured.length > 0 ? measure(source, measured.map((l) => loopPoly(l, MEASURE_TOL)), r) : null;
  const removedArea = loopsArea(loops) + textPlan.throughArea;
  const cut = depth ?? source.thickness;
  const removedVolume = loopsArea(loops) * cut + textPlan.throughArea * source.thickness + textPlan.engravedVolume;
  const weightAfter = Math.max(0, weightBefore - removedVolume * density);
  const percentSaved = weightBefore > 0 ? (100 * (weightBefore - weightAfter)) / weightBefore : 0;
  const textMinutes = textPlan.placed.reduce((sum, t) => {
    const rs = t.build.region.filter((q) => signedArea(q) > 0);
    const ls = t.build.pieces.map((q) => q.loop);
    return ls.length === rs.length ? sum + estimateMinutes(source, t.item.mode === "engraved" ? t.item.depth : null, ls, rs) : sum;
  }, 0);
  const stats: LightenStats = {
    areaBefore,
    areaAfter: Math.max(0, areaBefore - removedArea),
    weightBefore,
    weightAfter,
    percentSaved,
    minRib: m?.minRib ?? null,
    minBorder: m?.minBorder ?? null,
    minBoss: m?.minBoss ?? null,
    pocketCount: loops.length + throughText.length,
    addedMinutes: (loops.length > 0 ? estimateMinutes(source, depth, loops, rings) : 0) + textMinutes,
  };

  tt = lap('measure', tt);
  // 5. checks on the measured numbers
  if (m) {
    const lim = (what: string, got: number | null, min: number, at: Point2 | null, code: string): void => {
      if (got !== null && got < min - MEASURE_SLACK) issues.push(issue(code, "error", `${what} is only ${got.toFixed(3)} in here. The minimum is ${min} in.`, at));
    };
    if (layout.kind === "shapes") lim("The web between two cut-outs", m.minRib, LIGHTEN_MIN.rib, m.minRibAt, "rib_thin");
    else lim("A rib", m.minRib, LIGHTEN_MIN.rib, m.minRibAt, "rib_thin");
    lim("The border", m.minBorder, LIGHTEN_MIN.border, m.minBorderAt, "border_thin");
    lim("The material around a bolt hole", m.minBoss, LIGHTEN_MIN.boltBoss, m.minBossAt, "boss_thin");
    lim("The ring around a bearing bore", m.minRing, LIGHTEN_MIN.bearingRing, m.minRingAt, "ring_thin");
  }
  for (const l of loops) {
    for (const s of l.segments) {
      if (s.kind === "arc" && s.ccw) {
        const rad = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
        if (rad < LIGHTEN_MIN.fillet - 0.0005) issues.push(issue("fillet_small", "error", `A pocket corner has a radius of ${rad.toFixed(3)} in. The minimum is ${LIGHTEN_MIN.fillet} in.`, s.center));
      }
    }
    if (!loopIsContinuous(l)) issues.push(issue("loop_gap", "error", "A pocket outline has a gap. This is a bug in the generator: please report it."));
  }
  if (weightBefore < 0.1) {
    issues.push(issue("light_part", "warning", `The part weighs only ${weightBefore.toFixed(2)} lb. Not worth the CAM time (standards: leave parts under about 0.1 lb solid).`));
  }
  if (loops.length > 0 && percentSaved < 10 && source.thickness > 0.07) {
    issues.push(issue("thinner_stock", "info", "This saves little. Thinner stock saves more than pockets (research: it is the most common weight saving in FRC)."));
  }
  if (p.pattern === "isogrid") {
    const [x0, y0, x1, y1] = bbox(r.outline);
    if (Math.min(x1 - x0, y1 - y0) < 6) issues.push(issue("isogrid_small", "info", "Isogrid is meant for big parts (over about 6 x 6 in). On a small plate a truss between the holes usually works better."));
  }
  issues.push(issue("no_fea", "info", "No FEA: re-check stress spots (near pivots, bolts and the load path)."));

  // 6. the area the pattern may use, for the editor's shading
  const allowedLoops: Loop[] = [];
  for (const ring of r.allowed) {
    const hole = signedArea(ring) < 0;
    const loop = polyToLoop(hole ? [...ring].reverse() : ring, { radii: fitRadii });
    if (loop) allowedLoops.push(hole ? reverseLoop(loop) : loop);
  }

  lap('allowedLoops', tt);
  return { pockets: loops, depth, ...(textPlan.cuts.length > 0 ? { textCuts: textPlan.cuts } : {}), allowed: allowedLoops, stats, issues };
};

/** The same loop traversed the other way (CW), for holes in the allowed region. */
function reverseLoop(loop: Loop): Loop {
  const segs = [...loop.segments].reverse().map((s) => (s.kind === "line" ? { kind: "line" as const, a: s.b, b: s.a } : { kind: "arc" as const, a: s.b, b: s.a, center: s.center, ccw: !s.ccw }));
  return { segments: segs, area: loop.area, bbox: loop.bbox };
}

void STEP_STRIDE;
