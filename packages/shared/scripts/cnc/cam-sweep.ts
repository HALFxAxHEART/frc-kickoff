/**
 * Real-stack sweep: spec -> generator -> BuildRequest -> real Python worker build (build_child) -> analyzer report -> CAM.
 * Prints one row per combination: CAM ok / refused / SAFETY-CHECK-FAILED. Usage:
 *   bun scripts/cnc/cam-sweep.ts [--plates a,b] [--patterns a,b] [--text none,through,engraved] [--png dir]
 * Needs the geometry venv (apps/geometry/.venv or GEOMETRY_PY) and the corpus STEP files.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { reportSchema } from "../../src/cnc/report";
import type { GeometryReport } from "../../src/cnc/report";
import { autoLayout, buildPlatePockets, defaultPlateParams, lightenSourceFromReport, plateBuildRequest } from "../../src/cnc/lighten";
import type { PlateLightenParams, PlatePattern, TextItem } from "../../src/cnc/lighten";
import { generateCamPlan } from "../../src/cnc/cam";
import { DEFAULT_FIT_OFFSETS } from "../../src/cnc/types";

const arg = (k: string, d: string): string => { const i = process.argv.indexOf(`--${k}`); return i >= 0 ? process.argv[i + 1]! : d; };
const ROOT = join(import.meta.dir, "../../../..");
const GEO = join(ROOT, "apps/geometry");
const PY = process.env.GEOMETRY_PY ?? (existsSync(join(GEO, ".venv/bin/python")) ? join(GEO, ".venv/bin/python") : "/workspace/frc-kickoff/apps/geometry/.venv/bin/python");
const CORPUS = "/workspace/frc-kickoff/.cnc-build/corpus/real";
// the bearing plate (testPlates.ts mkPlate("bearing")) as a STEP, made by apps/geometry/tools/make_bearing_plate.py on first use
const EXTRA = process.env.SWEEP_EXTRA ?? "/tmp/p7steps";
const REPORTS = "/workspace/frc-kickoff/.cnc-build/phase1/out/real";
export const ALL_PATTERNS = "truss,isogrid,hex,radial,circles,slots,diamonds,x_truss,chevrons,alt_triangles,double_triangles,nested_triangles,stagger_circles".split(",") as PlatePattern[];
const tmp = join("/tmp", `cam-sweep-${process.pid}`);
mkdirSync(tmp, { recursive: true });

function analyse(step: string, name: string): GeometryReport {
  const out = join(tmp, name + "-orig");
  const r = spawnSync(PY, ["-m", "cnc_geometry.cli", step, "--out", out, "--no-render"], { cwd: GEO, env: { ...process.env, PYTHONPATH: GEO }, encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return reportSchema.parse(JSON.parse(readFileSync(join(out, "report.json"), "utf8")));
}

export interface SweepRow { plate: string; pattern: string; text: string; verdict: "ok" | "refused" | "FAIL"; detail: string; notes: string[] }

function runOne(name: string, step: string, rep: GeometryReport, pattern: PlatePattern, text: string): SweepRow {
  const src = lightenSourceFromReport({ id: name, name, material: "al6061" }, rep);
  if ("error" in src) throw new Error(src.error);
  const p = { ...defaultPlateParams(src, pattern) } as PlateLightenParams;
  const b = src.outline.bbox;
  const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2;
  const items: Record<string, TextItem> = {
    through: { text: "5090", mode: "through", height: 1, at: [cx, cy], angleDeg: 0, depth: 0.02 },
    engraved: { text: "TORQUENADOS", mode: "engraved", height: 0.6, at: [cx, cy], angleDeg: 0, depth: 0.02 },
  };
  let layout = autoLayout(src, p);
  let res = buildPlatePockets(src, p, layout);
  if (text !== "none") {
    // like the editor's "add text": slide the text over the plate until it lands on a free spot
    const cands = text === "engraved" ? [items.engraved!, { ...items.engraved!, text: "5090" }] : [items.through!];
    let found = false;
    for (const it of cands) for (let y = b[1] + 0.6; y < b[3] && !found; y += 0.5) for (let x = b[0] + 0.6; x < b[2] && !found; x += 0.5) {
      const q = { ...p, texts: [{ ...it, at: [x, y] as [number, number] }] };
      const l2 = autoLayout(src, q);
      const r2 = buildPlatePockets(src, q, l2);
      if (!r2.issues.some((i) => i.code.startsWith("text_"))) { p.texts = q.texts; layout = l2; res = r2; found = true; }
    }
    if (!found) return { plate: name, pattern, text, verdict: "refused", detail: "no free spot for the text on this plate", notes: [] };
  }
  const label = `${name} ${pattern} ${text}`;
  const errs = res.issues.filter((i) => i.severity === "error");
  const notes = res.issues.filter((i) => i.severity !== "error").map((i) => `${i.code}: ${i.message}`);
  if (errs.length > 0) return { plate: name, pattern, text, verdict: "refused", detail: `generator: ${errs.map((e) => `${e.code}: ${e.message}`).join(" | ")}`.slice(0, 300), notes };
  if (res.pockets.length === 0 && (res.textCuts ?? []).length === 0) return { plate: name, pattern, text, verdict: "refused", detail: "no pockets", notes };
  const req = plateBuildRequest(res);
  const dir = join(tmp, label.replace(/\W+/g, "_"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "build.json"), JSON.stringify(req));
  const r = spawnSync(PY, ["-m", "cnc_geometry.build_child", join(dir, "build.json"), step, name + ".step", dir, join(dir, "out.json")], { cwd: GEO, env: { ...process.env, PYTHONPATH: GEO }, encoding: "utf8", timeout: 300000 });
  if (!existsSync(join(dir, "out.json"))) return { plate: name, pattern, text, verdict: "FAIL", detail: "worker produced nothing: " + r.stderr.slice(-300), notes };
  const out = JSON.parse(readFileSync(join(dir, "out.json"), "utf8")) as { report: unknown };
  const report = reportSchema.parse(out.report);
  if (report.status !== "ok" || report.kind !== "plate") return { plate: name, pattern, text, verdict: "refused", detail: `analyzer: ${report.status}/${report.kind} ${report.blockers.map((x) => x.detail).join("; ")}`.slice(0, 300), notes };
  const plan = generateCamPlan(report, { material: "al6061", fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: false, jobName: "t" });
  const errsC = plan.result.findings.filter((f) => f.severity === "error");
  if (plan.result.ok) {
    writeFileSync(join(dir, "t.ngc"), plan.result.programs[0]!.gcode);
    return { plate: name, pattern, text, verdict: "ok", detail: `${plan.result.programs.length} programs`, notes };
  }
  const self = errsC.some((f) => f.code === "cam_self_check_failed");
  return { plate: name, pattern, text, verdict: self ? "FAIL" : "refused", detail: errsC.map((f) => `${f.code}: ${f.message}`).join(" | ").slice(0, 400), notes };
}

/** True when the real worker venv and the corpus STEP files are on this machine (the test skips otherwise). */
function ensureBearing(): void {
  const f = join(EXTRA, "bearing-plate.step");
  if (existsSync(f) || !existsSync(PY)) return;
  mkdirSync(EXTRA, { recursive: true });
  spawnSync(PY, [join(GEO, "tools/make_bearing_plate.py"), f], { cwd: join(GEO, "tools"), env: { ...process.env, PYTHONPATH: join(GEO, "tools") }, encoding: "utf8" });
}
export const sweepAvailable = (plates: string[]): boolean => (ensureBearing(), true) && existsSync(PY) && plates.every((n) => existsSync(join(CORPUS, n + ".step")) || existsSync(join(EXTRA, n + ".step")));

