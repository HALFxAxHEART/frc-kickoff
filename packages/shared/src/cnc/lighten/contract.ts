/**
 * Phase 6 contracts: lightening tools.
 *
 *   6a  Plate auto-lightening: a finished plate job -> pattern -> pockets cut from the ORIGINAL solid.
 *   6b  Tube pattern generator: tube size + per-face patterns -> a generated tube STEP.
 *
 * Both end the same way: the server sends a BuildRequest to the sandboxed geometry worker (file queue, op "build"),
 * the worker writes output.step (+ output.dxf for plates) and answers with the normal AnalyzeResponse of the
 * GENERATED part. That report then goes through the same rules, CAM, G-code check and spec sheet as any upload,
 * so generated geometry passes exactly the same checks as an uploaded part.
 *
 * Who owns what:
 *   - lighten/plate.ts, lighten/tube.ts, lighten/arcs.ts (shared TS, runs in the browser AND the server): the layout,
 *     the pocket shapes, the live checks and the weight numbers. The server never trusts loops from the browser: it
 *     re-runs the generator on the submitted spec and sends ITS result to the worker.
 *   - apps/geometry (Python): only extrudes/cuts the loops it is given, writes STEP/DXF, then analyses the result.
 *   - The Pydantic mirror of BuildRequest lives in apps/geometry/cnc_geometry/build_request.py; the fixture JSONs in
 *     ./fixtures are checked by both test suites (same pattern as report.ts).
 *
 * Frames and units: exactly those of report.ts (inches; plate frame = the report's plate frame, top face z = 0;
 * tube face frame = x along the tube from the start end, y across the face from its front edge, seen from outside).
 */
import { z } from "zod";
import { loopSchema, point2Schema, tubeFaceNameSchema } from "../report";
import type { Loop, Point2, TubeFaceName } from "../report";
import type { MaterialId } from "../types";
import { FONT_IDS } from "./fonts";

export const LIGHTEN_SCHEMA_VERSION = 1 as const;

/** Closest two side clamps may be, inches (two clamps closer than this leave no room to machine between them). */
export const CLAMP_GAP_MIN = 8;

/* ------------------------------------------------------------------------------------------------------------------
 * Limits (also the Zod caps, so a hostile spec can't make the server or the worker do unbounded work)
 * ---------------------------------------------------------------------------------------------------------------- */
export const LIGHTEN_LIMITS = {
  maxNodes: 1500,
  maxRibs: 4000,
  maxShapes: 1500,
  maxKeepOuts: 50,
  maxPockets: 800,
  /** segments over all loops in one BuildRequest */
  maxSegments: 60_000,
  maxTubeFeaturesPerFace: 400,
} as const;

/**
 * The 5090 CAD Standards §4 minimums (same numbers as rules.ts WEB_MIN and the inside-corner rule). The generators may
 * never go below these; sliders start at the defaults.
 */
export const LIGHTEN_MIN = { rib: 0.14, border: 0.125, bearingRing: 0.2, boltBoss: 0.3, fillet: 0.1 } as const;

/** Densities, lb per cubic inch, for the weight numbers. 6061 2.70 g/cc, PC 1.20, HDPE 0.95, acetal 1.41 (MatWeb
 * typical values); plywood/MDF ~0.68 g/cc is a JUDGEMENT average of birch ply (0.63-0.70) and MDF (0.70-0.75). */
export const DENSITY_LB_PER_IN3: Record<MaterialId, number> = {
  al6061: 0.0975,
  al6061_tube: 0.0975,
  polycarbonate: 0.0434,
  hdpe: 0.0343,
  delrin: 0.0509,
  plywood: 0.0246,
};

/* ------------------------------------------------------------------------------------------------------------------
 * 6a  Plate lightening spec (what the browser edits and the server re-runs)
 * ---------------------------------------------------------------------------------------------------------------- */

