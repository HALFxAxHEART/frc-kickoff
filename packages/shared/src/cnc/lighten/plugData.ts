/**
 * WCP tube plugs, measured from the vendor STEP files (phase 8). Every number comes from plugHoles.json (the one data file, each
 * part with its source STEP path), written by apps/geometry/tools/measure_plugs.py --write from
 * frc-parts-library/vendor/wcp/tube-plugs/<part>.step (the files are in millimetres; the data is inches). A pytest re-measures
 * the STEP files and fails if the file and the measurement disagree.
 *
 * What the files show (all the aluminium plugs agree):
 *  - the plug body is 0.75 in deep and the same size as the tube's inside less 0.0075 in clearance per side;
 *  - tapped #10-32 holes (drawn 0.159 in, the tap drill) go through the plug's SIDE walls, perpendicular to the plug axis,
 *    0.5 in back from the plug's outer face (outer face at y = -0.375, side holes at y = +0.125);
 *  - on a face the holes sit on a 0.5 in pitch centred on the face: 1x1 one hole, 1.5x1.5 two (+-0.25), 2x2 three (-0.5, 0, +0.5);
 *    on a 2x1 the 2 in faces have three holes and the 1 in faces one;
 *  - the plastic sleeves (WCP-0377..0383) have no holes of their own.
 * So a plug bolts through the tube wall with a #10 bolt: the wall hole is a clearance hole (0.201 in, the same size as the
 * tube grid) whose centre is `fromEnd` = 0.5 in from the tube end ASSUMING the plug is seated flush with the end of the
 * tube (the STEP files do not say how far a plug is pushed in; flush is how WCP shows it). `fromEnd` is that assumption.
 */
import type { TubeFaceName } from "../report";
import data from "./plugHoles.json";

export const PLUG_TAP_DIAMETER: number = data.tapDiameter;
/** hole drilled in the tube wall for the plug bolt: #10 clearance, same as the tube grid holes */
export const PLUG_WALL_HOLE = 0.201;
/** from the plug's outer face to its side holes, measured; the tube end is ASSUMED flush with the plug's outer face */
export const PLUG_HOLE_FROM_END = 0.5; // = every part's holeFromOuterFace in plugHoles.json (checked in the tests)

export interface PlugPart {
  /** WCP part number */
  part: string;
  /** tube it fits, outer width x height, inches (width >= height) */
  tube: { width: number; height: number };
  /** wall of that tube, inches */
  wall: number;
  /** hole centres across a face, inches from the face centre, on the faces whose across size is `width` (top and bottom) */
  wideFace: number[];
  /** same for the faces whose across size is `height` (front and back) */
  narrowFace: number[];
  /** from the plug's outer face to its side holes, measured */
  holeFromOuterFace: number;
  /** the file the numbers were measured from */
  source: string;
}

/** Aluminium plugs with tapped holes (measured). Wall-specific parts differ only in the body size, not in the holes. */
export const PLUG_PARTS: readonly PlugPart[] = data.parts.map((p) => ({ part: p.part, tube: { width: p.tube.width, height: p.tube.height }, wall: p.wall, wideFace: [...p.wideFace], narrowFace: [...p.narrowFace], holeFromOuterFace: p.holeFromOuterFace, source: p.source }));

/** Plastic sleeves WCP-0377..0383: measured, no holes (the plug they wrap is bolted through the tube as above). */
export const PLUG_SLEEVES: readonly string[] = data.sleeves.map((s) => s.part);

/** The plug for a tube size (the one made for this wall when there is one: the holes are the same for every wall). null = no WCP plug for this size. */
export function plugFor(width: number, height: number, wall?: number): PlugPart | null {
  const near = (a: number, b: number, tol = 0.01): boolean => Math.abs(a - b) < tol;
  const fits = PLUG_PARTS.filter((p) => near(p.tube.width, width) && near(p.tube.height, height));
  return fits.find((p) => wall !== undefined && near(p.wall, wall, 0.0006)) ?? fits[0] ?? null;
}

/** The two faces a plug bolts through by default: the wide faces (top and bottom), where a 2x1 plug has three holes. */
export const DEFAULT_PLUG_FACES: readonly TubeFaceName[] = ["top", "bottom"];

/**
 * Bolt positions on one face: across the face, from the face's front edge (y in the face frame).
 * 1 bolt = the hole nearest the face centre. 2 bolts = the two outermost holes (a face with one hole gets one).
 */
export function plugBoltYs(plug: PlugPart, face: TubeFaceName, bolts: 1 | 2): number[] {
  const wide = face === "top" || face === "bottom";
  const across = wide ? plug.tube.width : plug.tube.height;
  const holes = wide ? plug.wideFace : plug.narrowFace;
  const pick = bolts === 1 || holes.length <= 1 ? [[...holes].sort((a, b) => Math.abs(a) - Math.abs(b) || a - b)[0] as number] : [holes[0] as number, holes[holes.length - 1] as number];
  return pick.map((o) => Math.round((across / 2 + o) * 1e6) / 1e6);
}
