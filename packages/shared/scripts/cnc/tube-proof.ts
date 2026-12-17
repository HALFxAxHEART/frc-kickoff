/** Phase 6 tube proof: unfolded 4-face strips for a 2x1 x 30 in tube, every pattern, offsets 1 and 2 in, clamp gaps shaded.
 * Usage: bun scripts/cnc/tube-proof.ts <outDir> */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Resvg } from "@resvg/resvg-js";
import type { Loop, Segment } from "../../src/cnc/report";
import { buildTube, defaultTubeSpec } from "../../src/cnc/lighten";
import type { TubePattern } from "../../src/cnc/lighten";

const out = process.argv[2] ?? "/tmp/tube-proof";
mkdirSync(out, { recursive: true });
const f = (n: number): string => n.toFixed(4);
const path = (l: Loop, dy: number): string => {
  let d = `M${f(l.segments[0]!.a[0])},${f(dy - l.segments[0]!.a[1])}`;
  for (const s of l.segments as Segment[]) {
    if (s.kind === "line") d += `L${f(s.b[0])},${f(dy - s.b[1])}`;
    else {
      const r = Math.hypot(s.a[0] - s.center[0], s.a[1] - s.center[1]);
      const a0 = Math.atan2(s.a[1] - s.center[1], s.a[0] - s.center[0]);
      const a1 = Math.atan2(s.b[1] - s.center[1], s.b[0] - s.center[0]);
      let sw = s.ccw ? a1 - a0 : a0 - a1;
      while (sw < 0) sw += 2 * Math.PI;
      // y is flipped (dy - y), so the sweep direction flips
      d += `A${f(r)},${f(r)} 0 ${sw > Math.PI ? 1 : 0} ${s.ccw ? 0 : 1} ${f(s.b[0])},${f(dy - s.b[1])}`;
    }
  }
  return d + "Z";
};

const patterns: [string, TubePattern][] = [
  ["grid", { kind: "grid_holes", diameter: 0.201, rows: 3, every: 1 }],
  ["circles", { kind: "circles", diameter: 1, pitch: 1.5 }],
  ["slots", { kind: "slots", width: 0.5, length: 2, pitch: 2.6 }],
  ["triangles", { kind: "triangles", rib: 0.2, fillet: 0.125, pitch: 1.5 }],
];
const rows: string[] = ["| pattern | offset | features | % saved | min web | ms | errors |", "|---|---|---|---|---|---|---|"];
for (const [name, pattern] of patterns) {
  for (const off of [1, 2]) {
    const base = defaultTubeSpec("2x1", 30);
    const spec = { ...base, faces: base.faces.filter((fc) => name === "grid" || fc.face === "top" || fc.face === "bottom").map((fc) => ({ ...fc, pattern: name === "grid" && fc.face !== "top" && fc.face !== "bottom" ? { ...pattern, rows: 1 } : pattern, startOffset: off, endOffset: off })) } as typeof base;
    const t0 = performance.now();
    const res = buildTube(spec);
    const ms = performance.now() - t0;
    const parts: string[] = [];
    let y = 0;
    const L = spec.length;
    for (const face of ["top", "front", "bottom", "back"] as const) {
      const fw = face === "top" || face === "bottom" ? spec.width : spec.height;
      parts.push(`<rect x="0" y="${y}" width="${L}" height="${fw}" fill="#8a96a3" stroke="#fff" stroke-width="0.02"/>`);
      for (const [g0, g1] of res.clampGaps) parts.push(`<rect x="${g0}" y="${y}" width="${g1 - g0}" height="${fw}" fill="#c33" fill-opacity="0.3"/>`);
      parts.push(`<rect x="0" y="${y}" width="0.5" height="${fw}" fill="#000" fill-opacity="0.35"/><rect x="${L - 1}" y="${y}" width="1" height="${fw}" fill="#000" fill-opacity="0.35"/>`);
      const ff = res.faces.find((q) => q.face === face);
      for (const h of ff?.holes ?? []) parts.push(`<circle cx="${h.center[0]}" cy="${y + fw - h.center[1]}" r="${h.diameter / 2}" fill="#101418"/>`);
      for (const l of ff?.loops ?? []) parts.push(`<path d="${path(l, y + fw)}" fill="#101418"/>`);
      parts.push(`<text x="0.15" y="${y + 0.28}" font-size="0.22" fill="#fff" font-family="sans-serif">${face} (y=0 at the bottom edge)</text>`);
      y += fw + 0.3;
    }
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-0.3 -0.3 ${L + 0.6} ${y + 0.3}" width="1500" height="${Math.round((1500 * (y + 0.3)) / (L + 0.6))}"><rect x="-0.3" y="-0.3" width="${L + 0.6}" height="${y + 0.6}" fill="#101418"/>${parts.join("")}</svg>`;
    writeFileSync(join(out, `tube-2x1-L30-${name}-off${off}.png`), new Resvg(svg).render().asPng());
    const e = res.issues.filter((i) => i.severity === "error").map((i) => i.code).join(",") || "-";
    rows.push(`| ${name} | ${off} | ${res.stats.pocketCount} | ${res.stats.percentSaved.toFixed(1)} | ${res.stats.minRib?.toFixed(3) ?? "-"} | ${ms.toFixed(1)} | ${e} |`);
  }
}
writeFileSync(join(out, "table.md"), rows.join("\n"));
console.log(rows.join("\n"));
