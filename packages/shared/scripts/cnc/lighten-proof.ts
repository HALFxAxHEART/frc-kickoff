/**
 * Phase 6 generator proof: runs every plate pattern on the real (private, uncommitted) reports and writes SVG + PNG
 * pictures, a table with numbers and timings. Usage: bun scripts/cnc/lighten-proof.ts <outDir> [reportsDir]
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { reportSchema } from "../../src/cnc/report";
import type { Loop, Segment } from "../../src/cnc/report";
import { autoLayout, buildPlatePockets, defaultPlateParams, lightenSourceFromReport } from "../../src/cnc/lighten";
import type { LightenSource, PlatePattern, PlateLayout } from "../../src/cnc/lighten";
import { loopPoly } from "../../src/cnc/lighten/geo";
import { polyLoopDeviation, loopArcRadii } from "../../src/cnc/lighten/arcs";
import { mkPlate } from "../../src/cnc/lighten/testPlates";

const out = process.argv[2] ?? "/tmp/lighten-proof";
const dir = process.argv[3] ?? "/workspace/frc-kickoff/.cnc-build/phase1/out/real";
mkdirSync(out, { recursive: true });

const path = (l: Loop): string => {
  const f = (n: number): string => n.toFixed(4);
  let d = `M${f(l.segments[0]!.a[0])},${f(-l.segments[0]!.a[1])}`;
  for (const s of l.segments as Segment[]) {
    if (s.kind === "line") d += `L${f(s.b[0])},${f(-s.b[1])}`;
    else {
      const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
      let sw = s.ccw ? a1 - a0 : a0 - a1;
      while (sw < 0) sw += 2 * Math.PI;
      d += `A${f(r)},${f(r)} 0 ${sw > Math.PI ? 1 : 0} ${s.ccw ? 0 : 1} ${f(s.b[0])},${f(-s.b[1])}`;
    }
  }
  return d + "Z";
};

function svgFor(src: LightenSource, res: ReturnType<typeof buildPlatePockets>, layout: PlateLayout, title: string): string {
  const b = src.outline.bbox;
  const pad = 0.5;
  const w = b[2] - b[0] + 2 * pad;
  const h = b[3] - b[1] + 2 * pad;
  const parts: string[] = [];
  parts.push(`<rect x="${b[0] - pad}" y="${-b[3] - pad}" width="${w}" height="${h}" fill="#101418"/>`);
  parts.push(`<path d="${path(src.outline)}" fill="#8a96a3" stroke="#fff" stroke-width="0.02"/>`);
  for (const l of res.allowed) parts.push(`<path d="${path(l)}" fill="none" stroke="#3ad" stroke-width="0.012" stroke-dasharray="0.05 0.05"/>`);
  for (const c of [...src.cutouts, ...src.pockets]) parts.push(`<path d="${path(c)}" fill="#101418" stroke="#fff" stroke-width="0.01"/>`);
  for (const hh of src.holes) parts.push(`<circle cx="${hh.center[0]}" cy="${-hh.center[1]}" r="${hh.diameter / 2}" fill="#101418" stroke="#fff" stroke-width="0.01"/>`);
  for (const p of res.pockets) parts.push(`<path d="${path(p)}" fill="#101418" stroke="#f90" stroke-width="0.012"/>`);
  if (layout.kind === "ribs") {
    const at = new Map(layout.graph.nodes.map((n) => [n.id, n.at] as const));
    for (const e of layout.graph.ribs) {
      const a = at.get(e.a)!;
      const c = at.get(e.b)!;
      parts.push(`<line x1="${a[0]}" y1="${-a[1]}" x2="${c[0]}" y2="${-c[1]}" stroke="#0f0" stroke-width="0.01"/>`);
    }
    for (const n of layout.graph.nodes) parts.push(`<circle cx="${n.at[0]}" cy="${-n.at[1]}" r="0.025" fill="#0f0"/>`);
  }
  parts.push(`<text x="${b[0]}" y="${-b[3] - 0.1}" font-size="0.22" fill="#fff" font-family="sans-serif">${title}</text>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b[0] - pad} ${-b[3] - pad} ${w} ${h}" width="${Math.min(1400, Math.round(w * 90))}" height="${Math.round(Math.min(1400, Math.round(w * 90)) * h / w)}">${parts.join("")}</svg>`;
}

const plates: [string, LightenSource][] = [];
for (const name of ["5090-Elevator-Gearbox-Plate-HolesOnly", "P305_gearbox_plate", "am-4159-quad-gusset", "wcp-1061-90deg-gusset"]) {
  const f = join(dir, name, "report.json");
  if (!existsSync(f)) continue;
  const rep = reportSchema.parse(JSON.parse(readFileSync(f, "utf8")));
  const s = lightenSourceFromReport({ id: name, name, material: "al6061" }, rep);
  if ("error" in s) throw new Error(`${name}: ${s.error}`);
  plates.push([name, s]);
}
plates.push(["bearing-plate", mkPlate("bearing")]);
plates.push(["grid-plate-12x12", mkPlate("grid40")]);

const pats: PlatePattern[] = ["truss", "isogrid", "hex", "radial", "circles", "slots"];
const rows: string[] = ["| plate | pattern | pockets | % saved | min rib | min border | min boss | build ms | layout ms | errors | warnings |", "|---|---|---|---|---|---|---|---|---|---|---|"];
let worstDev = 0;
let minCorner = Infinity;
for (const [name, src] of plates) {
  for (const pat of pats) {
    const params = defaultPlateParams(src, pat);
    const t0 = performance.now();
    const layout = autoLayout(src, params);
    const t1 = performance.now();
    const res = buildPlatePockets(src, params, layout);
    const t2 = performance.now();
    for (const l of res.pockets) {
      worstDev = Math.max(worstDev, polyLoopDeviation(loopPoly(l, 1e-5), l));
      for (const r of loopArcRadii(l)) minCorner = Math.min(minCorner, r);
    }
    const f = (x: number | null): string => (x === null ? "-" : x.toFixed(3));
    rows.push(`| ${name} | ${pat} | ${res.stats.pocketCount} | ${res.stats.percentSaved.toFixed(1)} | ${f(res.stats.minRib)} | ${f(res.stats.minBorder)} | ${f(res.stats.minBoss)} | ${(t2 - t1).toFixed(0)} | ${(t1 - t0).toFixed(0)} | ${res.issues.filter((i) => i.severity === "error").map((i) => i.code).join(",") || "-"} | ${res.issues.filter((i) => i.severity === "warning").map((i) => i.code).join(",") || "-"} |`);
    const svg = svgFor(src, res, layout, `${name} ${pat}`);
    writeFileSync(join(out, `${name}-${pat}.svg`), svg);
    writeFileSync(join(out, `${name}-${pat}.png`), new Resvg(svg, { background: "#101418" }).render().asPng());
  }
}
rows.push("", `Arc fit: worst deviation polyline (1e-5 tessellation of the ARC loop) vs. arc loop is not the right check here; see the test for the real numbers. worstDev(loop vs own tessellation)=${worstDev.toExponential(2)}, smallest arc radius = ${minCorner.toFixed(4)}`);
writeFileSync(join(out, "table.md"), rows.join("\n"));
console.log(rows.join("\n"));
