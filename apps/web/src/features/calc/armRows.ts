import type { ArmMass } from "@frckickoff/shared";

/** A saved link or setup can hold anything: keep only rows that look right. */
export function toArmMasses(value: unknown): ArmMass[] {
  if (!Array.isArray(value)) return [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return value.slice(0, 12).map((row: unknown) => {
    const r = typeof row === "object" && row !== null ? (row as Record<string, unknown>) : {};
    return { name: typeof r["name"] === "string" ? r["name"] : "Part", weightLb: num(r["weightLb"]), distIn: num(r["distIn"]), lengthIn: num(r["lengthIn"]) };
  });
}
