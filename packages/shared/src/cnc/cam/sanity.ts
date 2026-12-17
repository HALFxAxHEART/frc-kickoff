/**
 * Sanity check of a geometry report BEFORE any toolpath is made (review H3). The schema only says the numbers have the
 * right shape; this says the part makes sense for the machine: every feature inside the part, no depth beyond the
 * stock, tube features inside the tube. Anything wrong is an error finding in plain words, and then no G-code is made.
 */
import { TOOL } from "../machine";
import type { Features, GeometryReport, Loop } from "../report";
import type { Finding } from "../types";
import { mkFinding } from "./common";
import { circlePoly, differencePolys, offsetPolys, polysArea, tessellateLoop, wound } from "./geom";
import type { Poly, Pt } from "./geom";

/** a feature may poke this far over the outline / face before it counts as "outside" (tessellation, rounding), inches */
const EDGE_TOL = 0.005;
/** depths may exceed the thickness by this much before it counts as too deep (rounding in the STEP), inches */
const DEPTH_TOL = 0.002;
/** area of a feature outside the part that is still noise, sq in */
const OUTSIDE_AREA = 0.0002;

const n3 = (x: number): string => x.toFixed(3);

function finite(...xs: number[]): boolean {
  return xs.every((x) => Number.isFinite(x));
}

function loopFinite(l: Loop): boolean {
  return l.bbox.every((x) => Number.isFinite(x)) && l.segments.every((s) => s.a.every(Number.isFinite) && s.b.every(Number.isFinite));
}

interface Frame {
  /** what to call the thing the features sit in, for messages */
  label: string;
  /** the allowed region (part outline, or the tube face rectangle) */
  region: Poly[];
  /** stock thickness (plate) or wall (tube face) */
  thickness: number;
  /** tube: along-the-tube range the features must stay in */
  xRange: [number, number] | null;
}

