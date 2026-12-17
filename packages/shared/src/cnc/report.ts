/**
 * Geometry report — THE contract between the Python geometry service (apps/geometry, CadQuery/OCP)
 * and everything in TypeScript (rules, CAM, server, web).
 *
 * The matching Pydantic model is apps/geometry/cnc_geometry/report.py. Change both together and
 * bump REPORT_SCHEMA_VERSION; the fixture JSONs in ./fixtures are validated by both sides
 * (bun test in packages/shared, pytest in apps/geometry).
 *
 * The report holds FACTS about the part (shape, features, measurements). It holds no verdicts:
 * the 5090 rules (rules.ts) turn facts into pass / warning / can't-machine findings, so every
 * threshold lives in one place.
 *
 * Units and frames (all lengths in INCHES, angles in degrees):
 * - Plate frame: X/Y in the plane of the top face, the part's 2D bounding box min at (0, 0).
 *   The top face (the face the bit enters from) is z = 0; the bottom is z = -thickness.
 *   Depths are positive numbers measured down from the top face.
 *   This matches the machine zero: front-left corner, top of stock (Onefinity touch probe).
 * - Tube frame: X along the tube from the "start" end (0..length). Each face has its own 2D frame:
 *   x along the tube, y across the face from the face's front edge (0..faceWidth), looking at the
 *   face from outside the tube, so the CAM can treat a face like a thin plate.
 * - Loops: closed chains of line/arc segments; each segment's `b` equals the next one's `a`.
 *   Outer boundaries run counter-clockwise (CCW), inner boundaries clockwise (CW), seen from +Z.
 * - Arcs: from `a` to `b` around `center`, `ccw` = direction of travel seen from +Z. A full circle
 *   is never a single arc segment; full circles are reported as holes (center + diameter), or as
 *   two half arcs inside a loop.
 */
import { z } from "zod";

export const REPORT_SCHEMA_VERSION = 1 as const;

export const point2Schema = z.tuple([z.number(), z.number()]);
export type Point2 = z.infer<typeof point2Schema>;

export const lineSegmentSchema = z.object({
  kind: z.literal("line"),
  a: point2Schema,
  b: point2Schema,
});

export const arcSegmentSchema = z.object({
  kind: z.literal("arc"),
  a: point2Schema,
  b: point2Schema,
  center: point2Schema,
  /** direction of travel from a to b, seen from +Z (looking down at the top face) */
  ccw: z.boolean(),
});

export const segmentSchema = z.discriminatedUnion("kind", [lineSegmentSchema, arcSegmentSchema]);
export type Segment = z.infer<typeof segmentSchema>;

export const loopSchema = z.object({
  segments: z.array(segmentSchema).min(1),
  /** enclosed area, always positive, square inches */
  area: z.number().nonnegative(),
  /** [minX, minY, maxX, maxY] */
  bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
});
export type Loop = z.infer<typeof loopSchema>;

/** A round hole (full-circle wall). Through holes have through = true and bottomDepth = thickness. */
export const holeSchema = z.object({
  id: z.string().min(1),
  center: point2Schema,
  diameter: z.number().positive(),
  /** depth where the hole starts: 0 from the top face, or the floor depth of the pocket it sits in */
  topDepth: z.number().nonnegative(),
  /** depth of the hole's bottom; equals the thickness (plate) or wall (tube face) when through */
  bottomDepth: z.number().positive(),
  through: z.boolean(),
});
export type Hole = z.infer<typeof holeSchema>;

/** What a non-round through cutout looks like, so the rules can recognise known fits. */
export const cutoutHintSchema = z.enum(["hex", "rounded_hex", "slot", "rect", "spline", "other"]);
export type CutoutHint = z.infer<typeof cutoutHintSchema>;