/**
 * Patterns. Rib patterns produce a rib GRAPH (nodes + ribs); pockets are the regions between thickened ribs inside the
 * allowed area. Shape patterns produce discrete cut shapes. Research table: .cnc-build/phase6/research-patterns.md.
 *   truss    load-path triangles: ribs between the holes/bosses (Delaunay of the anchors), the standards' default
 *   isogrid  equilateral triangle lattice
 *   hex      honeycomb lattice
 *   radial   spokes out from a bearing bore plus a ring (the "lightning" wheel look)
 *   circles  round lightening holes (the standards call this "swiss cheese": allowed, with a note)
 *   slots    obround slots
 */
export const platePatternSchema = z.enum(["truss", "isogrid", "hex", "radial", "circles", "slots", "diamonds", "x_truss", "chevrons", "alt_triangles", "double_triangles", "nested_triangles", "stagger_circles"]);
export type PlatePattern = z.infer<typeof platePatternSchema>;
export const RIB_PATTERNS: readonly PlatePattern[] = ["truss", "isogrid", "hex", "radial", "diamonds", "x_truss", "chevrons", "alt_triangles", "double_triangles", "nested_triangles"];

/** Clear zone around each text (phase 8): default and top of the range, inches. */
export const TEXT_CLEAR_DEFAULT = 0.25;
export const TEXT_CLEAR_MAX = 1;

/** Text cut into a plate or a tube face (phase 7). `at` = centre of the text; plate frame or tube face frame. */
export const textItemSchema = z.object({
  /** letters, numbers, spaces and . , : ; ! ? + - / # & ( ) _ ' = * % @ */
  text: z.string().min(1).max(32).regex(/^[A-Za-z0-9 .,:;!?+\-/#&()_'=*%@]*$/),
  /** engraved = blind pocket `depth` deep; through = cut out (stencil font, counts as lightening) */
  mode: z.enum(["engraved", "through"]),
  /** cap height of the letters, inches (min 0.55 engraved, 0.85 through, measured in text.test.ts; text.ts enforces by mode) */
  height: z.number().min(0.25).max(6),
  at: point2Schema,
  angleDeg: z.number().min(-180).max(180),
  /** engraved depth, inches (ignored for through) */
  depth: z.number().min(0.01).max(0.05),
  /** which font (phase 8); absent = Passion One Black, what every phase 7 spec used */
  font: z.enum(FONT_IDS).optional(),
  /** clear zone (phase 8): no pattern hole or cutout inside the text's box grown by this many inches; absent = TEXT_CLEAR_DEFAULT */
  clearMargin: z.number().min(0).max(TEXT_CLEAR_MAX).optional(),
  /** tube faces only (phase 8): "along" reads along the tube, "across" is turned 90 degrees. Overrides angleDeg on a tube; absent = angleDeg is used */
  orientation: z.enum(["along", "across"]).optional(),
});
export type TextItem = z.infer<typeof textItemSchema>;
/** Defaults for a new text. The height is per font and mode: see textDefaultHeight() in text.ts (the old fixed 0.5 was below every font's minimum). */
export const TEXT_DEFAULTS = { mode: "engraved", angleDeg: 0, depth: 0.02, clearMargin: TEXT_CLEAR_DEFAULT } as const;

export const plateLightenParamsSchema = z.object({
  pattern: platePatternSchema,
  /** rib width between pockets (>= LIGHTEN_MIN.rib) */
  ribWidth: z.number().min(LIGHTEN_MIN.rib).max(1),
  /** pocket corner fillet radius (>= LIGHTEN_MIN.fillet) */
  fillet: z.number().min(LIGHTEN_MIN.fillet).max(1),
  /** solid border kept along the outline (>= LIGHTEN_MIN.border) */
  border: z.number().min(LIGHTEN_MIN.border).max(2),
  /** solid ring kept around bolt holes (diameter < 0.3), measured from the hole edge (>= 0.30) */
  boltBoss: z.number().min(LIGHTEN_MIN.boltBoss).max(2),
  /** solid ring around bearing bores and any other hole >= 0.3 (>= 0.20) */
  bearingRing: z.number().min(LIGHTEN_MIN.bearingRing).max(2),
  /** lattice cell size (isogrid/hex: cell edge; circles: hole diameter; slots: slot width) */
  cellSize: z.number().min(0.25).max(12),
  /** extra lattice/shape parameter: slots = slot length; circles = pitch; radial = number of spokes; others ignore */
  cellSize2: z.number().min(0).max(24),
  /** lattice rotation, degrees */
  angleDeg: z.number().min(-180).max(180),
  /** lattice origin shift, inches (lets the student slide the pattern) */
  offset: point2Schema,
  /** "through" cuts, or blind pockets this deep (never in polycarbonate; must leave >= 0.03 floor, rules FLOOR_MIN) */
  depth: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("through") }),
    z.object({ kind: z.literal("pocket"), depth: z.number().positive() }),
  ]),
  /** keep-out zones the student draws (bumper mounts, things that get hit): no pocket enters them */
  keepOuts: z
    .array(z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("rect"), min: point2Schema, max: point2Schema }),
      z.object({ kind: z.literal("circle"), center: point2Schema, radius: z.number().positive() }),
    ]))
    .max(LIGHTEN_LIMITS.maxKeepOuts),
  /** text to engrave or cut (phase 7); absent = none */
  texts: z.array(textItemSchema).max(4).optional(),
});
export type PlateLightenParams = z.infer<typeof plateLightenParamsSchema>;

