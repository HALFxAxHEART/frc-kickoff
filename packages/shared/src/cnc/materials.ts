/**
 * Material table: feeds/speeds, tabs, stock sizes. One tool, one speed. All feed numbers are
 * conservative first-cut values: "verify on scrap".
 *
 * Sources (research.md in .cnc-build, tagged there as VERIFIED / WEAK / DERIVED):
 *  - Amana O-flute charts (aluminum 35-70 ipm at 18000, plastic 70-110 ipm at 18000, 1/8 bit):
 *    https://cdn.shopify.com/s/files/1/1558/5651/files/Aluminum-O-Flute-Speed-Chart-v9.pdf
 *    https://cdn.shopify.com/s/files/1/1558/5651/files/Plastic-O-Flute-Speed-Chart-v9.pdf
 *  - SpeTool Q&A (1/8 bit in 6061: 20-30 ipm, ~0.010 in/pass):
 *    https://spetools.com/qa/any-tips-for-feeds-and-speeds-when-using-spetool-bits-on-aluminum
 *  - Onefinity forum, 1/8 single flute in 6061 on a LESS rigid Woodworker: 20 ipm, 10 ipm plunge, 0.020 DOC:
 *    https://forum.onefinitycnc.com/t/machining-aluminum/9478
 *  - Four 1/8 bits snapped starting at 100 ipm in aluminum: https://forum.onefinitycnc.com/t/carving-aluminum/15882
 */
import type { MaterialId } from "./types";

export interface MaterialSpec {
  id: MaterialId;
  label: string;
  /** "plate" materials come as a sheet; "tube" is box tube on the jig */
  form: "plate" | "tube";
  rpm: number;
  /** cutting feed, inches per minute */
  feed: number;
  /** feed while ramping / helixing down, ipm */
  rampFeed: number;
  /** depth of cut per level, inches */
  doc: number;
  /** radial stepover for clearing (pockets, cleared holes), inches */
  stepover: number;
  /** maximum ramp angle, degrees */
  rampAngleDeg: number;
  /** DERIVED (research C1 found no source): climb milling for profiles. false = conventional. */
  climb: boolean;
  /** thickness of the tab left under a through profile, as a function of the plate thickness. null = no tabs (tube). */
  tabThickness: ((plateThickness: number) => number) | null;
  /** stock thicknesses sold in this material (inches) */
  stockThicknesses: number[];
  /** how far from a stock thickness still counts as that stock */
  thicknessTolerance: number;
  /** printed on the spec sheet */
  notes: string[];
}

const ALUMINUM_NOTE = "ALUMINUM: AIR BLAST MUST BE ON (FAST FEEDS), CLEAR CHIPS, STOP IF THE SOUND CHANGES";

