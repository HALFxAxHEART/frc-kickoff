/**
 * TEST ONLY: small fake generators (the real ones live in packages/shared and have their own tests). They let the
 * server tests control exactly what the "generator" says (an error, no pockets, too many segments) at the one
 * boundary the server uses (`generators` in generated.ts).
 *
 * Magic values in the spec: params.cellSize 11 -> error issue, 10 -> no pockets, 9 -> far too many segments;
 * tube length 47 -> error issue.
 */
import { BuildRequestError } from "@frckickoff/shared";
import type { BuildRequest, GeometryReport, LightenIssue, LightenSource, Loop, PlateLightenParams, PlateLightenSpec, TubeResult, TubeSpec } from "@frckickoff/shared";
import { generators } from "./generated";

const real = { ...generators };

function square(x: number, y: number, s: number): Loop {
  const p: [number, number][] = [[x, y], [x + s, y], [x + s, y + s], [x, y + s]];
  return {
    segments: p.map((a, i) => ({ kind: "line" as const, a, b: p[(i + 1) % 4] ?? a })),
    area: s * s,
    bbox: [x, y, x + s, y + s],
  };
}

const STATS = { areaBefore: 24, areaAfter: 18, weightBefore: 0.6, weightAfter: 0.45, percentSaved: 25, minRib: 0.2, minBorder: 0.2, minBoss: 0.3, pocketCount: 1, addedMinutes: 2 };

export function installFakeGenerators(): void {
  // fakes run in this thread (a worker thread would load the real generators)
  generators.useWorker = false;
  generators.lightenSourceFromReport = (job, report: GeometryReport): LightenSource | { error: string } => {
    if (report.kind !== "plate" || !report.plate) return { error: "This part is a tube, and tubes can't be lightened here. Use the tube generator." };
    if (job.material === "polycarbonate") return { error: "Polycarbonate isn't pocketed: it cracks. Leave this part as it is." };
    return {
      jobId: job.id,
      name: job.name,
      material: job.material,
      thickness: report.plate.thickness,
      outline: report.plate.outline,
      holes: report.plate.features.holes.map((h) => ({ id: h.id, center: h.center, diameter: h.diameter, through: h.through })),
      cutouts: [],
      pockets: [],
      volume: report.volume,
    };
  };
  generators.defaultPlateParams = (): PlateLightenParams => fakeParams();
  generators.autoLayout = () => ({ kind: "shapes", shapes: [] });
  generators.buildPlatePockets = (_source, params) => {
    const issues: LightenIssue[] = [];
    if (params.cellSize === 11) issues.push({ code: "fake_error", severity: "error", message: "A pocket is too close to a bolt hole.", at: [1, 1] }, { code: "second", severity: "error", message: "Second error.", at: null });
    const pockets: Loop[] =
      params.cellSize === 10
        ? []
        : params.cellSize === 9
          ? [{ segments: Array.from({ length: 60_001 }, (_, i) => ({ kind: "line" as const, a: [i, 0] as [number, number], b: [i + 1, 0] as [number, number] })), area: 1, bbox: [0, 0, 1, 1] }]
          : [square(1, 1, 0.5)];
    const pocketCount = params.cellSize === 7 ? 7 : params.cellSize === 8 ? 8 : pockets.length;
    return { pockets, depth: params.depth.kind === "through" ? null : params.depth.depth, allowed: [], stats: { ...STATS, pocketCount }, issues };
  };
  generators.plateBuildRequest = (result): BuildRequest => {
    // magic: a pocket count of 7 -> the build request is refused with words, 8 -> a bug
    if (result.stats.pocketCount === 7) throw new BuildRequestError("That pattern has too many segments to build.");
    if (result.stats.pocketCount === 8) throw new Error("internal detail that must not reach the student");
    return fakePlateBuild(result);
  };
  const fakePlateBuild = (result: Parameters<typeof generators.plateBuildRequest>[0]): BuildRequest => ({ version: 1, kind: "plate_cut", cuts: result.pockets.map((loop) => ({ loop, depth: result.depth })) });
  generators.defaultClampX = () => [4, 20];
  generators.buildTube = (spec): TubeResult => ({
    faces: spec.faces.map((f) => ({ face: f.face, faceWidth: f.face === "top" || f.face === "bottom" ? spec.width : spec.height, holes: [{ center: [2, 0.5], diameter: 0.201 }], loops: [] })),
    clampGaps: [],
    flipOrder: spec.faces.map((f, i) => ({ face: f.face, instruction: i === 0 ? "Start with the " + f.face + " face up." : "Flip the tube so the " + f.face + " face is up." })),
    stats: { ...STATS, pocketCount: 0 },
    issues: spec.length === 47 ? [{ code: "fake_tube_error", severity: "error", message: "The pattern runs into a clamp.", at: null }] : [],
  });
  generators.tubeBuildRequest = (spec, result): BuildRequest => ({
    version: 1,
    kind: "tube",
    width: spec.width,
    height: spec.height,
    wall: spec.wall,
    length: spec.length,
    outerRadius: 0.125,
    faces: result.faces.map((f) => ({ face: f.face, holes: f.holes, loops: f.loops })),
  });
}

export function restoreGenerators(): void {
  Object.assign(generators, real);
}

export function fakeParams(over: Partial<PlateLightenParams> = {}): PlateLightenParams {
  return {
    pattern: "truss",
    ribWidth: 0.2,
    fillet: 0.15,
    border: 0.2,
    boltBoss: 0.3,
    bearingRing: 0.25,
    cellSize: 1,
    cellSize2: 0,
    angleDeg: 0,
    offset: [0, 0],
    depth: { kind: "through" },
    keepOuts: [],
    ...over,
  };
}

export function fakePlateSpec(sourceJobId: string, params: Partial<PlateLightenParams> = {}): PlateLightenSpec {
  return { version: 1, sourceJobId, params: fakeParams(params), layout: { kind: "shapes", shapes: [] } };
}

export function fakeTubeSpec(over: Partial<TubeSpec> = {}): TubeSpec {
  return {
    version: 1,
    name: "Test tube",
    width: 2,
    height: 1,
    wall: 0.0625,
    length: 24,
    faces: [
      { face: "top", pattern: { kind: "grid_holes", diameter: 0.201, rows: 1, every: 2 }, startOffset: 1, endOffset: 1, edgeMargin: 0.25 },
      { face: "front", pattern: { kind: "circles", diameter: 0.4, pitch: 2 }, startOffset: 1, endOffset: 1, edgeMargin: 0.25 },
    ],
    clampX: [3, 15],
    ...over,
  };
}