export const ribGraphSchema = z.object({
  nodes: z.array(z.object({ id: z.string().min(1).max(24), at: point2Schema })).max(LIGHTEN_LIMITS.maxNodes),
  ribs: z.array(z.object({ a: z.string().min(1).max(24), b: z.string().min(1).max(24) })).max(LIGHTEN_LIMITS.maxRibs),
});
export type RibGraph = z.infer<typeof ribGraphSchema>;

export const cutShapeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("circle"), id: z.string().min(1).max(24), center: point2Schema, diameter: z.number().positive() }),
  /** obround: centers of the two end arcs + full width */
  z.object({ kind: z.literal("slot"), id: z.string().min(1).max(24), a: point2Schema, b: point2Schema, width: z.number().positive() }),
]);
export type CutShape = z.infer<typeof cutShapeSchema>;

export const plateLayoutSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("ribs"), graph: ribGraphSchema }),
  z.object({ kind: z.literal("shapes"), shapes: z.array(cutShapeSchema).max(LIGHTEN_LIMITS.maxShapes) }),
]);
export type PlateLayout = z.infer<typeof plateLayoutSchema>;

/** What the browser submits. `layout` is the edited layout (start: autoLayout()). */
export const plateLightenSpecSchema = z.object({
  version: z.literal(LIGHTEN_SCHEMA_VERSION),
  sourceJobId: z.string().min(1).max(64),
  params: plateLightenParamsSchema,
  layout: plateLayoutSchema,
});
export type PlateLightenSpec = z.infer<typeof plateLightenSpecSchema>;

/** One problem the live editor shows (in red when severity is "error": the server refuses to build those). */
export interface LightenIssue {
  code: string;
  severity: "error" | "warning" | "info";
  message: string;
  /** where (plate frame or tube face frame) */
  at: Point2 | null;
  /** tube only */
  face?: TubeFaceName;
}

export interface LightenStats {
  /** square inches of top face, before and after */
  areaBefore: number;
  areaAfter: number;
  /** pounds (volume x DENSITY_LB_PER_IN3) */
  weightBefore: number;
  weightAfter: number;
  /** 0..100 */
  percentSaved: number;
  /** thinnest rib / border / boss actually produced (null if none) */
  minRib: number | null;
  minBorder: number | null;
  minBoss: number | null;
  pocketCount: number;
  /** rough extra cutting time, minutes (perimeter x passes / feed + ramps); the real number comes from the CAM */
  addedMinutes: number;
}

/** One piece of text to cut: outer boundary, the uncut islands inside it (engraved counters), depth null = through. */
export interface TextCut {
  loop: Loop;
  islands: Loop[];
  depth: number | null;
}

/** The pockets to cut, ready for the worker. Loops follow report.ts rules (outer CCW, arcs never full circles). */
export interface PlateLightenResult {
  /** each pocket boundary; holes inside a pocket are not possible (bosses are kept outside pockets) */
  pockets: Loop[];
  /** null = through */
  depth: number | null;
  /** text pieces (phase 7), each with its own depth; absent = no text */
  textCuts?: TextCut[];
  /** the area the pattern may use (for the editor's shading), as loops */
  allowed: Loop[];
  stats: LightenStats;
  issues: LightenIssue[];
}

