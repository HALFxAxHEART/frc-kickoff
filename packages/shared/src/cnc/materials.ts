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

const ALUMINUM_NOTE = "ALUMINUM: AIR BLAST OR A LITTLE CUTTING OIL, CLEAR CHIPS, STOP IF THE SOUND CHANGES";

export const MATERIALS: Record<MaterialId, MaterialSpec> = {
  al6061: {
    id: "al6061",
    label: "6061 aluminum plate",
    form: "plate",
    rpm: 18000,
    // 24 ipm (0.0013 in/tooth at 18000 RPM): forum-verified 20 ipm / 0.020 DOC on a less rigid machine; SpeTool 20-30 ipm;
    // below Amana's 35-70 ipm because the bit is the weak link (four bits broken at 100 ipm, forum).
    feed: 24,
    rampFeed: 12, // DERIVED: half the cut feed (forum: 10 ipm plunge with 20 ipm cut)
    doc: 0.02, // the forum number (0.020 on a less rigid machine); SpeTool Q&A says 0.010 for a 1/8 bit, half of ours
    stepover: 0.04, // DERIVED: ~30% of the bit
    rampAngleDeg: 2, // DERIVED (research C3: no published ramp angle)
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
    feed: 20, // DERIVED: below plate; hollow section vibrates (research table, "no source found; very conservative")
    rampFeed: 10,
    doc: 0.0125, // lead's decision; research table says 0.010
    stepover: 0.04,
    rampAngleDeg: 2,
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
    // DERIVED: ~55% of Amana plastic chart (70-110 ipm, 0.004-0.006 chip load); no polycarbonate-specific source (research C2).
    feed: 55,
    rampFeed: 20,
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
    feed: 60, // DERIVED: ~60% of Amana plastic chart; no source for HDPE/UHMW (research C2)
    rampFeed: 20,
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
    feed: 60, // DERIVED as HDPE; no Delrin source (research C2)
    rampFeed: 20,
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
    feed: 60, // DERIVED (research C2: "Baltic birch / MDF: no chart found")
    rampFeed: 20,
    doc: 0.0625,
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
 * Absolute maxima (research.md): aluminum feed <= 40 ipm (below Amana's 35-70 chart, above the SpeTool/forum 20-30)
 * and DOC <= 0.030 (forum "seemed to handle" 0.030); plastics and wood feed <= 100 ipm (Amana plastic chart 70-110).
 * Plastic/wood DOC is capped at 1.5 x the table value (0.094 = 3/4 of 1 x D).
 */
const ABS_MAX: Record<MaterialId, { feed: number; doc: number }> = {
  al6061: { feed: 40, doc: 0.03 },
  al6061_tube: { feed: 40, doc: 0.03 },
  polycarbonate: { feed: 100, doc: 0.09375 },
  hdpe: { feed: 100, doc: 0.09375 },
  delrin: { feed: 100, doc: 0.09375 },
  plywood: { feed: 100, doc: 0.09375 },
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
