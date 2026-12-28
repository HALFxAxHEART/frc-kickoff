import { z } from "zod";

export const MIN_PREVIEW_CODE_LENGTH = 6;

/** A missing or too-short code means "closed", never a failed start. */
export function previewCodeFromEnv(value: unknown): string | undefined {
  const code = typeof value === "string" ? value.trim() : "";
  if (code.length >= MIN_PREVIEW_CODE_LENGTH) return code;
  if (code) console.warn(`PREVIEW_CODE is shorter than ${MIN_PREVIEW_CODE_LENGTH} characters, so the mentor preview stays closed.`);
  return undefined;
}

export const previewPieceSchema = z.object({
  name: z.string().min(1).max(60),
  halfLengthIn: z.number().positive().max(30),
  halfWidthIn: z.number().positive().max(30),
  weightLb: z.number().positive().max(50),
  stiffnessNPerM: z.number().positive(),
  gripMu: z.number().positive().max(5),
  carpetMu: z.number().positive().max(5),
});
export type PreviewPiece = z.infer<typeof previewPieceSchema>;

/** Broken JSON or a bad value means "closed", never a failed start. */
export function previewPieceFromEnv(value: unknown): PreviewPiece | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  let json: unknown;
  try {
    json = JSON.parse(value);
  } catch {
    console.warn("PREVIEW_PIECE is not valid JSON, so the mentor preview stays closed.");
    return undefined;
  }
  const parsed = previewPieceSchema.safeParse(json);
  if (!parsed.success) console.warn("PREVIEW_PIECE has a missing or bad value, so the mentor preview stays closed.");
  return parsed.data;
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  // CNC part checker (/cnc). All optional, safe defaults.
  /** shared folder where the network-less geometry worker picks up STEP files (see docs/cnc-ops.md) */
  GEOMETRY_QUEUE_DIR: z.string().min(1).default("/data/cnc/queue"),
  CNC_DATA_DIR: z.string().min(1).default("/data/cnc"),
  CNC_MAX_UPLOAD_MB: z.coerce.number().positive().default(25),
  CNC_DISK_MAX_PCT: z.coerce.number().min(1).max(100).default(85),
  /** how many proxies sit in front (Traefik = 1): the client IP is that many hops from the right of X-Forwarded-For */
  CNC_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
  /** folder with selftest-plate.step + selftest-plate.expected.json (committed by the geometry service) */
  CNC_SELFTEST_DIR: z.string().optional(),
  /** total size of everything stored under CNC_DATA_DIR/jobs; retention deletes the oldest non-kept jobs to stay under it */
  CNC_MAX_TOTAL_GB: z.coerce.number().positive().default(5),
  /** argon2id hash (made with apps/server/src/cnc/hash-pin.ts) of the PIN that guards settings and keep-forever; unset = read-only */
  CNC_SETTINGS_PIN_HASH: z.string().min(1).optional(),
  /** the monitor sends this in the x-cnc-selftest-token header; unset = the self-test endpoint is off (404) */
  CNC_SELFTEST_TOKEN: z.string().min(16).optional(),
  /** season-strategy pages: prototype photos are stored under here, on the data volume */
  STRATEGY_DATA_DIR: z.string().min(1).default("/data/strategy"),
  /** season-strategy: when set, uploading and deleting prototype photos needs this code (header x-team-code). Unset = open, as before. */
  TEAM_EDIT_CODE: z.string().min(4).optional(),
  /**
   * Mentor preview pages: the code a visitor must send (header x-preview-code). Separate from TEAM_EDIT_CODE.
   * Unset, empty or shorter than 6 characters = the preview is CLOSED to everyone (the site still starts).
   */
  PREVIEW_CODE: z.preprocess((v) => previewCodeFromEnv(v), z.string().optional()),
  /** The piece the preview pages use, as JSON (see previewPieceSchema). Kept out of the code on purpose. Unset or broken = the preview is CLOSED. */
  PREVIEW_PIECE: z.preprocess((v) => previewPieceFromEnv(v), previewPieceSchema.optional()),
  GLITCHTIP_DSN: z.string().optional(),
});

/** Fails fast at boot rather than misbehaving later on missing/malformed config. */
export const env = envSchema.parse(process.env);
export type Env = typeof env;
