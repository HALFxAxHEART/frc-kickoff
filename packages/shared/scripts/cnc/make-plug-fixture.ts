/** Writes lighten/fixtures/tube-2x1-plugs-text.json: a real generator result (plug holes both ends, centred text) as a BuildRequest, read by both test suites. */
import { writeFileSync } from "node:fs";
import { buildTube, defaultTubeSpec, tubeBuildRequest } from "../../src/cnc/lighten";
import type { TubeSpec } from "../../src/cnc/lighten";

const base = defaultTubeSpec("2x1", 30);
const spec: TubeSpec = {
  ...base,
  faces: base.faces
    .filter((f) => f.face === "top" || f.face === "bottom")
    .map((f) => (f.face === "top" ? { ...f, texts: [{ text: "5090", mode: "through" as const, height: 1, at: [15, 1] as [number, number], angleDeg: 0, depth: 0.02, orientation: "along" as const, clearMargin: 0.25 }] } : f)),
  plugs: { start: { on: true, faces: ["top", "bottom"], bolts: 2 }, end: { on: true, faces: ["top", "bottom"], bolts: 1 } },
};
const res = buildTube(spec);
const errs = res.issues.filter((i) => i.severity === "error");
if (errs.length > 0) throw new Error(JSON.stringify(errs));
const out = new URL("../../src/cnc/lighten/fixtures/tube-2x1-plugs-text.json", import.meta.url).pathname;
writeFileSync(out, JSON.stringify(tubeBuildRequest(spec, res), null, 1) + "\n");
console.log("wrote", out);