/** The plate facts the generator needs: report.plate + the material. The server sends exactly this to the editor. */
export interface LightenSource {
  jobId: string;
  name: string;
  material: MaterialId;
  thickness: number;
  outline: Loop;
  holes: { id: string; center: Point2; diameter: number; through: boolean }[];
  /** existing through cutouts and pockets stay as they are and are kept clear by `ribWidth` */
  cutouts: Loop[];
  pockets: Loop[];
  /** volume of the original part, cubic inches */
  volume: number;
}

/* Generator API (implemented in lighten/plate.ts) -------------------------------------------------------------------
 *   defaultPlateParams(source: LightenSource, pattern?: PlatePattern): PlateLightenParams
 *   autoLayout(source: LightenSource, params: PlateLightenParams): PlateLayout
 *   buildPlatePockets(source: LightenSource, params: PlateLightenParams, layout: PlateLayout): PlateLightenResult
 * Pure, deterministic, no DOM; must run a 12 x 12 in plate with ~40 holes in < 150 ms in the browser (live dragging).
 * buildPlatePockets refuses (issue severity "error") polycarbonate, tubes, rib < 0.14, fillet < 0.10, and any pocket
 * that would break a LIGHTEN_MIN rule; pockets whose area is < ~0.05 sq in (not worth cutting) are dropped silently.
 */
export type DefaultPlateParams = (source: LightenSource, pattern?: PlatePattern) => PlateLightenParams;
export type AutoLayout = (source: LightenSource, params: PlateLightenParams) => PlateLayout;
export type BuildPlatePockets = (source: LightenSource, params: PlateLightenParams, layout: PlateLayout) => PlateLightenResult;

/* ------------------------------------------------------------------------------------------------------------------
 * 6b  Tube pattern spec
 * ---------------------------------------------------------------------------------------------------------------- */

const ribTube = <K extends string>(kind: K) =>
  z.object({ kind: z.literal(kind), rib: z.number().min(LIGHTEN_MIN.rib).max(1), fillet: z.number().min(LIGHTEN_MIN.fillet).max(1), pitch: z.number().min(0.5).max(24) });

export const tubePatternSchema = z.discriminatedUnion("kind", [
  /** round lightening holes on the face centerline */
  z.object({ kind: z.literal("circles"), diameter: z.number().min(0.14).max(4), pitch: z.number().min(0.25).max(24) }),
  /** obround slots along the tube */
  z.object({ kind: z.literal("slots"), width: z.number().min(0.2).max(4), length: z.number().min(0.25).max(24), pitch: z.number().min(0.5).max(36) }),
  /** alternating up/down triangles (truss look), filleted corners, `rib` between neighbours */
  z.object({ kind: z.literal("triangles"), rib: z.number().min(LIGHTEN_MIN.rib).max(1), fillet: z.number().min(LIGHTEN_MIN.fillet).max(1), pitch: z.number().min(0.5).max(24) }),
  /** rib-and-pocket patterns (phase 7), drawn as ribs of width `rib` with filleted pockets between: diamond lattice, X braces, chevron bands, triangles with verticals, nested triangles */
  ribTube("diamonds"),
  ribTube("x_truss"),
  ribTube("chevrons"),
  ribTube("double_triangles"),
  ribTube("nested_triangles"),
  /** two staggered rows of round holes (diameter `diameter`, centres `pitch` apart along the tube, alternating sides of the centreline) */
  z.object({ kind: z.literal("stagger_circles"), diameter: z.number().min(0.14).max(2), pitch: z.number().min(0.25).max(24) }),
  /** vendor bearing tube: round bores of `boreDiameter` on the centreline every `borePitch`, grid holes between them */
  z.object({ kind: z.literal("bore_grid"), boreDiameter: z.number().min(0.5).max(1.5), borePitch: z.number().min(0.5).max(12), holeDiameter: z.number().min(0.14).max(0.3), rows: z.number().int().min(1).max(3) }),
  /** bolt holes on the 1/2 in grid (pre-drilled tube look): `rows` across the face, every `every` grid steps */
  z.object({ kind: z.literal("grid_holes"), diameter: z.number().min(0.14).max(0.3), rows: z.number().int().min(1).max(3), every: z.number().int().min(1).max(8) }),
]);
export type TubePattern = z.infer<typeof tubePatternSchema>;

