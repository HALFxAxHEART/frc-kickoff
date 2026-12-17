/**
 * Spec -> BuildRequest helpers (contract.ts "Helpers"). The server calls these; the worker only extrudes and cuts.
 */
import type { GeometryReport } from "../report";
import type { MaterialId } from "../types";
import { buildRequestSchema, buildRequestSegments, LIGHTEN_LIMITS } from "./contract";
import type { BuildRequest, LightenSource, PlateLightenResult, TubeResult, TubeSpec } from "./contract";
import { tubeOuterRadius } from "./tube";

export function lightenSourceFromReport(job: { id: string; name: string; material: MaterialId }, report: GeometryReport): LightenSource | { error: string } {
  if (report.status === "unreadable") return { error: "That file could not be read, so it can't be lightened." };
  if (report.kind === "tube") return { error: "This is a box tube. Lighten tubes with the tube generator instead." };
  if (report.kind === "not_machinable") return { error: "This part can't be machined as a flat plate, so it can't be lightened." };
  if (report.kind !== "plate" || !report.plate) return { error: "Only flat plates can be lightened." };
  if (job.material === "polycarbonate") return { error: "Polycarbonate is never pocketed (5090 standard), so this plate can't be lightened." };
  const plate = report.plate;
  return {
    jobId: job.id,
    name: job.name,
    material: job.material,
    thickness: plate.thickness,
    outline: plate.outline,
    holes: plate.features.holes.map((h) => ({ id: h.id, center: h.center, diameter: h.diameter, through: h.through })),
    cutouts: plate.features.cutouts.map((c) => c.loop),
    pockets: plate.features.pockets.map((p) => p.boundary),
    volume: report.volume,
  };
}

/** A problem with the pattern itself (not a bug): the words are meant for the student. */
export class BuildRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BuildRequestError";
  }
}

function checked(req: BuildRequest): BuildRequest {
  const segs = buildRequestSegments(req);
  if (segs > LIGHTEN_LIMITS.maxSegments) throw new BuildRequestError(`That pattern has ${segs} segments, more than the ${LIGHTEN_LIMITS.maxSegments} the tool can build. Use bigger cells or fewer features.`);
  const parsed = buildRequestSchema.safeParse(req);
  if (!parsed.success) throw new BuildRequestError(`That pattern can't be built: ${parsed.error.issues[0]?.message ?? "the shape is not valid"}.`);
  return parsed.data;
}

export function plateBuildRequest(result: PlateLightenResult): BuildRequest {
  return checked({
    version: 1,
    kind: "plate_cut",
    cuts: [
      ...result.pockets.map((loop) => ({ loop, depth: result.depth })),
      ...(result.textCuts ?? []).map((t) => ({ loop: t.loop, depth: t.depth, ...(t.islands.length > 0 ? { islands: t.islands } : {}) })),
    ],
  });
}

export function tubeBuildRequest(spec: TubeSpec, result: TubeResult): BuildRequest {
  return checked({
    version: 1,
    kind: "tube",
    width: spec.width,
    height: spec.height,
    wall: spec.wall,
    length: spec.length,
    outerRadius: tubeOuterRadius(spec.wall),
    faces: result.faces.map((f) => ({
      face: f.face,
      holes: f.holes,
      loops: f.loops,
      ...(f.textCuts && f.textCuts.length > 0 ? { texts: f.textCuts.map((t) => ({ loop: t.loop, depth: t.depth, ...(t.islands.length > 0 ? { islands: t.islands } : {}) })) } : {}),
    })),
  });
}