export const MATERIALS: Record<MaterialId, MaterialSpec> = {
  al6061: {
    id: "al6061",
    label: "6061 aluminum plate",
    form: "plate",
    rpm: 18000,
    // Michel 2026-12-21: just under the "aggressive" tier of .cnc-build/speed-research.md. 45 ipm = 0.0025 in/tooth at
    // 18000 RPM (Amana 1/8 single flute 0.002-0.004); CD reports 45 ipm with air (1678), 60 ipm / 0.060 DOC (Patrick3357).
    // NEEDS THE AIR BLAST (M8) RUNNING. Was 24 ipm / 0.020 DOC.
    feed: 45,
    rampFeed: 22, // half the cut feed (common rule, speed-research.md)
    doc: 0.04, // aggressive tier 0.045-0.060; kept just under (0.32 x D) for the Foreman's Z rigidity
    stepover: 0.045, // speed-research.md proven tier
    rampAngleDeg: 3, // speed-research.md (UNCONFIRMED, faster than the old 2 deg)
    climb: true, // DERIVED (research C1: no source)
    tabThickness: (t) => (t <= 0.07 ? 0.02 : 0.03), // lead's decision: 6061 0.030, 1/16 plate 0.020
    stockThicknesses: [0.0625, 0.125, 0.25],
    thicknessTolerance: 0.005,
    notes: [ALUMINUM_NOTE],
  },
  al6061_tube: {
    id: "al6061_tube",
    label: "6061 box tube",
    form: "tube",
    rpm: 18000,
    // Michel 2026-12-21: just under the aggressive tier (40 ipm / 0.035, UNCONFIRMED: no tube-specific source). Was 20 / 0.0125.
    feed: 36,
    rampFeed: 18,
    doc: 0.03,
    stepover: 0.045,
    rampAngleDeg: 3,
    climb: true,
    tabThickness: null,
    stockThicknesses: [0.0625, 0.125],
    thicknessTolerance: 0.005,
    notes: [ALUMINUM_NOTE, "TUBE MUST BE SIDE CLAMPED AND SUPPORTED ON THE JIG BOARD"],
  },
  polycarbonate: {
    id: "polycarbonate",
    label: "Polycarbonate",
    form: "plate",
    rpm: 18000,
    // Michel 2026-12-21: just under the aggressive tier (120-140 ipm; CD: 168 ipm with the aluminum bit). Was 55.
    feed: 115,
    rampFeed: 55,
    doc: 0.0625, // DERIVED: half of the 1 x D the Amana plastic chart allows
    stepover: 0.05,
    rampAngleDeg: 3,
    climb: true,
    tabThickness: () => 0.04,
    stockThicknesses: [0.125, 0.25, 0.375, 0.5],
    thicknessTolerance: 0.01,
    notes: ["POLYCARBONATE: NO ALCOHOL (IT CRACKS THE PLASTIC), AIR ONLY", "DO NOT SLOW THE FEED: PLASTIC MELTS AND RE-WELDS"],
  },
  hdpe: {
    id: "hdpe",
    label: "HDPE / UHMW",
    form: "plate",
    rpm: 18000,
    feed: 105, // Michel 2026-12-21: just under the aggressive tier (110-120, weak sourcing). Was 60.
    rampFeed: 50,
    doc: 0.0625,
    stepover: 0.05,
    rampAngleDeg: 3,
    climb: true,
    tabThickness: () => 0.04,
    stockThicknesses: [0.125, 0.25, 0.375, 0.5],
    thicknessTolerance: 0.01,
    notes: ["HDPE / UHMW: CHIPS CAN RE-WELD, KEEP THE FEED UP AND USE AIR"],
  },
  delrin: {
    id: "delrin",
    label: "Delrin (acetal)",
    form: "plate",
    rpm: 18000,
    feed: 85, // Michel 2026-12-21: just under the aggressive tier (90-100, UNCONFIRMED). Was 60.
    rampFeed: 40,
    doc: 0.0625,
    stepover: 0.05,
    rampAngleDeg: 3,
    climb: true,
    tabThickness: () => 0.04,
    stockThicknesses: [0.125, 0.25, 0.375, 0.5],
    thicknessTolerance: 0.01,
    notes: ["DELRIN: MACHINES CLEANLY, AIR BLAST FOR CHIPS"],
  },
  plywood: {
    id: "plywood",
    label: "Plywood / MDF",
    form: "plate",
    rpm: 18000,
    feed: 110, // Michel 2026-12-21: just under the aggressive tier (120, UNCONFIRMED). Was 60.
    rampFeed: 55,
    doc: 0.1, // aggressive tier allows 0.125
    stepover: 0.05,
    rampAngleDeg: 3,
    climb: true,
    tabThickness: () => 0.06,
    // 0.236 / 0.472 are the metric plywood sizes (6 mm / 12 mm). Lead's brief.
    stockThicknesses: [0.25, 0.5, 0.75, 0.236, 0.472],
    thicknessTolerance: 0.01,
    notes: ["PLYWOOD / MDF: TOP FACE MAY FUZZ (UPCUT BIT)", "USE DUST COLLECTION (VAC)"],
  },
};

export function materialFor(id: MaterialId): MaterialSpec {
  return MATERIALS[id];
}

/** Maximum feed in the table, for sanity checks. */
export const MAX_TABLE_FEED = Math.max(...Object.values(MATERIALS).map((m) => m.feed));

/** Speed-scale limits. Lead's rule: feedScale [0.5, 1.6], docScale [0.5, 1.5]. */
export const SPEED_SCALE_LIMITS = { feed: [0.5, 1.6], doc: [0.5, 1.5] } as const;

/**
 * Absolute maxima: the top of the "aggressive" tier in .cnc-build/speed-research.md (2026-12-21): aluminum plate 54 ipm /
 * 0.060 DOC (CD: 60 ipm / 0.060 with coolant), tube 40 / 0.035, polycarbonate 140, HDPE 120, Delrin 100, plywood 120 / 0.125.
 */
const ABS_MAX: Record<MaterialId, { feed: number; doc: number }> = {
  // 2026-12-21: raised to the top of the "aggressive" tier (speed-research.md) so the Settings slider can reach it
  al6061: { feed: 54, doc: 0.06 },
  al6061_tube: { feed: 40, doc: 0.035 },
  polycarbonate: { feed: 140, doc: 0.09375 },
  hdpe: { feed: 120, doc: 0.09375 },
  delrin: { feed: 100, doc: 0.09375 },
  plywood: { feed: 120, doc: 0.125 },
};

export function clampScale(v: number | undefined, range: readonly [number, number]): number {
  if (v === undefined || !Number.isFinite(v)) return 1;
  return Math.min(range[1], Math.max(range[0], v));
}

export interface EffectiveMaterial extends MaterialSpec {
  /** the scales actually applied after clamping */
  feedScale: number;
  docScale: number;
}

/** Material table with the user's speed overrides applied (clamped). */
export function effectiveMaterial(id: MaterialId, speed?: Partial<Record<MaterialId, { feedScale: number; docScale: number }>>): EffectiveMaterial {
  const base = MATERIALS[id];
  const want = speed?.[id];
  const feedScale = clampScale(want?.feedScale, SPEED_SCALE_LIMITS.feed);
  const docScale = clampScale(want?.docScale, SPEED_SCALE_LIMITS.doc);
  const max = ABS_MAX[id];
  const feed = Math.min(base.feed * feedScale, max.feed);
  const rampFeed = Math.min(base.rampFeed * feedScale, feed);
  const doc = Math.min(base.doc * docScale, max.doc);
  const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
  return { ...base, feed: r4(feed), rampFeed: r4(rampFeed), doc: r4(doc), feedScale: r4(feed / base.feed), docScale: r4(doc / base.doc) };
}
