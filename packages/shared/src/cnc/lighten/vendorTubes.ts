/**
 * Vendor tube presets (phase 7): the hole patterns of the common FRC box tubes, as ready-made tube patterns.
 *
 * ALL NUMBERS HERE ARE UNVERIFIED unless a field says "measured". The vendor STEP files and drawings could not be
 * downloaded when this was written (store.ctr-electronics.com answered "local_rate_limited"; swyftrobotics.com only has
 * product renders, which show the hole layout but cannot be measured). So each number is either read off a vendor page
 * (`source`) or inferred from the vendor's catalogue text and marked in `unverified`. Replace a value, drop it from
 * `unverified`, and set `measured: true` once it has been measured from a STEP file or a calibrated drawing.
 */
import type { TubeFaceSpec, TubePattern, TubeSpec } from "./contract";

export type VendorTubeId = "wcp_punched" | "swyft_grid" | "swyft_grid_bearing" | "rev_maxtube" | "andymark_predrilled";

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
  /** the face patterns (tube size 2 x 1) */
  faces: VendorFacePattern;
  /** distance of the first hole from the tube end, both ends (the generator's startOffset / endOffset) */
  endOffset: number;
  /** true only when the numbers were measured from a vendor STEP or drawing */
  measured: boolean;
  /** what is NOT confirmed, in plain words (shown to the user) */
  unverified: string[];
}

const grid = (rows: number, diameter: number): TubePattern => ({ kind: "grid_holes", diameter, rows, every: 1 });

export const VENDOR_TUBES: readonly VendorTube[] = [
  {
    id: "wcp_punched",
    label: "WCP punched tube (2 x 1)",
    vendor: "West Coast Products",
    sources: ["https://wcproducts.com/collections/tube (listing text: #10 holes, 0.5 in spacing, 0.0625 / 0.09375 / 0.125 in walls, 47 in long)", "research.md in .cnc-build/phase7"],
    faces: { wide: grid(3, 0.201), narrow: grid(1, 0.201) },
    endOffset: 1,
    measured: false,
    unverified: ["hole diameter (0.201 AndyMark clearance used; one WCP page says 0.196)", "rows: 3 on the 2 in face and 1 on the 1 in face is inferred from the 0.5 in spacing", "distance of the first hole from the tube end", "whether holes on opposite faces line up"],
  },
  {
    id: "swyft_grid",
    label: "SWYFT Grid (2 x 1)",
    vendor: "SWYFT Robotics",
    sources: ["https://swyftrobotics.com/structure/swyft-super-tube (product renders only, 2x1 Grid)"],
    faces: { wide: grid(2, 0.201), narrow: grid(1, 0.201) },
    endOffset: 1,
    measured: false,
    unverified: ["hole diameter", "hole pitch (0.5 in assumed)", "row positions across the face (2 rows on the 2 in face and 1 on the 1 in face is what the render shows, spacing assumed 0.5 in)", "end offset", "whether opposite faces line up"],
  },
  {
    id: "swyft_grid_bearing",
    label: "SWYFT Grid + Bearing (2 x 1)",
    vendor: "SWYFT Robotics",
    sources: ["https://swyftrobotics.com/structure/swyft-super-tube (product renders only, 2x1 Grid + Bearing)"],
    // 1.125 in = the FR8 bearing bore (rules.ts BEARING_DIA, cam/plate.ts fits.bearingBore); a 1 in face cannot hold it
    faces: { wide: { kind: "bore_grid", boreDiameter: 1.125, borePitch: 2, holeDiameter: 0.201, rows: 2 }, narrow: grid(1, 0.201) },
    endOffset: 1,
    measured: false,
    unverified: ["bore pitch (2 in guessed)", "bore diameter is the standard 1.125 in FR8 bearing bore, not read from a drawing", "small hole diameter, rows and pitch", "end offset", "whether the bores sit on the face centreline (the render suggests so)"],
  },
  {
    id: "rev_maxtube",
    label: "REV MAXTube (2 x 1)",
    vendor: "REV Robotics",
    sources: ["https://www.revrobotics.com/rev-11-1000/ (catalogue text: #10 holes on a 1/2 in pitch, 3 rows on the 2 in face)", "research.md in .cnc-build/phase7"],
    faces: { wide: grid(3, 0.201), narrow: grid(1, 0.201) },
    endOffset: 1,
    measured: false,
    unverified: ["hole diameter", "row positions", "end offset"],
  },
  {
    id: "andymark_predrilled",
    label: "AndyMark pre-drilled tube (2 x 1)",
    vendor: "AndyMark",
    sources: ["https://www.andymark.com/ (pre-drilled box tube listings: 0.201 in holes on a 1/2 in pitch)", "research.md in .cnc-build/phase7"],
    faces: { wide: grid(3, 0.201), narrow: grid(1, 0.201) },
    endOffset: 1,
    measured: false,
    unverified: ["row positions", "end offset"],
  },
];

export function vendorTube(id: VendorTubeId): VendorTube {
  const v = VENDOR_TUBES.find((t) => t.id === id);
  if (!v) throw new Error(`unknown vendor tube ${id}`);
  return v;
}

/** The face specs of a vendor preset for a tube of this size: the 2 in faces get `wide`, 1 in faces `narrow`. */
export function vendorTubeFaces(id: VendorTubeId, spec: Pick<TubeSpec, "width" | "height" | "faces">): TubeFaceSpec[] {
  const v = vendorTube(id);
  return (["top", "front", "bottom", "back"] as const).map((face): TubeFaceSpec => {
    const across = face === "top" || face === "bottom" ? spec.width : spec.height;
    const old = spec.faces.find((f) => f.face === face);
    return { face, pattern: across >= 1.5 ? v.faces.wide : v.faces.narrow, startOffset: v.endOffset, endOffset: v.endOffset, edgeMargin: old?.edgeMargin ?? 0.125 };
  });
}