export const tubeFaceSpecSchema = z.object({
  face: tubeFaceNameSchema,
  pattern: tubePatternSchema,
  /** pattern starts this far from the START end (the end against the jig stop) */
  startOffset: z.number().min(0).max(48),
  /** pattern ends this far from the FAR end */
  endOffset: z.number().min(0).max(48),
  /** clear distance from the face edges (rounded tube corners), >= 0.125 */
  edgeMargin: z.number().min(0.125).max(1),
  /** text on this face (phase 7); absent = none. `at` is in the face frame (x along the tube from the start end, y across) */
  texts: z.array(textItemSchema).max(4).optional(),
});
export type TubeFaceSpec = z.infer<typeof tubeFaceSpecSchema>;

/** The vendors a team can buy its tube from (phase 8); the team's choice is a mentor setting, a job can override it. */
/** Shortest tube that may have plug holes (phase 8 fix). */
export const PLUG_MIN_TUBE_LENGTH = 3;
export const TUBE_VENDOR_IDS = ["wcp_punched", "swyft_grid_bearing"] as const;
export const tubeVendorSchema = z.enum(TUBE_VENDOR_IDS);
export type TubeVendorId = z.infer<typeof tubeVendorSchema>;
export const DEFAULT_TUBE_VENDOR: TubeVendorId = "wcp_punched";

/** Bolt holes for a tube plug at one end (phase 8). Faces default to the two the plug bolts through (see plugData.ts). */
export const plugEndSchema = z.object({
  on: z.boolean(),
  faces: z.array(tubeFaceNameSchema).min(1).max(4),
  bolts: z.union([z.literal(1), z.literal(2)]),
});
export type PlugEnd = z.infer<typeof plugEndSchema>;

export const tubeSpecSchema = z
  .object({
    version: z.literal(LIGHTEN_SCHEMA_VERSION),
    /** display name for the job */
    name: z.string().trim().min(1).max(60),
    /** outer size; `width` = top/bottom face, `height` = front/back face (2 x 1 => 2, 1), same as report.ts */
    width: z.number().min(0.5).max(2),
    height: z.number().min(0.5).max(2),
    wall: z.number().min(0.04).max(0.25),
    length: z.number().min(2).max(47),
    /** faces to pattern, each at most once */
    faces: z.array(tubeFaceSpecSchema).min(1).max(4),
    /**
     * where the side clamps go, inches from the stop face. A setup note only: the clamps press the tube's sides and
     * the whole top face is cut, so the pattern ignores them (check the spindle clears every clamp before the first run). Default: chosen by the generator (defaultClampX).
     */
    clampX: z.array(z.number().min(0).max(47)).min(2).max(3),
    /** set while the faces are an untouched vendor preset (UNVERIFIED layouts); the spec sheet says so */
    vendorPreset: tubeVendorSchema.optional(),
    /** tube plug bolt holes at the start end (against the jig stop) and the far end (phase 8); absent = none */
    plugs: z.object({ start: plugEndSchema.optional(), end: plugEndSchema.optional() }).optional(),
  })
  .superRefine((s, ctx) => {
    if (new Set(s.faces.map((f) => f.face)).size !== s.faces.length) ctx.addIssue({ code: "custom", message: "each face at most once" });
    if (s.width < s.height) ctx.addIssue({ code: "custom", message: "the tube's width must be at least its height (a 2 x 1 tube is width 2, height 1)", path: ["width"] });
    if (s.length < 1.2 * s.width) ctx.addIssue({ code: "custom", message: "the tube must be at least 1.2 times as long as it is wide", path: ["length"] });
    const clamps = [...s.clampX].sort((a, b) => a - b);
    for (const [i, cx] of s.clampX.entries()) {
      if (!Number.isInteger(cx) || cx % 2 === 0) ctx.addIssue({ code: "custom", message: "each clamp must sit at an odd whole inch (the jig inserts)", path: ["clampX", i] });
      if (cx < 1 || cx > s.length - 1) ctx.addIssue({ code: "custom", message: "each clamp must be between 1 in from the stop and 1 in from the far end", path: ["clampX", i] });
    }
    clamps.forEach((cx, i) => {
      const prev = clamps[i - 1];
      if (prev !== undefined && cx - prev < CLAMP_GAP_MIN) ctx.addIssue({ code: "custom", message: `clamps must be at least ${CLAMP_GAP_MIN} in apart`, path: ["clampX"] });
    });
    if (s.wall * 2 >= Math.min(s.width, s.height)) ctx.addIssue({ code: "custom", message: "wall too thick for this tube" });
    if ((s.plugs?.start?.on || s.plugs?.end?.on) && s.length < PLUG_MIN_TUBE_LENGTH) {
      ctx.addIssue({ code: "custom", message: `With plug holes on, the tube must be at least ${PLUG_MIN_TUBE_LENGTH} in long (the plug holes sit 0.5 in from each end and the far-end holes are cut after an end-swap).`, path: ["length"] });
    }
    for (const end of ["start", "end"] as const) {
      const p = s.plugs?.[end];
      if (p && new Set(p.faces).size !== p.faces.length) ctx.addIssue({ code: "custom", message: "each plug face at most once", path: ["plugs", end, "faces"] });
    }
  });
