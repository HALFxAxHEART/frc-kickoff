import type { MaterialId } from "@frckickoff/shared";

/**
 * Feeds printed on the spec sheet. These mirror the CAM's feed table (brief-cam.md, from
 * .cnc-build/research.md section C); when the real materials.ts lands in @frckickoff/shared, read from it instead.
 * Every row is a STARTING value to verify on scrap, not a tested recipe.
 */
export interface FeedRow {
  rpm: number;
  feedIpm: number;
  rampIpm: number;
  docIn: number;
  source: string;
  note: string | null;
}

const AL_SOURCE =
  "SpeTool Q&A (1/8 in bit: 20-30 ipm, ~0.010 in/pass), Amana O-flute chart (35-70 ipm, 18000 rpm), Onefinity forum 6061 reports (20 ipm, 0.020 in)";
const PLASTIC_SOURCE = "Amana plastic O-flute chart (70-110 ipm, 18000 rpm) with a safety factor; per-material value is our own judgement";

export const FEEDS: Record<MaterialId, FeedRow> = {
  al6061: { rpm: 18000, feedIpm: 24, rampIpm: 12, docIn: 0.02, source: AL_SOURCE, note: "Keep the air blast on the bit; stop and clear chips if the sound changes." },
  al6061_tube: { rpm: 18000, feedIpm: 20, rampIpm: 10, docIn: 0.0125, source: `${AL_SOURCE}. Tube wall value is our own judgement.`, note: "The tube must be fully supported on the jig." },
  polycarbonate: { rpm: 18000, feedIpm: 55, rampIpm: 20, docIn: 0.0625, source: PLASTIC_SOURCE, note: "No alcohol or solvent on polycarbonate. Too slow a feed melts it." },
  hdpe: { rpm: 18000, feedIpm: 60, rampIpm: 20, docIn: 0.0625, source: PLASTIC_SOURCE, note: "Chips can weld back together if the feed is too slow." },
  delrin: { rpm: 18000, feedIpm: 60, rampIpm: 20, docIn: 0.0625, source: PLASTIC_SOURCE, note: null },
  plywood: { rpm: 18000, feedIpm: 60, rampIpm: 20, docIn: 0.0625, source: "Amana plastic O-flute chart used as a stand-in; no 1/8 in wood chart found", note: "The top face may fuzz (upcut bit). Vacuum on." },
};
