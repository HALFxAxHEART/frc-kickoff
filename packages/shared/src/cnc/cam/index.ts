/** CAM entry point: generateCam(report, options) -> CamResult. */
import type { GeometryReport } from "../report";
import type { CamOptions, CamResult, GenerateCam } from "../types";
import { mkFinding } from "./common";
import { camPlate, emptyPlan } from "./plate";
import type { CamPlan } from "./plate";
import { camTube } from "./tube";

/** Same as generateCam, plus the per-program specs the G-code checker uses. */
export function generateCamPlan(report: GeometryReport, options: CamOptions): CamPlan {
  if (report.status !== "ok") return emptyPlan([mkFinding("cam_unreadable", "error", "The file couldn't be read, so there is nothing to cut.", "Export a STEP of one part.", null, null)]);
  if (report.kind === "plate") return camPlate(report, options);
  if (report.kind === "tube") return camTube(report, options);
  return emptyPlan([mkFinding("cam_not_machinable", "error", "This part can't be machined as a 2.5D job.", "Fix the blockers listed by the checker first.", null, null)]);
}

export const generateCam: GenerateCam = (report, options): CamResult => generateCamPlan(report, options).result;

export type { CamPlan };
export { sheetSizeFor } from "./plate";