/** A non-round opening that goes all the way through (lightening cutout, hex bore, slot ...). */
export const cutoutSchema = z.object({
  id: z.string().min(1),
  loop: loopSchema,
  topDepth: z.number().nonnegative(),
  hint: cutoutHintSchema,
  /** hex / rounded_hex: across flats; slot: width; otherwise null */
  size: z.number().positive().nullable(),
});
export type Cutout = z.infer<typeof cutoutSchema>;

/**
 * A blind region open to the top: a flat floor at `depth`, walls straight down from the top.
 * Steps/rabbets on the outside edge are pockets too (their boundary may touch the outline).
 * `islands` are raised material inside the boundary (taller than the floor) the bit must avoid.
 * Through holes/cutouts in the pocket floor are listed as holes/cutouts with topDepth = depth.
 */
export const pocketSchema = z.object({
  id: z.string().min(1),
  boundary: loopSchema,
  islands: z.array(loopSchema),
  /** floor depth below the top face (positive) */
  depth: z.number().positive(),
  /** depth of the face the pocket opens from (0 = top face; >0 = a pocket inside a pocket) */
  topDepth: z.number().nonnegative(),
});
export type Pocket = z.infer<typeof pocketSchema>;

/** Concave (inside) corner seen by the bit. radius 0 = sharp. Only corners with radius < 0.5 are listed. */
export const insideCornerSchema = z.object({
  /** id of the loop owner: "outline", a hole/cutout/pocket id, or "<pocketId>/island<n>" */
  featureId: z.string().min(1),
  at: point2Schema,
  radius: z.number().nonnegative(),
  /** the angle of the void at the corner, degrees (90 = square corner) */
  angleDeg: z.number().positive(),
});
export type InsideCorner = z.infer<typeof insideCornerSchema>;

/**
 * Thinnest solid material between two boundaries ("web"): rib between two cutouts, border between
 * a cutout and the outline, ring around a bearing bore, boss around a bolt hole. Only webs thinner
 * than 0.5 in are listed, one entry per pair of features (the minimum).
 */
export const webSchema = z.object({
  between: z.tuple([z.string().min(1), z.string().min(1)]),
  width: z.number().nonnegative(),
  /** closest points on the two boundaries */
  a: point2Schema,
  b: point2Schema,
});
export type Web = z.infer<typeof webSchema>;

export const featuresSchema = z.object({
  holes: z.array(holeSchema),
  cutouts: z.array(cutoutSchema),
  pockets: z.array(pocketSchema),
  insideCorners: z.array(insideCornerSchema),
  webs: z.array(webSchema),
});
export type Features = z.infer<typeof featuresSchema>;

export const plateSchema = z.object({
  thickness: z.number().positive(),
  /** unit normal of the chosen top face in the STEP's own coordinates, for the 3D render */
  topNormal: z.tuple([z.number(), z.number(), z.number()]),
  outline: loopSchema,
  features: featuresSchema,
});
export type Plate = z.infer<typeof plateSchema>;

export const tubeFaceNameSchema = z.enum(["top", "bottom", "front", "back"]);
export type TubeFaceName = z.infer<typeof tubeFaceNameSchema>;

export const tubeFaceSchema = z.object({
  face: tubeFaceNameSchema,
  /** outer width of this face (2 or 1 for a 2x1) */
  faceWidth: z.number().positive(),
  features: featuresSchema,
});
export type TubeFace = z.infer<typeof tubeFaceSchema>;

export const tubeSchema = z.object({
  /** outer size: `width` is the top/bottom faces, `height` the front/back faces (2 x 1 => 2, 1) */
  width: z.number().positive(),
  height: z.number().positive(),
  wall: z.number().positive(),
  length: z.number().positive(),
  /** only faces with at least one feature are listed */
  faces: z.array(tubeFaceSchema),
  /** "square" = both ends cut square; anything else needs the saw / a jig, not the router */
  ends: z.enum(["square", "angled", "other"]),
  /** features on the end faces (e.g. tapped end holes): can't be cut on the jig */
  endFeatures: z.number().int().nonnegative(),
});
export type Tube = z.infer<typeof tubeSchema>;

