/**
 * Machine + tool constants for the Onefinity Foreman 48x48 (Redline, 80 mm spindle) with the one
 * bit we run. Every number carries a source URL (from .cnc-build/research.md, section letters in
 * brackets) or `DERIVED: why`. Inches everywhere.
 */

/** SpeTool W03002 1/8" single-flute O-flute upcut, 1/4" shank, 3/4" flute. Lead's decision 2026-12-16. */
export const TOOL = {
  name: "SPETOOL W03002 O-FLUTE UPCUT",
  /** https://spetools.com/products/spetool-w03002-o-flute-up-cut-router-bit-1-8-dia-1-4-shank [research C0] */
  diameter: 0.125,
  radius: 0.0625,
  shank: 0.25,
  fluteLength: 0.75,
  /** DERIVED: flute length 0.75 minus 0.05 so the shank collar never rubs the cut. Lead's decision. */
  maxCutDepth: 0.7,
} as const;

/** Stock the wasteboard holds. */
export const MACHINE = {
  /**
   * Wasteboard is 46 (X) x 48 (Y): 5 strips of 3/4" MDF, 46" total across, 48" long.
   * Source: /workspace/onefinity-frc/README.md section 1.
   */
  maxStockX: 46,
  maxStockY: 48,
  /** Redline commands up to 24,000 RPM. https://docs.realtimecnc.com/spindle/ [research A5] */
  maxRpm: 24000,
  /** One speed for every material (research table). https://docs.realtimecnc.com/spindle/ */
  rpm: 18000,
  /**
   * Rapid speed used ONLY for the time estimate (the G-code uses G0, the controller picks the speed).
   * DERIVED: lead's estimate setting, conservative for a rack-driven router.
   */
  rapidIpm: 200,
  /** DERIVED: lead's acceleration allowance per direction change, in the run-time estimate. */
  secondsPerDirectionChange: 0.5,
  /** DERIVED: lead's allowance for a 10-30 degree turn (the planner blends most of it). */
  secondsPerMildTurn: 0.1,
  /** Tube max in one setup: tube board is 48" with the fence stop; README section 3 says "Tube max in one setup: 47"". */
  maxTubeLength: 47,
  /** Tube jig: keep features 0.5 in from the stop end and 1 in from the far end. Lead's brief; README section 3. */
  tubeKeepOutStart: 0.5,
  tubeKeepOutEnd: 1,
  /**
   * Biggest tube size (either dimension) the Z travel was checked for: "fine for 1/4" plate and 2" tube" with the
   * table raised 1/2" (/workspace/onefinity-frc/README.md section 2). Z0 for tube jobs is the tube BOARD, so a 2 in tube
   * puts the face at Z = 2 and the safe height at Z = 2.25.
   */
  maxTubeSize: 2,
  /**
   * Default side-clamp positions along the tube, inches from the stop face (cad/build_jig.py CLAMP_XS = 11, 23, 43; jig X
   * 0 = the tube-end stop face). The clamps can be moved: any of the 23 inserts along the board.
   */
  tubeClampX: [11, 23, 43],
  /** Holes within this distance (along the tube) of a clamp can't be reached while it is on: 5.5 in boot (README section 3: "within ~3 in"). */
  tubeClampReach: 3,
} as const;

/** Edge-clamp keep-out band. Lead's decision: clamps bite at most 1/8". */
export const CLAMPS = {
  bite: 0.125,
  safety: 0.25,
  /** band measured from every sheet edge: bite + safety. DERIVED (lead). */
  band: 0.375,
  /** minimum gap from the part edge to the band. Lead's decision. */
  partGap: 0.25,
  /** sheets are cut/bought in 1/4 in steps. Lead's decision ("rounded UP to the next 0.25 in"). */
  stockStep: 0.25,
} as const;

/** Z heights, relative to the top of the stock (work Z0 = probe on top of stock). */
export const HEIGHTS = {
  /** safe Z for rapids between features. Lead's decision. */
  safeZ: 0.25,
  /** the controller-side G0 stops here, above the stock; below it everything is G1. Review M3: a 1/16 sheet clamped on its edges can bow more than 0.02 in, and zero is probed at one corner, so rapid only to +0.10. */
  approachZ: 0.1,
  /** a ramp or helix starts here (above the stock, so the tiny straight drop is in air). DERIVED: brief allows <= 0.005 entry. */
  entryZ: 0.005,
  /** how far a through cut goes into the spoilboard (spec 0.010-0.015). Lead's decision. */
  overcut: 0.012,
  /**
   * Through-wall overshoot on box tube. More than a plate: the tube size has tolerance (Z0 is the tube BOARD, so the
   * face height is only known to about +-0.01) and below the wall is air. Lead's decision (review M4).
   */
  tubeOvercut: 0.03,
} as const;

/** Geometry tolerances for the CAM. */
export const CAM_TOL = {
  /** arcs are tessellated to at most this chord error. Lead's brief. */
  chord: 0.0005,
  /** uncut-area leftover above this (in^2) becomes a finding. Lead's brief. */
  leftoverArea: 0.0005,
  /**
   * A sharp inside corner of void angle a leaves r^2 (1/tan(a/2) - (pi - a)/2) in^2: 0.00084 at 90 deg, 0.0027 at 60,
   * 0.0048 at 45. Leftover pieces below this are "corners", not a feature too narrow for the bit. DERIVED.
   */
  cornerLeftoverArea: 0.006,
  /** clipper works on integers; coordinates are scaled by 10^precision. DERIVED: 0.00001 in resolution. */
  clipperPrecision: 5,
} as const;

/** Holes smaller than this can't be cut by the 1/8 bit. Lead's brief (rules: "< 0.140 -> error"). */
export const MIN_HOLE_DIAMETER = 0.14;
/** The 8-32 tap drill (#29), ±0.003: smaller than the bit, always drilled by hand on purpose (a normal request, not an error). */
export const TAP_8_32_DIAMETER = 0.136;
export const TAP_8_32_TOLERANCE = 0.003;
/** Round holes up to here are bored with a single helix (core left is <= 0.005 in radius). Lead's brief. */
export const HELIX_ONLY_MAX_DIAMETER = 0.26;
/** Round holes above this are profiled with tabs instead of cleared. Lead's brief. */
export const CLEAR_HOLE_MAX_DIAMETER = 1.5;
/** Non-round cutouts up to this area (in^2) are cleared fully (no slug); bigger ones are profiled with tabs. Lead's call 2026-12-16 (was 2): run time. */
export const CLEAR_CUTOUT_MAX_AREA = 0.75;

/** Tab geometry. Tab length and count rule: lead's brief. */
export const TABS = {
  length: 0.25,
  minCount: 4,
  /** one tab per this many inches of perimeter (at least minCount). */
  perimeterPerTab: 6,
  /**
   * Length of the G1 ramp UP onto a tab (the bit rises, so it only has to clear the tab). DERIVED: 0.1 in climbs 0.04 in.
   * The way DOWN off a tab runs at `downAngleDeg` at the material ramp feed (ops.ts tabShapeFor).
   */
  rampLength: 0.1,
  /** Angle of the way down off a tab, every material (lead's decision): about 12 ipm * sin 10 deg = 2 ipm vertical in aluminium. */
  downAngleDeg: 10,
} as const;
