/**
 * Backplot: draws the PARSED G-code (not the generator's own preview) over the part outline,
 * clamp band and stock. Feed moves are coloured by depth, rapids are dashed, tabs are magenta.
 */
import { Resvg } from "@resvg/resvg-js";
import type { Parsed, P3 } from "../../src/cnc/verify/gcode";
import type { ProgramSpec } from "../../src/cnc/verify/spec";

function depthColor(z: number, bottom: number): string {
  // 0 = light cyan (surface) -> 1 = deep red (through)
  const t = Math.max(0, Math.min(1, z / bottom));
  const r = Math.round(40 + 215 * t);
  const g = Math.round(200 - 150 * t);
  const b = Math.round(255 - 215 * t);
  return `rgb(${r},${g},${b})`;
}

export function backplotSvg(parsed: Parsed, spec: ProgramSpec, title: string): string {
  const W = 1400;
  const margin = 40;
  const top = 70;
  const scale = (W - 2 * margin) / spec.stock.x;
  const H = Math.round(spec.stock.y * scale + top + margin + 30);
  const X = (x: number): number => margin + x * scale;
  const Y = (y: number): number => top + (spec.stock.y - y) * scale;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#14181f"/>`);
  out.push(`<text x="${margin}" y="30" fill="#e6edf3" font-family="DejaVu Sans, sans-serif" font-size="20">${esc(title)}</text>`);
  out.push(`<text x="${margin}" y="52" fill="#8b949e" font-family="DejaVu Sans, sans-serif" font-size="13">stock ${spec.stock.x} x ${spec.stock.y} in, thickness ${spec.thickness}, through z ${spec.throughBottom}${spec.band !== null ? `, clamp band ${spec.band}` : ""}; grey dashed = rapids, cyan to red = depth, magenta = tab height</text>`);
  // stock
  out.push(`<rect x="${X(0)}" y="${Y(spec.stock.y)}" width="${spec.stock.x * scale}" height="${spec.stock.y * scale}" fill="#222a35" stroke="#58a6ff" stroke-width="1.5"/>`);
  if (spec.band !== null) {
    const b = spec.band;
    const bandPath = `M${X(0)},${Y(spec.stock.y)} h${spec.stock.x * scale} v${spec.stock.y * scale} h${-spec.stock.x * scale} z M${X(b)},${Y(spec.stock.y - b)} v${(spec.stock.y - 2 * b) * scale} h${(spec.stock.x - 2 * b) * scale} v${-(spec.stock.y - 2 * b) * scale} z`;
    out.push(`<path d="${bandPath}" fill="#8b3a3a" fill-opacity="0.45" fill-rule="evenodd"/>`);
  }
  // part: outline fill, features as holes
  const ring = (pts: [number, number][]): string => `M${pts.map(([x, y]) => `${X(x).toFixed(1)},${Y(y).toFixed(1)}`).join(" L")} Z`;
  const outlinePath = ring(spec.outline as [number, number][]);
  const regionPaths = spec.regions.filter((g) => g.id !== "outline").map((g) => ring(g.polygon as [number, number][]));
  out.push(`<path d="${outlinePath} ${regionPaths.join(" ")}" fill="#3b4656" fill-opacity="0.65" fill-rule="evenodd" stroke="#f0f6fc" stroke-width="1.2"/>`);
  // rapids
  for (const s of parsed.segs) {
    if (s.kind !== "rapid") continue;
    const [a, b] = s.pts as [P3, P3];
    if (!Number.isFinite(a[2]) || !Number.isFinite(b[2])) continue;
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) continue;
    out.push(`<line x1="${X(a[0]).toFixed(1)}" y1="${Y(a[1]).toFixed(1)}" x2="${X(b[0]).toFixed(1)}" y2="${Y(b[1]).toFixed(1)}" stroke="#8b949e" stroke-width="0.8" stroke-dasharray="5,4"/>`);
  }
  // feeds: bucket by depth (24 steps), shallow first so deep cuts are drawn on top; tabs last
  const bottom = spec.throughBottom;
  const STEPS = 24;
  const buckets: string[][] = Array.from({ length: STEPS + 1 }, () => []);
  const tabs: string[] = [];
  for (const s of parsed.segs) {
    if (s.kind !== "feed") continue;
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i] as P3;
      const b = s.pts[i + 1] as P3;
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) continue;
      const d = `M${X(a[0]).toFixed(1)},${Y(a[1]).toFixed(1)}L${X(b[0]).toFixed(1)},${Y(b[1]).toFixed(1)}`;
      const isTab = spec.tabTop !== null && Math.abs(a[2] - b[2]) < 1e-6 && Math.abs(a[2] - spec.tabTop) < 0.0015;
      if (isTab) tabs.push(d);
      else {
        const t = Math.max(0, Math.min(1, (a[2] + b[2]) / 2 / bottom));
        (buckets[Math.round(t * STEPS)] as string[]).push(d);
      }
    }
  }
  buckets.forEach((ds, k) => {
    if (ds.length > 0) out.push(`<path d="${ds.join("")}" stroke="${depthColor((k / STEPS) * bottom, bottom)}" stroke-width="1.1" fill="none" stroke-linecap="round"/>`);
  });
  if (tabs.length > 0) out.push(`<path d="${tabs.join("")}" stroke="#ff3df2" stroke-width="3" fill="none" stroke-linecap="round"/>`);
  // origin marker
  out.push(`<circle cx="${X(0)}" cy="${Y(0)}" r="5" fill="#3fb950"/><text x="${X(0) + 8}" y="${Y(0) - 6}" fill="#3fb950" font-family="DejaVu Sans, sans-serif" font-size="12">zero</text>`);
  out.push("</svg>");
  return out.join("\n");
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
}

export function svgToPng(svg: string): Uint8Array {
  return new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: true } }).render().asPng();
}