/** Why a part can't be cut as one 2.5D job. Facts only; rules.ts writes the student-facing text. */
export const blockerCodeSchema = z.enum([
  "multiple_bodies", // the STEP has more than one solid
  "no_solid", // only surfaces / wires, nothing to cut
  "non_planar_face", // a curved 3D surface that isn't a vertical wall (3D fillet, chamfer on a curve, dome)
  "angled_face", // a flat face that is neither horizontal nor vertical (chamfer, draft)
  "side_feature", // a hole or cut that goes in from the side
  "undercut", // a floor/ceiling that faces down, or material overhanging a cut
  "two_sided", // features open to the top AND the bottom (needs a flip, not supported for plates)
  "not_plate_or_tube", // a solid that is neither a flat plate nor a supported box tube
]);
export type BlockerCode = z.infer<typeof blockerCodeSchema>;

export const blockerSchema = z.object({
  code: blockerCodeSchema,
  /** plain description of what was found, e.g. "hole Ø0.201 in the 0.25 in side face" */
  detail: z.string(),
  /** where, in the STEP's own coordinates (inches), when it makes sense */
  at: z.tuple([z.number(), z.number(), z.number()]).nullable(),
});
export type Blocker = z.infer<typeof blockerSchema>;

export const reportSchema = z
  .object({
  schemaVersion: z.literal(REPORT_SCHEMA_VERSION),
  /** "ok" = analysed (any kind); "unreadable" = the file couldn't be read as a STEP solid */
  status: z.enum(["ok", "unreadable"]),
  /** set when status is "unreadable": what went wrong, in plain words */
  error: z.string().nullable(),
  source: z.object({
    filename: z.string(),
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    bytes: z.number().int().nonnegative(),
    solids: z.number().int().nonnegative(),
  }),
  kind: z.enum(["plate", "tube", "not_machinable", "unknown"]),
  /** overall 3D bounding box of the part, inches, in the plate/tube frame when kind is plate/tube */
  size: z.tuple([z.number(), z.number(), z.number()]),
  /** volume in cubic inches (for a weight estimate) */
  volume: z.number().nonnegative(),
  blockers: z.array(blockerSchema),
  plate: plateSchema.nullable(),
  tube: tubeSchema.nullable(),
  /** seconds the analysis took */
  elapsed: z.number().nonnegative(),
  analyzerVersion: z.string(),
  })
  .superRefine((r, ctx) => {
    // kind and payload must agree, so consumers can switch on `kind` alone.
    const want = {
      plate: r.kind === "plate",
      tube: r.kind === "tube",
      unreadable: r.status === "unreadable",
    };
    if (want.plate !== (r.plate !== null)) ctx.addIssue({ code: "custom", message: "plate must be set iff kind is plate" });
    if (want.tube !== (r.tube !== null)) ctx.addIssue({ code: "custom", message: "tube must be set iff kind is tube" });
    if (want.unreadable !== (r.kind === "unknown")) ctx.addIssue({ code: "custom", message: "kind is unknown iff status is unreadable" });
    if (want.unreadable !== (r.error !== null)) ctx.addIssue({ code: "custom", message: "error is set iff status is unreadable" });
    if ((r.kind === "not_machinable") !== (r.blockers.length > 0)) ctx.addIssue({ code: "custom", message: "blockers are listed iff kind is not_machinable" });
  });
export type GeometryReport = z.infer<typeof reportSchema>;

/** What the geometry service's POST /analyze returns. */
export const analyzeResponseSchema = z.object({
  report: reportSchema,
  /** PNG images, base64 (no data: prefix). null when rendering failed or the file was unreadable. */
  renders: z.object({
    iso: z.string().nullable(),
    top: z.string().nullable(),
  }),
});
export type AnalyzeResponse = z.infer<typeof analyzeResponseSchema>;