function checkFeatures(f: Features, fr: Frame, out: Finding[]): void {
  const where = fr.label;
  const outside = (ring: Poly, what: string, id: string, at: Pt): void => {
    const rest = differencePolys([wound(ring, true)], offsetPolys(fr.region, EDGE_TOL));
    const a = polysArea(rest);
    if (a > OUTSIDE_AREA) {
      out.push(mkFinding("cam_feature_outside", "error", `${where}${what} ${id} sticks out of the part (${a.toFixed(3)} sq in is outside it), so the bit would cut where there is no material, or in the clamp zone.`, "Fix the model so every hole, pocket and cutout is inside the part, then upload it again.", at, id));
    }
  };
  for (const h of f.holes) {
    const at: Pt = h.center;
    if (!finite(h.center[0], h.center[1], h.diameter, h.topDepth, h.bottomDepth)) {
      out.push(mkFinding("cam_bad_number", "error", `${where}hole ${h.id} has a number that is not valid.`, "Upload the model again.", null, h.id));
      continue;
    }
    outside(circlePoly(h.center, h.diameter / 2), "hole", h.id, at);
    if (fr.xRange && (h.center[0] - h.diameter / 2 < fr.xRange[0] - EDGE_TOL || h.center[0] + h.diameter / 2 > fr.xRange[1] + EDGE_TOL)) {
      out.push(mkFinding("cam_feature_outside", "error", `${where}hole ${h.id} (at ${n3(h.center[0])} in along the tube) is past the end of the tube.`, "Move the hole onto the tube.", at, h.id));
    }
    if (h.bottomDepth > fr.thickness + DEPTH_TOL) {
      out.push(mkFinding("cam_too_deep", "error", `${where}hole ${h.id} goes ${n3(h.bottomDepth)} in deep, but the stock is only ${n3(fr.thickness)} in thick: the bit would cut into the wasteboard.`, "Make it no deeper than the part is thick.", at, h.id));
    }
    if (h.topDepth >= h.bottomDepth - 1e-6 && !(h.through && h.topDepth === 0)) {
      out.push(mkFinding("cam_bad_depth", "error", `${where}hole ${h.id} starts at ${n3(h.topDepth)} in and ends at ${n3(h.bottomDepth)} in: it has no depth.`, "Check the model.", at, h.id));
    }
  }
  for (const c of f.cutouts) {
    if (!loopFinite(c.loop) || !finite(c.topDepth)) {
      out.push(mkFinding("cam_bad_number", "error", `${where}cutout ${c.id} has a number that is not valid.`, "Upload the model again.", null, c.id));
      continue;
    }
    const at: Pt = [c.loop.bbox[0], c.loop.bbox[1]];
    outside(tessellateLoop(c.loop), "cutout", c.id, at);
    if (fr.xRange && (c.loop.bbox[0] < fr.xRange[0] - EDGE_TOL || c.loop.bbox[2] > fr.xRange[1] + EDGE_TOL)) {
      out.push(mkFinding("cam_feature_outside", "error", `${where}cutout ${c.id} is past the end of the tube.`, "Move it onto the tube.", at, c.id));
    }
    if (c.topDepth > fr.thickness + DEPTH_TOL) {
      out.push(mkFinding("cam_too_deep", "error", `${where}cutout ${c.id} starts ${n3(c.topDepth)} in down, deeper than the ${n3(fr.thickness)} in stock.`, "Check the model.", at, c.id));
    }
  }
  for (const p of f.pockets) {
    if (!loopFinite(p.boundary) || !finite(p.depth, p.topDepth)) {
      out.push(mkFinding("cam_bad_number", "error", `${where}pocket ${p.id} has a number that is not valid.`, "Upload the model again.", null, p.id));
      continue;
    }
    const at: Pt = [p.boundary.bbox[0], p.boundary.bbox[1]];
    outside(tessellateLoop(p.boundary), "pocket", p.id, at);
    if (fr.xRange && (p.boundary.bbox[0] < fr.xRange[0] - EDGE_TOL || p.boundary.bbox[2] > fr.xRange[1] + EDGE_TOL)) {
      out.push(mkFinding("cam_feature_outside", "error", `${where}pocket ${p.id} is past the end of the tube.`, "Move it onto the tube.", at, p.id));
    }
    if (p.depth > fr.thickness + DEPTH_TOL) {
      out.push(mkFinding("cam_too_deep", "error", `${where}pocket ${p.id} is ${n3(p.depth)} in deep, but the stock is only ${n3(fr.thickness)} in thick: the bit would cut into the wasteboard.`, "Make the pocket shallower than the part is thick.", at, p.id));
    }
    if (p.topDepth >= p.depth - 1e-6) {
      out.push(mkFinding("cam_bad_depth", "error", `${where}pocket ${p.id} starts at ${n3(p.topDepth)} in and ends at ${n3(p.depth)} in: it has no depth.`, "Check the model.", at, p.id));
    }
  }
}

/** Errors that stop the CAM. Empty = the report is fit to be cut. */
export function checkReportSanity(report: GeometryReport): Finding[] {
  const out: Finding[] = [];
  if (report.kind === "plate" && report.plate) {
    const pl = report.plate;
    if (!loopFinite(pl.outline) || !finite(pl.thickness)) return [mkFinding("cam_bad_number", "error", "The part outline has a number that is not valid.", "Upload the model again.", null, "outline")];
    const outline = wound(tessellateLoop(pl.outline), true);
    checkFeatures(pl.features, { label: "", region: [outline], thickness: pl.thickness, xRange: null }, out);
  }
  if (report.kind === "tube" && report.tube) {
    const tb = report.tube;
    if (!finite(tb.length, tb.wall, tb.width, tb.height)) return [mkFinding("cam_bad_number", "error", "The tube size has a number that is not valid.", "Upload the model again.", null, null)];
    if (tb.wall + 0.03 + TOOL.radius > Math.min(tb.width, tb.height) / 2) {
      out.push(mkFinding("cam_bad_depth", "error", `The tube wall (${n3(tb.wall)} in) is too thick for this tube size.`, "Check the model.", null, null));
    }
    const seen = new Set<string>();
    for (const face of tb.faces) {
      if (seen.has(face.face)) {
        out.push(mkFinding("cam_duplicate_face", "error", `The tube has two "${face.face}" faces in the report, so it is not clear which features go where.`, "Upload the model again.", null, null));
        continue;
      }
      seen.add(face.face);
      const rect: Poly = [[0, 0], [tb.length, 0], [tb.length, face.faceWidth], [0, face.faceWidth]];
      checkFeatures(face.features, { label: `${face.face} face: `, region: [rect], thickness: tb.wall, xRange: [0, tb.length] }, out);
    }
  }
  return out;
}