export type TubeSpec = z.infer<typeof tubeSpecSchema>;

export interface TubeFaceFeatures {
  face: TubeFaceName;
  faceWidth: number;
  holes: { center: Point2; diameter: number }[];
  /** non-round cutouts (slots, triangles) in the face frame, CCW */
  loops: Loop[];
  /** text pieces (phase 7), each with its own depth (null = through the wall); absent = no text */
  textCuts?: TextCut[];
  /** the tube plug bolt holes (phase 8). They are also in `holes` (that is what gets cut); this list is for drawing them. */
  plugHoles?: { center: Point2; diameter: number }[];
}

export interface TubeResult {
  faces: TubeFaceFeatures[];
  /** clamp gaps actually left, [fromX, toX] */
  clampGaps: [number, number][];
  /** the order the programs run in, with the flip between them (same words the spec sheet prints) */
  flipOrder: { face: TubeFaceName; instruction: string; farEnd?: boolean; minutes?: number }[];
  stats: LightenStats;
  issues: LightenIssue[];
}

/* Generator API (implemented in lighten/tube.ts) ---------------------------------------------------------------------
 *   defaultTubeSpec(size: "2x1" | "1x1", length: number): TubeSpec
 *   defaultClampX(length: number, faces: TubeFaceSpec[]): number[]
 *   buildTube(spec: TubeSpec): TubeResult
 * Rules the generator enforces (issue "error" = the server refuses): pattern inside [max(startOffset,
 * MACHINE.tubeKeepOutStart), length - max(endOffset, MACHINE.tubeKeepOutEnd)]; nothing within edgeMargin of a face edge;
 * no feature in a clamp gap; webs between features >= LIGHTEN_MIN.rib; bolt-size holes on the 1/2 in grid along X.
 */
export type DefaultTubeSpec = (size: "2x1" | "1x1", length: number) => TubeSpec;
export type BuildTube = (spec: TubeSpec) => TubeResult;

/* ------------------------------------------------------------------------------------------------------------------
 * Server -> geometry worker: BuildRequest (file `build.json` next to request.json, request.json has "op": "build")
 * ---------------------------------------------------------------------------------------------------------------- */

