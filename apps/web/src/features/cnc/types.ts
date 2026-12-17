import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@frckickoff/server";

export type RouterOutputs = inferRouterOutputs<AppRouter>;
export type CncJob = RouterOutputs["cnc"]["job"];
export type CncFinding = CncJob["findings"][number];
export type CncRecent = RouterOutputs["cnc"]["mine"][number];
export type CncPreview = CncJob["preview"][number];
export type CncCoupon = RouterOutputs["cnc"]["testCoupon"][number];

export const MATERIALS = [
  { id: "al6061", label: "6061 aluminum plate" },
  { id: "polycarbonate", label: "Polycarbonate" },
  { id: "hdpe", label: "HDPE / UHMW" },
  { id: "plywood", label: "Plywood / MDF" },
  { id: "delrin", label: "Delrin (acetal)" },
  { id: "al6061_tube", label: "6061 box tube (tube jig)" },
] as const;
export type MaterialChoice = (typeof MATERIALS)[number]["id"];

export const VERDICT_COPY = {
  pass: { word: "PASS", icon: "✓", line: "This part can be cut as drawn." },
  warnings: { word: "WARNINGS", icon: "!", line: "This part can be cut, but read the notes first." },
  cannot_machine: { word: "CAN'T MACHINE", icon: "✕", line: "This part can't be cut as drawn. Fix the errors and upload it again." },
} as const;

export function fmtIn(v: number, digits = 3): string {
  return String(Math.round(v * 10 ** digits) / 10 ** digits);
}

export function fmtMinutes(min: number): string {
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** "under 1 min" or "about 12 min" (never "about under 1 min") */
export function runTimeText(min: number): string {
  return min < 1 ? "under 1 min" : `about ${fmtMinutes(min)}`;
}
