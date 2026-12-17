import { effectiveMaterial, type MaterialId } from "@frckickoff/shared";
import type { SpeedSettings } from "./model";

/**
 * Feeds printed on the spec sheet. The numbers come from the CAM's own material table (effectiveMaterial in
 * packages/shared/src/cnc/materials.ts) with the job's speed scales applied, so the sheet prints what the G-code uses.
 * Every row is a STARTING value to verify on scrap, not a tested recipe. Source strings are the summary of the
 * source comments in materials.ts.
 */
export interface FeedRow {
  rpm: number;
  feedIpm: number;
  rampIpm: number;
  docIn: number;
  feedScale: number;
  docScale: number;
  source: string;
  note: string | null;
}

const AL_SOURCE =
  "SpeTool Q&A (1/8 in bit: 20-30 ipm, ~0.010 in/pass), Amana O-flute chart (35-70 ipm, 18000 rpm), Onefinity forum 6061 reports (20 ipm, 0.020 in)";
const PLASTIC_SOURCE = "Amana plastic O-flute chart (70-110 ipm, 18000 rpm) with a safety factor; per-material value is our own judgement";


const NOTES: Record<MaterialId, string | null> = {
  al6061: "Keep the air blast on the bit; stop and clear chips if the sound changes.",
  al6061_tube: "The tube must be fully supported on the jig.",
  polycarbonate: "No alcohol or solvent on polycarbonate. Too slow a feed melts it.",
  hdpe: "Chips can weld back together if the feed is too slow.",
  delrin: null,
  plywood: "The top face may fuzz (upcut bit). Vacuum on.",
};
const SOURCES: Record<MaterialId, string> = {
  al6061: AL_SOURCE,
  al6061_tube: `${AL_SOURCE}. Tube wall value is our own judgement.`,
  polycarbonate: PLASTIC_SOURCE,
  hdpe: PLASTIC_SOURCE,
  delrin: PLASTIC_SOURCE,
  plywood: "Amana plastic O-flute chart used as a stand-in; no 1/8 in wood chart found",
};

/** The effective feed numbers for a material and the job's speed scales. */
export function feedRow(material: MaterialId, speed: SpeedSettings = {}): FeedRow {
  const m = effectiveMaterial(material, speed);
  return { rpm: m.rpm, feedIpm: m.feed, rampIpm: m.rampFeed, docIn: m.doc, feedScale: m.feedScale, docScale: m.docScale, source: SOURCES[material], note: NOTES[material] };
}
