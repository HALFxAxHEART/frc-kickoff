import { drawConcept, unionBounds, type Concept, type Drawn, type Limits, type Pose, type Shape } from "./sketch";
import type { Pt } from "./intake-arm";

/** Flat drawing shared by the SVG and DXF exports: named layers of shapes and labels, in inches, y up. */
export interface Layer {
  name: string;
  color: number;
  stroke: string;
  dashed?: boolean;
  shapes: Shape[];
  points: Pt[];
  /** height (inches) and angle (degrees) are only used by the DXF export */
  texts: { at: Pt; text: string; height?: number; angle?: number }[];
}

export type SketchView = "side" | "top";

/** DXF layer names: letters, digits, _ and - only. */
export const layerName = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 28) || "BLOCK";

const line = (ax: number, ay: number, bx: number, by: number): Shape => ({ kind: "line", a: { x: ax, y: ay }, b: { x: bx, y: by } });

function dimension(layer: Layer, a: Pt, b: Pt, label?: string) {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 0.05) return;
  const nx = (-(b.y - a.y) / len) * 0.8;
  const ny = ((b.x - a.x) / len) * 0.8;
  layer.shapes.push(line(a.x, a.y, b.x, b.y), line(a.x - nx, a.y - ny, a.x + nx, a.y + ny), line(b.x - nx, b.y - ny, b.x + nx, b.y + ny));
  layer.texts.push({ at: { x: (a.x + b.x) / 2 + nx, y: (a.y + b.y) / 2 + ny }, text: label ?? `${Number(len.toFixed(2))}` });
}

function mechanismLayers(drawn: Drawn[], map: (d: Drawn) => { solid: Shape[]; guide: Shape[]; pivots: Pt[] }): Layer[] {
  const layers: Layer[] = [];
  const used = new Set<string>(["FRAME", "LIMITS", "PIVOTS", "DIMENSIONS", "CG"]);
  const palette = [
    { color: 5, stroke: "#236ac4" },
    { color: 3, stroke: "#199e70" },
    { color: 30, stroke: "#d95926" },
    { color: 6, stroke: "#7a3fb5" },
    { color: 4, stroke: "#0f8b99" },
    { color: 40, stroke: "#b07800" },
  ];
  drawn
    .filter((d) => d.type !== "frame")
    .forEach((d, i) => {
      let name = layerName(d.name);
      for (let n = 2; used.has(name); n++) name = `${layerName(d.name)}_${n}`;
      used.add(name);
      const look = palette[i % palette.length]!;
      const g = map(d);
      layers.push({ name, ...look, shapes: g.solid, points: [], texts: [] });
      if (g.guide.length) layers.push({ name: `${name}_RANGE`, ...look, dashed: true, shapes: g.guide, points: [], texts: [] });
    });
  return layers;
}

