import {
  buildPlatePockets,
  buildTube,
  plateBuildRequest,
  tubeBuildRequest,
} from "@frckickoff/shared";
import { loadBrandFont } from "./brand-font";
import type { GenOutput, GenRequest } from "./generate-protocol";

/** The generator calls, in this thread. `fns` lets tests put fakes at this one boundary. */
export interface GeneratorFns {
  buildPlatePockets: typeof buildPlatePockets;
  plateBuildRequest: typeof plateBuildRequest;
  buildTube: typeof buildTube;
  tubeBuildRequest: typeof tubeBuildRequest;
}

const real: GeneratorFns = { buildPlatePockets, plateBuildRequest, buildTube, tubeBuildRequest };

/** The build request is only made when the generator found no error (and, for a plate, at least one pocket). */
export function runGeneratorHere(req: GenRequest, fns: GeneratorFns = real): GenOutput {
  if (fns === real) loadBrandFont(); // the team's own brand font, when the server has one (phase 8)
  if (req.kind === "lighten") {
    const result = fns.buildPlatePockets(req.source, req.params, req.layout);
    const ok = !result.issues.some((i) => i.severity === "error") && result.pockets.length > 0;
    return { kind: "lighten", result, build: ok ? fns.plateBuildRequest(result) : null };
  }
  const result = fns.buildTube(req.spec);
  const ok = !result.issues.some((i) => i.severity === "error");
  return { kind: "tube", result, build: ok ? fns.tubeBuildRequest(req.spec, result) : null };
}