export function sweep(plates: string[], pats: PlatePattern[], texts: string[], log = true): SweepRow[] {
  const rows: SweepRow[] = [];
  for (const name of plates) {
    const step = existsSync(join(CORPUS, name + ".step")) ? join(CORPUS, name + ".step") : join(EXTRA, name + ".step");
    const rep = existsSync(join(REPORTS, name, "report.json")) ? reportSchema.parse(JSON.parse(readFileSync(join(REPORTS, name, "report.json"), "utf8"))) : analyse(step, name);
    for (const pat of pats) for (const t of texts) {
      const row = runOne(name, step, rep, pat, t);
      rows.push(row);
      if (log) console.log(`${row.verdict.padEnd(7)} ${name} ${pat} text=${t}: ${row.detail}`);
    }
  }
  return rows;
}
if (import.meta.main) {
  const rows = sweep(
    arg("plates", "5090-Elevator-Gearbox-Plate-HolesOnly,P305_gearbox_plate").split(","),
    arg("patterns", ALL_PATTERNS.join(",")).split(",") as PlatePattern[],
    arg("text", "none,through,engraved").split(","),
  );
  const bad = rows.filter((r) => r.verdict === "FAIL");
  console.log(`\n${rows.length} combos: ${rows.filter((r) => r.verdict === "ok").length} ok, ${rows.filter((r) => r.verdict === "refused").length} refused, ${bad.length} FAIL (safety check)`);
  process.exit(bad.length > 0 ? 1 : 0);
}