/** Same checks as the worker's Pydantic BLoop (apps/geometry/cnc_geometry/build_request.py): closed chain, no zero-length line, no arc from a point to itself, arc ends equally far from the center. */
const LOOP_CLOSE_TOL = 1e-5;
const ARC_RADIUS_TOL = 1e-3;
const buildLoopSchema = loopSchema.superRefine((loop, ctx) => {
  const segs = loop.segments;
  segs.forEach((seg, i) => {
    const next = segs[(i + 1) % segs.length] ?? seg;
    if (Math.hypot(seg.b[0] - next.a[0], seg.b[1] - next.a[1]) > LOOP_CLOSE_TOL) {
      ctx.addIssue({ code: "custom", message: "a loop must be a closed chain (each segment ends where the next one starts)", path: ["segments", i] });
    }
    if (seg.kind === "line" && Math.hypot(seg.b[0] - seg.a[0], seg.b[1] - seg.a[1]) <= 0) {
      ctx.addIssue({ code: "custom", message: "a line segment must have a length", path: ["segments", i] });
    }
    if (seg.kind === "arc") {
      if (seg.a[0] === seg.b[0] && seg.a[1] === seg.b[1]) {
        ctx.addIssue({ code: "custom", message: "an arc must not start and end at the same point (use two half arcs)", path: ["segments", i] });
      }
      const ra = Math.hypot(seg.a[0] - seg.center[0], seg.a[1] - seg.center[1]);
      const rb = Math.hypot(seg.b[0] - seg.center[0], seg.b[1] - seg.center[1]);
      if (ra <= 0 || rb <= 0 || Math.abs(ra - rb) > ARC_RADIUS_TOL) {
        ctx.addIssue({ code: "custom", message: "an arc's start and end must be the same distance from its center", path: ["segments", i] });
      }
    }
  });
});

export const buildRequestSchema = z.discriminatedUnion("kind", [
  /**
   * Cut `cuts` into the plate in input.step. Loops are in the REPORT'S plate frame of that same input.step (the worker
   * re-derives the frame with the analyzer's own code and maps back, so the output stays in the STEP's original
   * coordinates and re-imports on top of the original in Onshape). depth null = through (whole thickness).
   */
  z.object({
    version: z.literal(LIGHTEN_SCHEMA_VERSION),
    kind: z.literal("plate_cut"),
    cuts: z.array(z.object({ loop: buildLoopSchema, depth: z.number().positive().nullable(), islands: z.array(buildLoopSchema).max(16).optional() })).min(1).max(LIGHTEN_LIMITS.maxPockets),
  }),
  /** Build a box tube from scratch (no input.step): outer corners rounded by `outerRadius`, features cut through the wall. */
  z.object({
    version: z.literal(LIGHTEN_SCHEMA_VERSION),
    kind: z.literal("tube"),
    width: z.number().positive(),
    height: z.number().positive(),
    wall: z.number().positive(),
    length: z.number().positive(),
    outerRadius: z.number().nonnegative(),
    faces: z
      .array(
        z.object({
          face: tubeFaceNameSchema,
          holes: z.array(z.object({ center: point2Schema, diameter: z.number().positive() })).max(LIGHTEN_LIMITS.maxTubeFeaturesPerFace),
          loops: z.array(buildLoopSchema).max(LIGHTEN_LIMITS.maxTubeFeaturesPerFace),
          /** text pieces; depth null = through the wall, else a blind engraving this deep from the outside */
          texts: z.array(z.object({ loop: buildLoopSchema, islands: z.array(buildLoopSchema).max(16).optional(), depth: z.number().positive().nullable() })).max(LIGHTEN_LIMITS.maxTubeFeaturesPerFace).optional(),
        }),
      )
      .max(4),
  }),
]);
export type BuildRequest = z.infer<typeof buildRequestSchema>;

/** Total segments in a BuildRequest (the server refuses > LIGHTEN_LIMITS.maxSegments before queuing). */
export function buildRequestSegments(req: BuildRequest): number {
  const segs = (ls: { segments: unknown[] }[] | undefined): number => (ls ?? []).reduce((m, l) => m + l.segments.length, 0);
  if (req.kind === "plate_cut") return req.cuts.reduce((n, c) => n + c.loop.segments.length + segs(c.islands), 0);
  return req.faces.reduce((n, f) => n + f.holes.length + segs(f.loops) + (f.texts ?? []).reduce((m, t) => m + t.loop.segments.length + segs(t.islands), 0), 0);
}

