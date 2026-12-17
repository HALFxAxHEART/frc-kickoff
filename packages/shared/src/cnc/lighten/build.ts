/**
 * Spec -> BuildRequest helpers. STUB from the lead (see contract.ts "Helpers"); cnc-p6-gen implements them.
 */
import type { GeometryReport } from "../report";
import type { MaterialId } from "../types";
import type { BuildRequest, LightenSource, PlateLightenResult, TubeResult, TubeSpec } from "./contract";

export function lightenSourceFromReport(_job: { id: string; name: string; material: MaterialId }, _report: GeometryReport): LightenSource | { error: string } {
  throw new Error("lightenSourceFromReport: not implemented yet (cnc-p6-gen)");
}

export function plateBuildRequest(_result: PlateLightenResult): BuildRequest {
  throw new Error("plateBuildRequest: not implemented yet (cnc-p6-gen)");
}

export function tubeBuildRequest(_spec: TubeSpec, _result: TubeResult): BuildRequest {
  throw new Error("tubeBuildRequest: not implemented yet (cnc-p6-gen)");
}
