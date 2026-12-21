/** CAM entry point: generateCam(report, options) -> CamResult. */
import { materialFor } from "../materials";
import type { GeometryReport } from "../report";
import type { CamOptions, CamResult, GenerateCam } from "../types";
import { checkGcode } from "../verify/gcode";
import { mkFinding } from "./common";
import { camPlate, emptyPlan } from "./plate";
import type { CamPlan } from "./plate";
import { checkReportSanity } from "./sanity";
import { camTube } from "./tube";

/** No program goes out with errors: the findings stay, the G-code and the previews do not (review H3). */
function withoutPrograms(plan: CamPlan): CamPlan {
  return { ...plan, result: { ...plan.result, ok: false, programs: [], preview: [] }, specs: [], breakdowns: [] };
}

/**
 * Run the built-in G-code checker over every program before it leaves the CAM (review H3). A geometry bug can then never
 * reach the machine: the job fails with an error in plain words, naming the first problems, and no G-code is returned.
 */
export function selfCheck(plan: CamPlan): CamPlan {
  const problems: string[] = [];
  plan.result.programs.forEach((prog, i) => {
    const spec = plan.specs[i];
    if (!spec) {
      problems.push(`${prog.filename}: no check data`);
      return;
    }
    const res = checkGcode(prog.gcode, spec);
    if (!res.pass) problems.push(`${prog.filename}: ${res.errors.slice(0, 3).join("; ")}${res.errors.length > 3 ? ` (and ${res.errors.length - 3} more)` : ""}`);
  });
  if (problems.length === 0) return plan;
  const failed = withoutPrograms(plan);
  if (problems.some((p) => p.includes("too many to check"))) {
    // Not a wrong program: it is too big for the checker to prove safe (the other lines are only the result of the checker
    // giving up). Still refused, now with the real reason. The check itself and its limit are unchanged.
    failed.result.findings = [
      ...plan.result.findings,
      mkFinding("cam_too_complex_to_check", "error", `This part has too many cuts for the program checker to prove it safe (${problems.join(" | ").match(/has (\d+) points/)?.[1] ?? "too many"} tool path points at full depth), so no G-code is given out.`, "Use fewer or bigger pockets (a bigger cell size, a wider rib spacing), or lighten only part of the plate.", null, null),
    ];
    return failed;
  }
  failed.result.findings = [
    ...plan.result.findings,
    mkFinding("cam_self_check_failed", "error", `The program failed its own safety check, so no G-code is given out. ${problems.join(" | ").slice(0, 600)}`, "This is a bug in the program generator, not in your part. Tell the person who maintains the tool, with this part's file.", null, null),
  ];
  return failed;
}

/** Same as generateCam, plus the per-program specs the G-code checker uses. */
export function generateCamPlan(report: GeometryReport, options: CamOptions): CamPlan {
  if (report.status !== "ok") return emptyPlan([mkFinding("cam_unreadable", "error", "The file couldn't be read, so there is nothing to cut.", "Export a STEP of one part.", null, null)]);
  if (report.kind !== "plate" && report.kind !== "tube") return emptyPlan([mkFinding("cam_not_machinable", "error", "This part can't be machined as a 2.5D job.", "Fix the blockers listed by the checker first.", null, null)]);
  const bad = checkReportSanity(report);
  if (bad.length > 0) return emptyPlan(bad);
  const plan = report.kind === "plate" ? camPlate(report, options) : camTube(report, options);
  if (!plan.result.ok) return withoutPrograms(plan);
  const checked = selfCheck(plan);
  // The fast feeds (2026-12-21) cut deeper per pass than some tabs are thick. The way down off a tab is only allowed as
  // steep as it is because it drops no more than one tab height; when a deeper pass makes the checker refuse that, make the
  // job again with passes no deeper than the tab. The checker is unchanged: the retry must pass it on its own.
  const tab = report.kind === "plate" && report.plate ? materialFor(options.material).tabThickness?.(report.plate.thickness) ?? null : null;
  const descentFail = checked.result.findings.some((f) => f.code === "cam_self_check_failed" && f.message.includes("into material"));
  if (descentFail && tab !== null && report.kind === "plate") {
    const retry = selfCheck(camPlate(report, options, { maxDoc: tab }));
    if (retry.result.ok) {
      retry.result.findings = [
        ...retry.result.findings,
        mkFinding("cam_doc_matched_to_tabs", "info", `Depth per pass set to ${tab} in, the tab thickness, so the bit can come down off the tabs safely.`, "Nothing to do. Thinner tabs or no tabs would allow deeper passes.", null, null),
      ];
      return retry;
    }
  }
  return checked;
}

export const generateCam: GenerateCam = (report, options): CamResult => generateCamPlan(report, options).result;

export type { CamPlan };
export { sheetSizeFor } from "./plate";