/* Helpers (implemented by the generator builder in lighten/build.ts; the server only calls these) ------------------
 *   lightenSourceFromReport(job: { id, name, material }, report: GeometryReport): LightenSource | { error: string }
 *       plain-words error for: not a plate, can't-machine / unreadable, polycarbonate
 *   plateBuildRequest(result: PlateLightenResult): BuildRequest            kind "plate_cut"
 *   tubeBuildRequest(spec: TubeSpec, result: TubeResult): BuildRequest     kind "tube"; outerRadius chosen here
 */

/**
 * Where a generated job came from (DB column cnc_jobs.origin, JSON). null for normal uploads.
 * Stored so the result page and spec sheet can say "lightened from <job>" / print the tube flip order, and so the
 * editor can be re-opened on the same spec.
 */
/**
 * Phase 7 jobs stored one of five vendor ids; phase 8 offers two. New input is strict (an unknown id is an error). On the STORED-job
 * read path only, the three retired ids are moved out of the spec into `legacyVendor`, so the stored job still loads and its spec
 * sheet still prints the UNVERIFIED lines (those layouts were never measured). Re-opening such a job starts with no vendor.
 */
export const LEGACY_VENDOR_LABELS = {
  swyft_grid: "SWYFT Grid (retired preset)",
  rev_maxtube: "REV MAXTube (retired preset)",
  andymark_predrilled: "AndyMark pre-drilled tube (retired preset)",
} as const;
export const legacyVendorSchema = z.enum(["swyft_grid", "rev_maxtube", "andymark_predrilled"]);
export type LegacyVendorId = z.infer<typeof legacyVendorSchema>;

function moveLegacyVendor(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null) return raw;
  const o = raw as { kind?: unknown; spec?: unknown };
  if (o.kind !== "tube" || typeof o.spec !== "object" || o.spec === null) return raw;
  const { vendorPreset, ...rest } = o.spec as { vendorPreset?: unknown };
  const legacy = legacyVendorSchema.safeParse(vendorPreset);
  return legacy.success ? { ...o, spec: rest, legacyVendor: legacy.data } : raw;
}

export const jobOriginSchema = z.preprocess(
  moveLegacyVendor,
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("lighten"), spec: plateLightenSpecSchema, stats: z.custom<LightenStats>() }),
    z.object({ kind: z.literal("tube"), spec: tubeSpecSchema, stats: z.custom<LightenStats>(), flipOrder: z.array(z.object({ face: tubeFaceNameSchema, instruction: z.string(), farEnd: z.boolean().optional(), minutes: z.number().nonnegative().optional() })), legacyVendor: legacyVendorSchema.optional() }),
  ]),
);
export type JobOrigin = z.infer<typeof jobOriginSchema>;

/* ------------------------------------------------------------------------------------------------------------------
 * Server API (tRPC, apps/server/src/cnc/router.ts) and web routes, for the server and web builders
 * ---------------------------------------------------------------------------------------------------------------- *
 *   cnc.lighten.source({ id })                 -> LightenSource      (finished plate job; 404 if gone; BAD_REQUEST
 *                                                                     with plain words for tubes / can't-machine /
 *                                                                     polycarbonate / unreadable)
 *   cnc.lighten.submit({ spec: PlateLightenSpec, name?: string }) -> { id }   new job; same per-visitor and site-wide
 *                                                                     limits and queue cap as uploads; the server
 *                                                                     re-runs buildPlatePockets(source, spec.params,
 *                                                                     spec.layout) and refuses if it has any "error"
 *                                                                     issue; material = the source job's material
 *   cnc.tube.submit({ spec: TubeSpec })        -> { id }              same limits; re-runs buildTube(spec); material
 *                                                                     al6061_tube
 *   cnc.job(...) gains: origin: JobOrigin | null, sourceJobId: string | null, urls.dxf: string | null
 *                       (urls.input is the generated STEP for generated jobs)
 * Web: /cnc/lighten/:jobId (editor, opened from a finished plate result: "Lighten this plate"), /cnc/tube (generator).
 * Both submit and then navigate to /cnc/job/:id, the normal result page (verdict, G-code, spec sheet, STEP/DXF).
 */
