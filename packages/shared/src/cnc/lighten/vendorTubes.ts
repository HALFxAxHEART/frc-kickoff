/**
 * The two tube vendors (phase 8): WCP punched grid and SWYFT Grid + Bearing. A team buys all its tube from one vendor, so the
 * vendor is a mentor Setting (cnc.settings, behind the PIN) with a per-job override in the tube generator. Choosing a vendor
 * fills every face with that vendor's pattern.
 *
 * ALL NUMBERS HERE ARE UNVERIFIED unless a field says "measured" (nothing is). The vendor STEP files and drawings could not be
 * downloaded: store.ctr-electronics.com (WCP) answers "local_rate_limited"; swyftrobotics.com only has product renders and a
 * product page (below), which show the layout but cannot be measured. Each number is read off a vendor page or inferred, and the
 * `unverified` list says which. Replace a value, drop it from `unverified`, and set `measured: true` once it has been measured
 * from a STEP file or a calibrated drawing (or a real tube with calipers).
 *
 * What the SWYFT product page does say (swyftrobotics.com/structure/swyft-super-tube?variant=50935967908134, SKU
 * SR-TUBE-125-GRIDBRG-2X1-47): Grid + Bearing, 2 x 1 only, 0.125 or 0.0625 wall, 10-32 holes on a 0.5 in grid and 1.125 in milled
 * bearing holes. It does not give the bearing spacing, how many rows of small holes there are, or the end offset.
 */
import { DEFAULT_TUBE_VENDOR, TUBE_VENDOR_IDS } from "./contract";
import type { TubeFaceSpec, TubePattern, TubeSpec, TubeVendorId } from "./contract";

export type VendorTubeId = TubeVendorId;
export { DEFAULT_TUBE_VENDOR, TUBE_VENDOR_IDS };

export interface VendorFacePattern {
  /** across the 2 in face of a 2 x 1 tube (and the 2 in faces of a 2 x 2) */
  wide: TubePattern;
  /** across a 1 in face */
  narrow: TubePattern;
}

export interface VendorTube {
  id: VendorTubeId;
  label: string;
  vendor: string;
  /** where the numbers come from */
  sources: string[];
  /** the face patterns */
  faces: VendorFacePattern;
  /** distance of the first hole from the tube end, both ends (the generator's startOffset / endOffset) */
  endOffset: number;
  /** tube sizes this vendor makes, as "width x height" (null = any size the generator allows) */
  sizes: { width: number; height: number }[] | null;
  /** walls this vendor makes (null = any) */
  walls: number[] | null;
  /** true only when the numbers were measured from a vendor STEP or drawing */
  measured: boolean;
  /** what is NOT confirmed, in plain words (shown to the user and printed on the spec sheet) */
  unverified: string[];
  /** what IS known and where it came from, one line each (so the handoff and the UI can tell the two apart) */
  known: string[];
}

const grid = (rows: number, diameter: number): TubePattern => ({ kind: "grid_holes", diameter, rows, every: 1 });

export const VENDOR_TUBES: readonly VendorTube[] = [
  {
    id: "wcp_punched",
    label: "WCP punched grid (#10 holes, 0.5 in grid)",
    vendor: "West Coast Products",
    sources: ["https://wcproducts.com/collections/tube (listing text: #10 holes, 0.5 in spacing, 0.0625 / 0.09375 / 0.125 in walls, 47 in long)"],
    faces: { wide: grid(3, 0.201), narrow: grid(1, 0.201) },
    endOffset: 1,
    sizes: null,
    walls: null,
    measured: false,
    known: ["#10 holes on a 0.5 in grid (vendor listing)", "walls 0.0625, 0.09375, 0.125 in (vendor listing)", "WCP tube plug bolt holes sit 0.5 in from the end on that grid (measured from the plug STEP files, plugData.ts)"],
    unverified: ["hole diameter (0.201 AndyMark clearance used; one WCP page says 0.196)", "rows: 3 on the 2 in face and 1 on the 1 in face is inferred from the 0.5 in spacing", "distance of the first hole from the tube end (1 in assumed)", "whether holes on opposite faces line up"],
  },
  {
    id: "swyft_grid_bearing",
    label: "SWYFT Grid + Bearing (2 x 1 only)",
    vendor: "SWYFT Robotics",
    sources: ["https://swyftrobotics.com/structure/swyft-super-tube?variant=50935967908134 (SKU SR-TUBE-125-GRIDBRG-2X1-47: 2x1 only, 0.125 or 0.0625 wall, 10-32 holes on a 0.5 in grid, 1.125 in milled bearing holes)"],
    // 1.125 in = the FR8 bearing bore (rules.ts BEARING_DIA, cam/plate.ts fits.bearingBore); a 1 in face cannot hold it
    faces: { wide: { kind: "bore_grid", boreDiameter: 1.125, borePitch: 2, holeDiameter: 0.201, rows: 2 }, narrow: grid(1, 0.201) },
    endOffset: 1,
    sizes: [{ width: 2, height: 1 }],
    walls: [0.125, 0.0625],
    measured: false,
    known: ["2 x 1 only; walls 0.125 and 0.0625 in (product page)", "10-32 holes on a 0.5 in grid (product page)", "1.125 in bearing holes (product page; the same as the standard FR8 bore used by the plate tools)"],
    unverified: ["bearing hole spacing (2 in assumed; not published)", "number of rows of small holes (2 on the wide face assumed; not published)", "distance of the first feature from the tube end (1 in assumed; not published)", "small hole diameter (0.201 in clearance assumed; the page only says 10-32)", "whether the bearing holes sit on the face centreline (the render suggests so)"],
  },
];

export function vendorTube(id: VendorTubeId): VendorTube {
  const v = VENDOR_TUBES.find((t) => t.id === id);
  if (!v) throw new Error(`unknown vendor tube ${id}`);
  return v;
}

/** Why this vendor cannot supply a tube of this size and wall (null = it can). */
export function vendorFitProblem(id: VendorTubeId, spec: Pick<TubeSpec, "width" | "height" | "wall">): string | null {
  const v = vendorTube(id);
  if (v.sizes && !v.sizes.some((s) => Math.abs(s.width - spec.width) < 0.01 && Math.abs(s.height - spec.height) < 0.01)) {
    return `${v.vendor} ${v.label} is only made in ${v.sizes.map((s) => `${s.width} x ${s.height}`).join(", ")} in tube.`;
  }
  if (v.walls && !v.walls.some((w) => Math.abs(w - spec.wall) < 0.0006)) return `${v.vendor} ${v.label} comes with a ${v.walls.join(" or ")} in wall.`;
  return null;
}

/** The face specs of a vendor preset for a tube of this size: the 2 in faces get `wide`, 1 in faces `narrow`. */
export function vendorTubeFaces(id: VendorTubeId, spec: Pick<TubeSpec, "width" | "height" | "faces">): TubeFaceSpec[] {
  const v = vendorTube(id);
  return (["top", "front", "bottom", "back"] as const).map((face): TubeFaceSpec => {
    const across = face === "top" || face === "bottom" ? spec.width : spec.height;
    const old = spec.faces.find((f) => f.face === face);
    return { face, pattern: across >= 1.5 ? v.faces.wide : v.faces.narrow, startOffset: v.endOffset, endOffset: v.endOffset, edgeMargin: old?.edgeMargin ?? 0.125, ...(old?.texts ? { texts: old.texts } : {}) };
  });
}
