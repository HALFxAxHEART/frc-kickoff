import { z } from "zod";
import {
  DEFAULT_FIT_OFFSETS,
  materialIdSchema,
  point2Schema,
  SPEED_SCALE_LIMITS,
  type FitOffsets,
} from "@frckickoff/shared";

/** The fit offsets must stay within ±0.02 in (a coupon correction, not a redesign). */
export const FIT_LIMIT = 0.02;
const fit = z.number().min(-FIT_LIMIT).max(FIT_LIMIT);
export const fitOffsetsSchema = z.object({ boltHole: fit, bearingBore: fit, hexBore: fit, maxSpline: fit });

const scale = (range: readonly [number, number]) => z.number().min(range[0]).max(range[1]);
/** Speed overrides per material, from the /cnc settings (after the scrap test). Missing material = 100 %. */
export const speedSchema = z.partialRecord(
  materialIdSchema,
  z.object({ feedScale: scale(SPEED_SCALE_LIMITS.feed), docScale: scale(SPEED_SCALE_LIMITS.doc) }),
);
export type SpeedSettings = z.infer<typeof speedSchema>;

export const findingSchema = z.object({
  code: z.string(),
  severity: z.enum(["error", "warning", "info"]),
  message: z.string(),
  fix: z.string().nullable(),
  rule: z.string().nullable(),
  at: point2Schema.nullable(),
  featureId: z.string().nullable(),
});

export const checkSchema = z.object({
  verdict: z.enum(["pass", "warnings", "cannot_machine"]),
  findings: z.array(findingSchema),
});
export type StoredCheck = z.infer<typeof checkSchema>;

const stockSchema = z.object({
  kind: z.enum(["sheet", "tube"]),
  x: z.number(),
  y: z.number(),
  z: z.number(),
  partOffset: point2Schema,
});

const previewSchema = z.object({
  stock: z.object({ x: z.number(), y: z.number() }),
  clampBand: z.number(),
  partOutline: z.array(z.array(point2Schema)),
  cuts: z.array(z.object({ kind: z.enum(["profile", "hole", "pocket", "cutout", "tab"]), path: z.array(point2Schema) })),
  rapids: z.array(z.array(point2Schema)),
});

export const programSummarySchema = z.object({
  setup: z.string(),
  filename: z.string(),
  setupNotes: z.array(z.string()),
  stats: z.object({
    minutes: z.number(),
    cutLengthIn: z.number(),
    minZ: z.number(),
    maxFeedIpm: z.number(),
    lines: z.number(),
  }),
});

/** What is stored in cnc_jobs.cam_summary: everything but the G-code text (that lives in the .ngc files). */
export const camSummarySchema = z.object({
  stock: stockSchema,
  programs: z.array(programSummarySchema),
  preview: z.array(previewSchema),
  fits: fitOffsetsSchema,
  /** the speed scales the job was cut with (older jobs have none) */
  speed: speedSchema.default({}),
  /** when and by whom the speed scales were set (printed on the spec sheet; older jobs have none) */
  speedSetAt: z.string().nullable().default(null),
  speedSetBy: z.string().default(""),
});
export type CamSummary = z.infer<typeof camSummarySchema>;

export const jobStatusSchema = z.enum(["queued", "analyzing", "done", "failed"]);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export { materialIdSchema, DEFAULT_FIT_OFFSETS };
export type { FitOffsets };

/** Same fit offsets + speed scales = same key. Jobs are reused only when it matches, so a settings change never serves an old G-code. */
export function settingsKey(fit: FitOffsets, speed: SpeedSettings): string {
  const speedSorted = Object.fromEntries(Object.entries(speed).sort(([a], [b]) => a.localeCompare(b)));
  const fitSorted = { boltHole: fit.boltHole, bearingBore: fit.bearingBore, hexBore: fit.hexBore, maxSpline: fit.maxSpline };
  return new Bun.CryptoHasher("sha256").update(JSON.stringify({ fit: fitSorted, speed: speedSorted })).digest("hex").slice(0, 32);
}

export function materialLabel(id: string): string {
  return id in MATERIAL_LABELS ? MATERIAL_LABELS[id as keyof typeof MATERIAL_LABELS] : "Material not recognised";
}

export const MATERIAL_LABELS: Record<z.infer<typeof materialIdSchema>, string> = {
  al6061: "6061 aluminum plate",
  polycarbonate: "Polycarbonate",
  hdpe: "HDPE / UHMW",
  plywood: "Plywood / MDF",
  delrin: "Delrin (acetal)",
  al6061_tube: "6061 box tube (tube jig)",
};