export function sketchLayers(concept: Concept, limits: Limits, pose: Pose, view: SketchView): Layer[] {
  const drawn = drawConcept(concept, pose);
  const frameDrawn = drawn[0]!;
  const f = concept.frame;
  const half = f.lengthIn / 2;
  const halfW = f.widthIn / 2;
  const frame: Layer = { name: "FRAME", color: 7, stroke: "#222222", shapes: [], points: [], texts: [] };
  const rules: Layer = { name: "LIMITS", color: 1, stroke: "#c02f2f", dashed: true, shapes: [], points: [], texts: [] };
  const pivots: Layer = { name: "PIVOTS", color: 2, stroke: "#000000", shapes: [], points: [], texts: [] };
  const dims: Layer = { name: "DIMENSIONS", color: 8, stroke: "#777777", shapes: [], points: [], texts: [] };
  const ext = half + limits.maxExtensionIn;

  if (view === "side") {
    frame.shapes.push(...frameDrawn.solid, ...frameDrawn.guide);
    const robot = drawn.slice(1).filter((d) => d.type !== "field" && d.type !== "piece");
    const all = unionBounds([...frameDrawn.solid, ...robot.flatMap((d) => d.solid)])!;
    const reachX = Math.max(ext + 4, all.x1 + 2, -all.x0 + 2);
    rules.shapes.push(line(-reachX, limits.maxHeightIn, reachX, limits.maxHeightIn), line(ext, 0, ext, limits.maxHeightIn), line(-ext, 0, -ext, limits.maxHeightIn), line(-reachX, 0, reachX, 0));
    rules.texts.push({ at: { x: -reachX, y: limits.maxHeightIn + 0.6 }, text: `max height ${limits.maxHeightIn}` }, { at: { x: ext + 0.5, y: limits.maxHeightIn - 2 }, text: `ext ${limits.maxExtensionIn}` });
    for (const d of drawn) {
      for (const p of d.pivots) {
        pivots.points.push(p);
        pivots.shapes.push({ kind: "circle", c: p, r: 0.25 });
        pivots.texts.push({ at: { x: p.x + 0.5, y: p.y + 0.5 }, text: `${d.name} (${p.x.toFixed(1)}, ${p.y.toFixed(1)})` });
      }
    }
    dimension(dims, { x: -half, y: -3 }, { x: half, y: -3 }, `frame ${f.lengthIn}`);
    dimension(dims, { x: -reachX - 1, y: 0 }, { x: -reachX - 1, y: all.y1 }, `height ${all.y1.toFixed(1)}`);
    if (all.x1 > half + 0.05) dimension(dims, { x: half, y: -6 }, { x: all.x1, y: -6 }, `+${(all.x1 - half).toFixed(1)} front`);
    if (all.x0 < -half - 0.05) dimension(dims, { x: all.x0, y: -6 }, { x: -half, y: -6 }, `+${(-half - all.x0).toFixed(1)} back`);
    for (const b of concept.blocks) {
      const d = drawn.find((x) => x.id === b.id);
      const p = d?.pivots[0];
      if (b.type === "arm" && p) {
        const tip = d.solid[0]?.kind === "poly" ? { x: (d.solid[0].pts[1]!.x + d.solid[0].pts[2]!.x) / 2, y: (d.solid[0].pts[1]!.y + d.solid[0].pts[2]!.y) / 2 } : null;
        if (tip) dimension(dims, p, tip, `${b.name} ${b.lengthIn}`);
        dimension(dims, { x: p.x, y: 0 }, p);
      }
      if (b.type === "shooter" && p) dimension(dims, { x: p.x, y: 0 }, p);
    }
    return [frame, rules, ...mechanismLayers(drawn, (d) => d), pivots, dims];
  }

  const box = (x0: number, x1: number, y0: number, y1: number): Shape => ({ kind: "poly", pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
  frame.shapes.push(box(-half, half, -halfW, halfW), box(-half - f.bumperIn, half + f.bumperIn, -halfW - f.bumperIn, halfW + f.bumperIn));
  const wx = half - f.wheelInsetIn;
  const wy = halfW - f.wheelInsetIn;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) frame.shapes.push(box(sx * wx - f.wheelDiaIn / 2, sx * wx + f.wheelDiaIn / 2, sy * wy - 0.75, sy * wy + 0.75));
  rules.shapes.push(box(-ext, ext, -halfW - limits.maxExtensionIn, halfW + limits.maxExtensionIn));
  dimension(dims, { x: -half, y: -halfW - f.bumperIn - 3 }, { x: half, y: -halfW - f.bumperIn - 3 }, `length ${f.lengthIn}`);
  dimension(dims, { x: -half - f.bumperIn - 3, y: -halfW }, { x: -half - f.bumperIn - 3, y: halfW }, `width ${f.widthIn}`);
  const top = mechanismLayers(drawn, (d) => {
    const b = concept.blocks.find((x) => x.id === d.id)!;
    const along = unionBounds(d.solid);
    return { solid: along ? [box(along.x0, along.x1, b.z - b.widthIn / 2, b.z + b.widthIn / 2)] : [], guide: [], pivots: [] };
  });
  return [frame, rules, ...top, dims];
}

export function layerBounds(layers: Layer[]) {
  const b = unionBounds(layers.flatMap((l) => l.shapes.concat(l.texts.map((t): Shape => ({ kind: "line", a: t.at, b: t.at })))))!;
  // room for labels, which reach past the point they are placed at
  return { x0: b.x0 - 8, x1: b.x1 + 8, y0: b.y0 - 3, y1: b.y1 + 3 };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Standalone SVG, 1 unit = 1 inch, so it prints or imports at full size. */
export function toSvg(layers: Layer[], title: string): string {
  const b = layerBounds(layers);
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  const n = (v: number) => Number(v.toFixed(4));
  const X = (x: number) => n(x - b.x0);
  const Y = (y: number) => n(b.y1 - y);
  const shape = (s: Shape): string => {
    if (s.kind === "poly") return `<polygon points="${s.pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(" ")}"/>`;
    if (s.kind === "line") return `<line x1="${X(s.a.x)}" y1="${Y(s.a.y)}" x2="${X(s.b.x)}" y2="${Y(s.b.y)}"/>`;
    if (s.kind === "circle") return `<circle cx="${X(s.c.x)}" cy="${Y(s.c.y)}" r="${n(s.r)}"/>`;
    const p = (a: number) => `${X(s.c.x + s.r * Math.cos((a * Math.PI) / 180))} ${Y(s.c.y + s.r * Math.sin((a * Math.PI) / 180))}`;
    const span = s.a1 - s.a0;
    if (span >= 360) return `<circle cx="${X(s.c.x)}" cy="${Y(s.c.y)}" r="${n(s.r)}"/>`;
    return `<path d="M ${p(s.a0)} A ${n(s.r)} ${n(s.r)} 0 ${span > 180 ? 1 : 0} 0 ${p(s.a1)}"/>`;
  };
  const groups = layers
    .map(
      (l) =>
        `<g id="${l.name}" fill="none" stroke="${l.stroke}" stroke-width="0.12"${l.dashed ? ' stroke-dasharray="0.8 0.5"' : ""}>${l.shapes.map(shape).join("")}${l.texts
          .map((t) => `<text x="${X(t.at.x)}" y="${Y(t.at.y)}" font-size="1.1" font-family="sans-serif" fill="${l.stroke}" stroke="none">${esc(t.text)}</text>`)
          .join("")}</g>`,
    )
    .join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}in" height="${n(h)}in" viewBox="0 0 ${n(w)} ${n(h)}">\n<title>${esc(title)}</title>\n<rect width="100%" height="100%" fill="#ffffff"/>\n${groups}\n</svg>\n`;
}

/** ASCII DXF (R12 entities: LINE, CIRCLE, ARC, POINT, TEXT), units inches, 1:1. */
export function toDxf(layers: Layer[]): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => out.push(String(code), typeof value === "number" ? String(Number(value.toFixed(5))) : value);
  const section = (name: string) => {
    g(0, "SECTION");
    g(2, name);
  };
  section("HEADER");
  g(9, "$ACADVER");
  g(1, "AC1009");
  g(9, "$INSUNITS");
  g(70, 1); // inches
  g(9, "$MEASUREMENT");
  g(70, 0); // imperial
  g(0, "ENDSEC");
  section("TABLES");
  g(0, "TABLE");
  g(2, "LAYER");
  g(70, layers.length);
  for (const l of layers) {
    g(0, "LAYER");
    g(2, l.name);
    g(70, 0);
    g(62, l.color);
    g(6, "CONTINUOUS");
  }
  g(0, "ENDTAB");
  g(0, "ENDSEC");
  section("ENTITIES");
  for (const l of layers) {
    const start = (type: string) => {
      g(0, type);
      g(8, l.name);
    };
    const ln = (a: Pt, b: Pt) => {
      start("LINE");
      g(10, a.x);
      g(20, a.y);
      g(30, 0);
      g(11, b.x);
      g(21, b.y);
      g(31, 0);
    };
    for (const s of l.shapes) {
      if (s.kind === "line") ln(s.a, s.b);
      else if (s.kind === "poly") s.pts.forEach((p, i) => ln(p, s.pts[(i + 1) % s.pts.length]!));
      else {
        const full = s.kind === "circle" || s.a1 - s.a0 >= 360;
        start(full ? "CIRCLE" : "ARC");
        g(10, s.c.x);
        g(20, s.c.y);
        g(30, 0);
        g(40, s.r);
        if (!full && s.kind === "arc") {
          g(50, ((s.a0 % 360) + 360) % 360);
          g(51, ((s.a1 % 360) + 360) % 360);
        }
      }
    }
    for (const p of l.points) {
      start("POINT");
      g(10, p.x);
      g(20, p.y);
      g(30, 0);
    }
    for (const t of l.texts) {
      start("TEXT");
      g(10, t.at.x);
      g(20, t.at.y);
      g(30, 0);
      g(40, t.height ?? 1);
      if (t.angle) g(50, t.angle);
      // DXF text is one line of plain ASCII
      g(1, t.text.replace(/[^\x20-\x7e]/g, "?"));
    }
  }
  g(0, "ENDSEC");
  g(0, "EOF");
  return `${out.join("\n")}\n`;
}
