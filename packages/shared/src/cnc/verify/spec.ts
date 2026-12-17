/**
 * What the G-code checker is told about a program (written next to the .ngc as <name>.spec.json).
 * The checker re-parses the G-code itself; this only says what the program is MEANT to do.
 */
import type { Point2 } from "../report";

export interface ThroughRegion {
  id: string;
  /** the opening to cut, stock frame, closed ring */
  polygon: Point2[];
  /** inner boundaries (islands) of the region, stock frame */
  holes?: Point2[][];
  /** clear = whole opening is milled away; tabs = a profile that leaves a slug held by tabs (or the part, for the outline) */
  mode: "clear" | "tabs";
  /** z (negative) the bit must reach inside this region; defaults to the program's through depth */
  reach?: number;
  /** the CAM reported part of this region as narrower than the bit: the coverage check skips it */
  skipCoverage?: boolean;
}

export interface ProgramSpec {
  setup: string;
  filename: string;
  form: "plate" | "tube";
  material: string;
  /** stock thickness (plate) or wall (tube face), inches */
  thickness: number;
  stock: { x: number; y: number };
  /** clamp band from every stock edge (plate); null for tube */
  band: number | null;
  /** tube: features must stay inside [keepStart, length - keepEnd] along X */
  tubeKeepOut: { start: number; end: number } | null;
  /** bottom of through cuts, negative */
  throughBottom: number;
  /** z of the top of a tab, negative; null when the program has no tabs */
  tabTop: number | null;
  safeZ: number;
  /**
   * Added to every Z in the program file. 0 for plates (Z0 = top of the stock). Tube programs are zeroed on the TUBE BOARD, so
   * the face being cut sits at Z = the tube size and this is that size; everything else in the spec stays in the face frame.
   */
  zOffset: number;
  /** how far a through cut goes past the stock: plates 0.012, tube 0.03 (tube size has tolerance, below the wall is air) */
  overcut: number;
  /** allowed cutting feeds for the material, ipm (cut / ramp) */
  feeds: { cut: number; ramp: number };
  rpm: number;
  /** largest allowed ramp angle (degrees) and depth of cut per level (inches) for this material */
  rampAngleDeg: number;
  /** angle allowed on the way down off a tab (only for an engagement no deeper than tabHeight) */
  tabRampDeg?: number;
  /** tab thickness above the through bottom */
  tabHeight?: number;
  doc: number;
  toolRadius: number;
  regions: ThroughRegion[];
  /** the part outline, stock frame (for the backplot and the clamp-band check) */
  outline: Point2[];
  /** the generator warned that fewer tabs than the rule fit (small part): the checker then accepts fewer */
  allowFewTabs?: boolean;
  /** lowest z this program is allowed to reach: through bottom (blind features are shallower) */
  minAllowedZ: number;
}
