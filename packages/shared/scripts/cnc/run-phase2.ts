/**
 * Phase-2 proof runner: for every geometry report (fixtures + phase1 reports) and material:
 * rules -> CAM -> write .ngc/.spec.json -> re-parse + check -> backplot PNG -> results.md.
 *   bun scripts/cnc/run-phase2.ts [--out DIR] [--reports DIR]...
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { checkPart, DEFAULT_FIT_OFFSETS, generateCamPlan, reportSchema } from "../../src/cnc/index";
import type { GeometryReport, MaterialId } from "../../src/cnc/index";
import { buildCoupons, couponJson } from "../../src/cnc/cam/testCoupon";
import { stressParts } from "../../src/cnc/stress";
import { checkGcode, parseGcode } from "../../src/cnc/verify/gcode";
import type { ProgramSpec } from "../../src/cnc/verify/spec";
import { backplotSvg, svgToPng } from "./backplot";

const args = process.argv.slice(2);
const flag = (name: string): string[] => args.flatMap((a, i) => (a === name ? [args[i + 1] as string] : []));
const OUT = flag("--out")[0] ?? "/workspace/frc-kickoff/.cnc-build/phase2";
const fixtureDir = join(import.meta.dir, "../../src/cnc/fixtures");
const reportDirs = [fixtureDir, ...flag("--reports"), "/workspace/frc-kickoff/.cnc-build/phase1/reports"];

interface Row {
  part: string;
  material: string;
  verdict: string;
  findings: string;
  stock: string;
  programs: string;
  minutes: string;
  minZ: string;
  checker: string;
}
const rows: Row[] = [];
const notes: string[] = [];
const breakdownTables: string[] = [];
const BREAKDOWN_PARTS = new Set(["P305_gearbox_plate", "5090-Elevator-Gearbox-Plate-HolesOnly"]);

function loadReport(path: string): GeometryReport | null {
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  const direct = reportSchema.safeParse(data);
  if (direct.success) return direct.data;
  if (typeof data === "object" && data !== null && "report" in data) {
    const wrapped = reportSchema.safeParse((data as { report: unknown }).report);
    if (wrapped.success) return wrapped.data;
  }
  notes.push(`${path}: not a geometry report (${direct.error.issues[0]?.message ?? "?"})`);
  return null;
}

function materialsFor(r: GeometryReport, isFixture: boolean): MaterialId[] {
  if (r.kind === "tube") return ["al6061_tube"];
  if (r.kind === "plate") return isFixture ? ["al6061", "polycarbonate", "plywood"] : ["al6061"];
  return ["al6061"];
}

function runOne(part: string, report: GeometryReport, material: MaterialId): void {
  const tag = material === "al6061" || material === "al6061_tube" ? part : `${part}__${material}`;
  const check = checkPart(report, material);
  const errs = check.findings.filter((x) => x.severity === "error").length;
  const warns = check.findings.filter((x) => x.severity === "warning").length;
  const row: Row = { part: tag, material, verdict: check.verdict, findings: `${errs}E ${warns}W ${check.findings.length - errs - warns}I`, stock: "-", programs: "-", minutes: "-", minZ: "-", checker: "n/a (no CAM)" };
  rows.push(row);
  if (check.verdict === "cannot_machine") return;
  const plan = generateCamPlan(report, { material, fits: DEFAULT_FIT_OFFSETS, spotSmallHoles: true, jobName: tag.replace(/[^A-Za-z0-9_-]/g, "_") });
  const res = plan.result;
  const camErrs = res.findings.filter((x) => x.severity === "error");
  row.findings += ` | CAM ${camErrs.length}E ${res.findings.filter((x) => x.severity === "warning").length}W`;
  row.stock = res.stock.kind === "sheet" ? `${res.stock.x} x ${res.stock.y} x ${res.stock.z}` : `tube ${report.tube?.length}`;
  if (res.programs.length === 0) {
    // a tube with no features to cut is not a failure: there is simply nothing to machine
    row.checker = camErrs.length === 0 && report.kind === "tube" && (report.tube?.faces.length ?? 0) === 0 ? "n/a (nothing to machine)" : `NO PROGRAM: ${camErrs.map((x) => x.message).join("; ")}`;
    return;
  }
  const dir = join(OUT, "gcode", tag);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "report.json"), JSON.stringify(report));
  mkdirSync(join(OUT, "backplots"), { recursive: true });
  const parts: string[] = [];
  let allPass = true;
  let minutes = 0;
  let minZ = Number.POSITIVE_INFINITY; // program frame: tube programs are zeroed on the tube board, so their Z is above 0
  res.programs.forEach((p, i) => {
    const spec = plan.specs[i] as ProgramSpec;
    writeFileSync(join(dir, p.filename), p.gcode);
    writeFileSync(join(dir, p.filename.replace(/\.ngc$/, ".spec.json")), JSON.stringify(spec));
    const ck = checkGcode(p.gcode, spec);
    if (!ck.pass) {
      allPass = false;
      notes.push(`FAIL ${tag}/${p.filename}:\n${ck.errors.slice(0, 8).map((e) => `  - ${e}`).join("\n")}`);
    }
    minutes += p.stats.minutes;
    minZ = Math.min(minZ, p.stats.minZ);
    parts.push(p.filename);
    const png = svgToPng(backplotSvg(parseGcode(p.gcode), spec, `${tag} / ${p.setup} (${material}) checker ${ck.pass ? "PASS" : "FAIL"}`));
    writeFileSync(join(OUT, "backplots", `${tag}-${p.setup}.png`), png);
  });
  if (BREAKDOWN_PARTS.has(tag) && plan.breakdowns) {
    plan.breakdowns.forEach((bd, i) => {
      const total = Object.values(bd).reduce((a, b) => a + b, 0);
      const lines = Object.entries(bd).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| ${k} | ${v.toFixed(1)} | ${((100 * v) / total).toFixed(0)}% |`);
      breakdownTables.push(`### Time breakdown: ${tag} (${res.programs[i]?.filename})\n\n| kind of move | minutes | share |\n|---|---|---|\n${lines.join("\n")}\n| **total** | **${total.toFixed(1)}** | |\n`);
    });
  }
  row.programs = parts.join(", ");
  row.minutes = minutes.toFixed(1);
  row.minZ = minZ.toFixed(4);
  row.checker = allPass ? "PASS" : "FAIL";
  for (const x of res.findings) notes.push(`${tag}: CAM ${x.severity}: ${x.message}`);
}

for (const dir of reportDirs) {
  if (!existsSync(dir)) continue;
  const isFixture = dir === fixtureDir;
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const report = loadReport(join(dir, f));
    if (!report) continue;
    const part = basename(f, ".json");
    for (const m of materialsFor(report, isFixture)) runOne(part, report, m);
  }
}

// synthetic stress parts (built in code)
for (const sp of stressParts()) runOne(sp.name, sp.report, sp.material);

// test coupons
const couponDir = join(OUT, "coupon");
mkdirSync(couponDir, { recursive: true });
mkdirSync(join(OUT, "backplots"), { recursive: true });
for (const t of [0.25, 0.125]) {
  for (const c of buildCoupons(t)) {
    const p = c.plan.result.programs[0];
    const spec = c.plan.specs[0];
    if (!p || !spec) throw new Error(`coupon ${c.name} produced no program: ${JSON.stringify(c.plan.result.findings)}`);
    const cdir = join(OUT, "gcode", c.name);
    mkdirSync(cdir, { recursive: true });
    writeFileSync(join(cdir, p.filename), p.gcode);
    writeFileSync(join(cdir, p.filename.replace(/\.ngc$/, ".spec.json")), JSON.stringify(spec));
    writeFileSync(join(cdir, "report.json"), JSON.stringify(c.report));
    writeFileSync(join(couponDir, p.filename), p.gcode);
    writeFileSync(join(couponDir, p.filename.replace(/\.ngc$/, ".spec.json")), JSON.stringify(spec));
    writeFileSync(join(couponDir, `${c.name}.json`), JSON.stringify(couponJson(c), null, 1));
    const ck = checkGcode(p.gcode, spec);
    writeFileSync(join(OUT, "backplots", `${c.name}.png`), svgToPng(backplotSvg(parseGcode(p.gcode), spec, `${c.name} (test coupon) checker ${ck.pass ? "PASS" : "FAIL"}`)));
    rows.push({ part: c.name, material: "al6061 coupon", verdict: "-", findings: `${c.plan.result.findings.length} CAM`, stock: `${c.plan.result.stock.x} x ${c.plan.result.stock.y} x ${c.plan.result.stock.z}`, programs: p.filename, minutes: p.stats.minutes.toFixed(1), minZ: p.stats.minZ.toFixed(4), checker: ck.pass ? "PASS" : "FAIL" });
    if (!ck.pass) notes.push(`FAIL ${c.name}:\n${ck.errors.slice(0, 8).map((e) => `  - ${e}`).join("\n")}`);
  }
}

/** "before" table (an older results.md) -> part: [findings, minutes] */
function parseBefore(path: string): Map<string, { findings: string; minutes: string }> {
  const out = new Map<string, { findings: string; minutes: string }>();
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.startsWith("| ") || line.startsWith("| part") || line.startsWith("|---")) continue;
    const c = line.split("|").slice(1, -1).map((x) => x.trim());
    if (c.length < 9) continue;
    const cam = (c[4] ?? "").startsWith("CAM") ? ` ${c[4]}` : "";
    out.set(c[0] as string, { findings: `${c[3]}${cam}`, minutes: c[c.length - 3] as string });
  }
  return out;
}
const beforePath = flag("--before")[0];
let compare = "";
if (beforePath) {
  const before = parseBefore(beforePath);
  const lines = rows.map((r) => {
    const b = before.get(r.part);
    return `| ${r.part} | ${b?.minutes ?? "new"} | ${r.minutes} | ${(b?.findings ?? "new").replace(" | ", " / ")} | ${r.findings.replace(" | ", " / ")} |`;
  });
  compare = `\n## Before / after the fix round\n\nBefore = ${beforePath}. Minutes are the run-time estimate; findings are rules E/W/I then CAM E/W.\n\n| part | minutes before | minutes after | findings before | findings after |\n|---|---|---|---|---|\n${lines.join("\n")}\n`;
}

const header = "| part | material | verdict | findings | stock (in) | programs | minutes | minZ | checker |\n|---|---|---|---|---|---|---|---|---|";
const body = rows.map((r) => `| ${r.part} | ${r.material} | ${r.verdict} | ${r.findings} | ${r.stock} | ${r.programs} | ${r.minutes} | ${r.minZ} | ${r.checker} |`).join("\n");
writeFileSync(join(OUT, "results.md"), `# Phase 2 results\n\nGenerated ${new Date().toISOString().slice(0, 10)} by scripts/cnc/run-phase2.ts\n\n${header}\n${body}\n\n## Time breakdowns\n\n${breakdownTables.join("\n")}\n## Notes\n\n${notes.map((n) => `- ${n}`).join("\n")}\n${compare}`);
console.log(`${header}\n${body}`);
console.log(notes.join("\n"));
const failed = rows.filter((r) => r.checker === "FAIL" || r.checker.startsWith("NO PROGRAM")).length;
process.exit(failed > 0 ? 1 : 0);
