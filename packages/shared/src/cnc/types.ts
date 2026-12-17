/**
 * TypeScript-only CNC types: materials, rule findings, CAM output. (The cross-language contract
 * with the Python geometry service is report.ts.)
 */
import { z } from "zod";
import type { GeometryReport, Point2 } from "./report";

export const materialIdSchema = z.enum([
  "al6061", // 6061 aluminum plate
  "polycarbonate",
  "hdpe", // HDPE / UHMW
  "plywood", // plywood / MDF
  "delrin", // acetal
  "al6061_tube", // 6061 box tube on the side-clamped tube jig
]);
export type MaterialId = z.infer<typeof materialIdSchema>;

export type Severity = "error" | "warning" | "info";

/** One rule result shown to the student. `error` means the part can't be machined as drawn. */
export interface Finding {
  /** stable machine-readable code, e.g. "inside_corner_too_sharp" */
  code: string;
  severity: Severity;
  /** what is wrong, plain words, with the measured number */
  message: string;
  /** what to do instead (always set for errors) */
  fix: string | null;
  /** the CAD standards rule it comes from, e.g. "CAD Standards §4 Pocketing" */
  rule: string | null;
  /** where on the part (plate frame / tube face frame), for the drawing */
  at: Point2 | null;
  featureId: string | null;
}

export type Verdict = "pass" | "warnings" | "cannot_machine";

export interface CheckResult {
  verdict: Verdict;
  findings: Finding[];
}

/** The stock to grab, already including the clamp band and margins. */
export interface StockSize {
  kind: "sheet" | "tube";
  /** sheet: X width, Y depth, Z thickness; tube: length, width, height */
  x: number;
  y: number;
  z: number;
  /** where the part sits inside the stock (offset of the part's (0,0) from stock front-left) */
  partOffset: Point2;
}

/** One program = one setup on the machine (a plate is one; a tube has one per face with features). */
export interface CamProgram {
  /** "plate" or the tube face name */
  setup: string;
  filename: string;
  gcode: string;
  /** step-by-step setup instructions printed on the spec sheet (flip the tube, set zero ...) */
  setupNotes: string[];
  stats: {
    /** estimated run time in minutes (moves + an acceleration allowance) */
    minutes: number;
    cutLengthIn: number;
    /** deepest Z the bit goes, negative inches (through cuts go below -thickness into the spoilboard) */
    minZ: number;
    maxFeedIpm: number;
    lines: number;
  };
}

/** Simple 2D drawing data for the toolpath preview (SVG) and the spec sheet. */
export interface ToolpathPreview {
  /** in the stock frame, inches */
  stock: { x: number; y: number };
  /** keep-out band for the edge clamps, inches from each sheet edge */
  clampBand: number;
  partOutline: Point2[][];
  cuts: { kind: "profile" | "hole" | "pocket" | "cutout" | "tab"; path: Point2[] }[];
  rapids: Point2[][];
}

export interface CamResult {
  ok: boolean;
  /** the CAM's own findings (e.g. uncut material left by the bit radius), merged with the rules' */
  findings: Finding[];
  stock: StockSize;
  programs: CamProgram[];
  preview: ToolpathPreview[];
}

/**
 * Router fit corrections from the day-1 test coupon, in inches ADDED to the drawn diameter / across
 * flats (positive = cut bigger). Edited in the /cnc settings after measuring the coupon.
 */
export interface FitOffsets {
  boltHole: number;
  bearingBore: number;
  hexBore: number;
  maxSpline: number;
}

export const DEFAULT_FIT_OFFSETS: FitOffsets = { boltHole: 0, bearingBore: 0, hexBore: 0, maxSpline: 0 };

export interface CamOptions {
  material: MaterialId;
  fits: FitOffsets;
  /** mark holes too small for the 1/8 bit with a shallow spot so they can be drilled by hand */
  spotSmallHoles: boolean;
  /** program name used in comments and filenames (already sanitised to [A-Za-z0-9_-]) */
  jobName: string;
  /**
   * Optional per-material speed overrides from the /cnc settings (default 1 / 1). feedScale scales the cutting and
   * ramp feeds, docScale the depth of cut. Clamped in materials.ts (feedScale 0.5-1.6, docScale 0.5-1.5) and never
   * above the research maxima (aluminum 40 ipm / 0.030 in DOC, plastics and wood 100 ipm).
   */
  speed?: Partial<Record<MaterialId, { feedScale: number; docScale: number }>>;
  /** Tube only: where the side clamps will be, inches from the stop face (a generated tube's spec). Default: MACHINE.tubeClampX. */
  clampX?: number[];
}

/**
 * The two entry points the server calls (implemented in rules.ts and cam/):
 *   checkPart(report, material): CheckResult
 *   generateCam(report, options): CamResult   // only called when the verdict isn't cannot_machine
 */
export type CheckPart = (report: GeometryReport, material: MaterialId) => CheckResult;
export type GenerateCam = (report: GeometryReport, options: CamOptions) => CamResult;
