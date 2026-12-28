import { z } from "zod";

/**
 * Saved simulator setups. One generic table holds all of them: `tool` says which Simulate tab or calculator page the setup
 * belongs to, `params` holds that tab's inputs by field name. Only fields the user changed are stored,
 * so a setup keeps working when a tab later gets new inputs (missing ones fall back to the tab default).
 */
export const SETUP_TOOLS = [
  "arm",
  "slapdown",
  "linear",
  "pinkarm",
  "shooter",
  "climber",
  "parts",
  "drivetrain",
  "trajectory",
  "pneumatics",
  "belts",
  "power",
  "weight",
  // Their own pages (not Simulate tabs):
  "elevator",
  "armcalc",
  "intakecalc",
  "shooterlab",
  "sketch",
  // Mentor preview pages: the server only shows these to a caller with the preview code (PRIVATE_SETUP_TOOLS).
  "previewintake",
  "previewstraight",
] as const;
export type SetupTool = (typeof SETUP_TOOLS)[number];

/** Setups of these tools are never listed, read or changed without the mentor preview code. */
export const PRIVATE_SETUP_TOOLS: readonly SetupTool[] = ["previewintake", "previewstraight"];
export const isPrivateSetupTool = (tool: string): boolean => (PRIVATE_SETUP_TOOLS as readonly string[]).includes(tool);

export type SetupValue = string | number | boolean | null | SetupValue[] | { [key: string]: SetupValue };
export type SetupParams = Record<string, SetupValue>;

export interface SetupData {
  tool: SetupTool;
  params: SetupParams;
}

const MAX_PARAMS_JSON_CHARS = 60_000;

const setupValue: z.ZodType<SetupValue> = z.lazy(() =>
  z.union([
    z.string().max(500),
    z.number().refine((n) => Number.isFinite(n), "Numbers must be finite"),
    z.boolean(),
    z.null(),
    z.array(setupValue).max(200),
    z.record(z.string().max(60), setupValue),
  ]),
);

export const setupParamsSchema = z
  .record(z.string().min(1).max(60), setupValue)
  .refine((p) => Object.keys(p).length <= 120, "Too many fields")
  .refine((p) => JSON.stringify(p).length <= MAX_PARAMS_JSON_CHARS, "Setup is too large");

function toolSchema<T extends SetupTool>(tool: T) {
  return z.object({ tool: z.literal(tool), params: setupParamsSchema });
}

export const setupDataSchema = z.discriminatedUnion("tool", [
  toolSchema("arm"),
  toolSchema("slapdown"),
  toolSchema("linear"),
  toolSchema("pinkarm"),
  toolSchema("shooter"),
  toolSchema("climber"),
  toolSchema("parts"),
  toolSchema("drivetrain"),
  toolSchema("trajectory"),
  toolSchema("pneumatics"),
  toolSchema("belts"),
  toolSchema("power"),
  toolSchema("weight"),
  toolSchema("elevator"),
  toolSchema("armcalc"),
  toolSchema("intakecalc"),
  toolSchema("shooterlab"),
  toolSchema("sketch"),
  toolSchema("previewintake"),
  toolSchema("previewstraight"),
]) satisfies z.ZodType<SetupData>;

export const setupNameSchema = z.string().trim().min(1).max(80);

export function isSetupTool(value: string | null | undefined): value is SetupTool {
  return value !== null && value !== undefined && (SETUP_TOOLS as readonly string[]).includes(value);
}

/** URL-safe base64 of the changed fields, for the `s` query parameter ("copy link"). */
export function encodeSetupParams(params: SetupParams): string {
  const json = JSON.stringify(params);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Returns null (never throws) when the text is not a valid setup, so a bad link just opens the defaults. */
export function decodeSetupParams(text: string): SetupParams | null {
  try {
    const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const parsed = setupParamsSchema.safeParse(JSON.parse(new TextDecoder().decode(bytes)));
    return parsed.success ? parsed.data : null;
  } catch (error) {
    // Bad base64 or bad JSON in a pasted link: treat it as "no setup in the link", not as a crash.
    console.warn("Ignoring unreadable setup link:", error);
    return null;
  }
}

/** Public site, no login: each tool keeps at most this many saved setups. */
export const SETUP_MAX_PER_TOOL = 300;

/** Plain-language refusal when a tool already has the maximum, or null when there is room. */
export function setupCapMessage(currentCount: number): string | null {
  return currentCount >= SETUP_MAX_PER_TOOL
    ? `This tool already has ${SETUP_MAX_PER_TOOL} saved setups, which is the most we keep. Delete some you no longer need, then save again.`
    : null;
}
