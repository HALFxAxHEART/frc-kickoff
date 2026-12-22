import type { ShotLog } from "@frckickoff/shared";

export const MAX_SHOTS = 150;
export const MAX_NOTE = 120;

/** A saved setup can hold anything: keep only the parts of each row that look right. */
export function toShots(value: unknown): ShotLog[] {
  if (!Array.isArray(value)) return [];
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  return value.slice(0, MAX_SHOTS).map((row: unknown) => {
    const r = typeof row === "object" && row !== null ? (row as Record<string, unknown>) : {};
    return {
      gapIn: num(r["gapIn"]),
      rpm: num(r["rpm"]),
      distFt: num(r["distFt"]),
      angleDeg: num(r["angleDeg"]),
      scored: r["scored"] === true,
      measuredFps: num(r["measuredFps"]),
      notes: typeof r["notes"] === "string" ? r["notes"].slice(0, MAX_NOTE) : "",
    };
  });
}

/** CSV for a spreadsheet. Notes that start like a formula are prefixed so a spreadsheet shows them as text. */
export function shotsCsv(shots: ShotLog[], pieceSizeIn: number): string {
  const text = (s: string) => `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  const head = "shot,gap_in,compression_pct,wheel_rpm,distance_ft,angle_deg,scored,measured_speed_ftps,notes";
  const rows = shots.map((s, i) =>
    [i + 1, s.gapIn, (((pieceSizeIn - s.gapIn) / pieceSizeIn) * 100).toFixed(1), s.rpm, s.distFt, s.angleDeg, s.scored ? "yes" : "no", s.measuredFps || "", text(s.notes)].join(","),
  );
  return [head, ...rows].join("\n");
}
