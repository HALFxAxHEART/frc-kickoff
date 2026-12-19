/**
 * Text for plates and tube faces (phase 7). Pure, deterministic; browser and server.
 *
 * The outlines come from Passion One Black (SIL OFL 1.1, vendored in fonts/) parsed with opentype.js. It is the heaviest
 * OFL face that was measured (strokes 0.237 x letter height; the stencil faces tried, Allerta / Stardos / Sirin / Saira /
 * Black Ops, have strokes of 0.06-0.13 x height and stencil bridges of only 0.02-0.06 x height, which would need letters
 * over 2.4 in tall to keep a 0.14 in rib). Two modes:
 *  - "engraved": the letters are a blind pocket `depth` deep (default 0.02 in), cleared with the 1/8 in bit. Needs every
 *    stroke at least TEXT_MIN.engravedStroke wide, so the bit can follow it. Counters (the inside of an O) stay as islands.
 *  - "through": the letters are cut all the way through, so they are lightening: the gaps between letters are opened to
 *    LIGHTEN_MIN.rib (letter spacing is added), the corners are LIGHTEN_MIN.fillet, and every counter is tied to the plate
 *    by a rib-wide bridge (a stencil), so nothing drops out. Counts as lightening for the border and boss rules.
 * Minimum letter heights (cap height) per mode are TEXT_MIN.engravedHeight / throughHeight, found by test (text.test.ts).
 */
import opentype from "opentype.js";
import type { Loop, Point2 } from "../report";
import { polyToLoop, sampleLoop } from "./arcs";
import { fontBase64, DEFAULT_FONT } from "./fonts";
import { TEXT_MIN_TABLE, TEXT_RULE_MIN } from "./textMinTable";
import type { FontId } from "./fonts";
import { LIGHTEN_MIN } from "./contract";
import type { TextItem } from "./contract";
import { difference, offset, signedArea, strokes, union } from "./geo";
import type { Poly, Pt } from "./geo";

export const TEXT_MIN = {
  /** narrowest stroke the 1/8 in bit can follow with a little room (the bit is 0.125) */
  engravedStroke: 0.13,
  /** corner radius of the 1/8 in bit */
  engravedFillet: 0.0625,
} as const;

/** Characters the vendored font covers (checked at build time against the font's own glyphs). */
export const TEXT_CHARS = /^[A-Za-z0-9 .,:;!?+\-/#&()_'=*%@]*$/;

const parsedFonts = new Map<FontId, opentype.Font>();
/** The team's own brand font (server only, from the data volume), when one was loaded and passed the checks. */
let brandReal: opentype.Font | null = null;
let brandRevision = 0;

function decode(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

/** The parsed font for an id (undefined = the default font). "brand" is the team's real font when one was installed. */
function font(id: FontId = DEFAULT_FONT): opentype.Font {
  if (id === "brand" && brandReal) return brandReal;
  const hit = parsedFonts.get(id);
  if (hit) return hit;
  const f = opentype.parse(decode(fontBase64(id)));
  parsedFonts.set(id, f);
  return f;
}

/** Test hook: measure another font in place of the default one (null = back to the vendored one). Not used in the app. */
export function useFontBytes(bytes: ArrayBuffer | null): void {
  if (bytes) parsedFonts.set(DEFAULT_FONT, opentype.parse(bytes));
  else parsedFonts.delete(DEFAULT_FONT);
}

const BRAND_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Server only: use the team's real brand font (data volume, never in git) for the "brand" entry instead of the lookalike.
 * The bytes are untrusted, so everything is checked and nothing throws: a bad file is refused with a reason and the
 * lookalike stays in use.
 */
export function setBrandFont(bytes: ArrayBuffer | Uint8Array): { ok: true } | { ok: false; error: string } {
  try {
    const buf = bytes instanceof Uint8Array ? bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) : bytes;
    if (buf.byteLength < 1000 || buf.byteLength > BRAND_MAX_BYTES) return { ok: false, error: `the file is ${buf.byteLength} bytes (accepted: 1000 to ${BRAND_MAX_BYTES})` };
    const f = opentype.parse(buf as ArrayBuffer);
    if (!(f.unitsPerEm >= 16 && f.unitsPerEm <= 16384)) return { ok: false, error: "the font's units per em is not sane" };
    if (f.numGlyphs > 20000) return { ok: false, error: "the font has too many glyphs" };
    for (const ch of "A0") if (f.charToGlyphIndex(ch) === 0) return { ok: false, error: `the font has no "${ch}"` };
    const test = f.getPath("5090 A", 0, 0, 100).commands.length;
    if (test < 10) return { ok: false, error: "the font draws nothing for the test text" };
    brandReal = f;
    brandRevision++;
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Go back to the lookalike. */
export function clearBrandFont(): void {
  brandReal = null;
  brandRevision++;
}

/** True when the brand entry is the team's real font (so the lookalike's measured limits are only a floor). */
export const brandFontIsReal = (): boolean => brandReal !== null;

const CURVE_STEPS = 16;

/** Raw outline rings of the string at cap height `height`, left end at x = 0, baseline y = 0, y up. */
function rings(text: string, height: number, spacingEm = 0, fontId?: FontId): Poly[] {
  const f = font(fontId);
  const cap = (f.tables.os2 as { sCapHeight?: number } | undefined)?.sCapHeight ?? f.ascender * 0.7;
  const size = (height * f.unitsPerEm) / cap;
  const path = f.getPath(text, 0, 0, size, { kerning: true, letterSpacing: spacingEm });
  const out: Poly[] = [];
  let cur: Pt[] = [];
  let pen: Pt = [0, 0];
  const flush = (): void => {
    if (cur.length >= 3) out.push(cur);
    cur = [];
  };
  for (const c of path.commands) {
    if (c.type === "M") {
      flush();
      pen = [c.x, -c.y];
      cur.push(pen);
    } else if (c.type === "L") {
      pen = [c.x, -c.y];
      cur.push(pen);
    } else if (c.type === "Q") {
      const p0 = pen;
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        cur.push([u * u * p0[0] + 2 * u * t * c.x1 + t * t * c.x, u * u * p0[1] + 2 * u * t * -c.y1 + t * t * -c.y]);
      }
      pen = [c.x, -c.y];
    } else if (c.type === "C") {
      const p0 = pen;
      for (let i = 1; i <= CURVE_STEPS; i++) {
        const t = i / CURVE_STEPS;
        const u = 1 - t;
        cur.push([
          u * u * u * p0[0] + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * p0[1] + 3 * u * u * t * -c.y1 + 3 * u * t * t * -c.y2 + t * t * t * -c.y,
        ]);
      }
      pen = [c.x, -c.y];
    } else {
      flush();
    }
  }
  flush();
  return out;
}

const bbox = (polys: Poly[]): [number, number, number, number] => {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
};

/** Does the string only use characters the font has? Returns the first one it lacks. */
export function missingGlyph(text: string, fontId?: FontId): string | null {
  const f = font(fontId);
  for (const ch of text) if (ch !== " " && f.charToGlyphIndex(ch) === 0) return ch;
  return null;
}

/**
 * The text as polygons (outer rings CCW, counters CW), centred on `at` after turning `angleDeg`.
 * Even-odd nesting decides which rings are counters, so the font's own winding does not matter.
 */
export function textPolys(item: Pick<TextItem, "text" | "height" | "at" | "angleDeg" | "font">, spacingEm = 0): Poly[] {
  const raw = rings(item.text, item.height, spacingEm, item.font);
  if (raw.length === 0) return [];
  const [x0, y0, x1, y1] = bbox(raw);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const a = (item.angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const placed = raw.map((r) => r.map(([x, y]): Pt => [c * (x - cx) - s * (y - cy) + item.at[0], s * (x - cx) + c * (y - cy) + item.at[1]]));
  // nesting depth by containment of one vertex
  const area = placed.map((p) => Math.abs(signedArea(p)));
  const inside = (pt: Pt, ring: Poly): boolean => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a1 = ring[i] as Pt;
      const b1 = ring[j] as Pt;
      if (a1[1] > pt[1] !== b1[1] > pt[1] && pt[0] < ((b1[0] - a1[0]) * (pt[1] - a1[1])) / (b1[1] - a1[1]) + a1[0]) hit = !hit;
    }
    return hit;
  };
  const outers: Poly[] = [];
  const holes: Poly[] = [];
  placed.forEach((p, i) => {
    let depth = 0;
    placed.forEach((q, j) => {
      if (i !== j && area[j]! > area[i]! && inside(p[0] as Pt, q)) depth++;
    });
    const ccw = signedArea(p) > 0;
    if (depth % 2 === 0) outers.push(ccw ? p : [...p].reverse());
    else holes.push(ccw ? [...p].reverse() : p);
  });
  const solid = union(outers);
  return holes.length > 0 ? difference(solid, holes) : solid;
}

/** One cut piece: an outer boundary and the uncut islands inside it. */
export interface TextPiece {
  loop: Loop;
  islands: Loop[];
}

export interface TextBuild {
  /** the cut regions, rounded for the bit */
  pieces: TextPiece[];
  /** the same, as polygons (for keep-out and fit checks): outer CCW, counters CW */
  region: Poly[];
  /** thinnest web between pieces (null = single piece) */
  web: number | null;
  /** area removed, sq in */
  area: number;
  problems: { code: string; message: string }[];
}

/** Round the letter corners the way the bit does (opening) and measure what the opening costs. */
export function buildText(item: TextItem): TextBuild {
  const problems: TextBuild["problems"] = [];
  const empty: TextBuild = { pieces: [], region: [], web: null, area: 0, problems };
  if (!TEXT_CHARS.test(item.text) || item.text.trim().length === 0) {
    problems.push({ code: "text_chars", message: "Text can use letters, numbers, spaces and . , : ; ! ? + - / # & ( ) _ ' = * % @ only." });
    return empty;
  }
  const bad = missingGlyph(item.text, item.font);
  if (bad !== null) {
    problems.push({ code: "text_chars", message: `The font has no letter "${bad}".` });
    return empty;
  }
  const min = textMinHeight(item.font, item.mode);
  if (item.height + 1e-9 < min) {
    problems.push({ code: "text_small", message: `${item.mode === "engraved" ? "Engraved" : "Through-cut"} letters must be at least ${min} in tall; ${item.height} in is too small to cut with the 1/8 in bit.` });
    return empty;
  }
  let polys = textPolys(item);
  if (polys.length === 0) {
    problems.push({ code: "text_chars", message: "Nothing to cut: the text is blank." });
    return empty;
  }
  {
    // Gap rule (both modes): open every gap between letters to a rib width by letter spacing (em; the font size in inches
    // is height * upm / cap height). Engraved letters used to come out 0.004 in apart (kerning pairs), a hairline ridge
    // the rules check rejects and the bit cannot leave standing; 0.14 in is wider than the bit, so the ridge is real.
    const f = font(item.font);
    const cap = (f.tables.os2 as { sCapHeight?: number } | undefined)?.sCapHeight ?? f.ascender * 0.7;
    const emInches = (item.height * f.unitsPerEm) / cap;
    let spacing = 0;
    for (let pass = 0; pass < 4; pass++) {
      const gap = thinnestWeb(polys);
      if (gap === null || gap >= LIGHTEN_MIN.rib + 0.004) break;
      spacing += (LIGHTEN_MIN.rib + 0.01 - gap) / emInches;
      polys = textPolys(item, spacing);
    }
    if (item.mode === "through") polys = tieCounters(polys, LIGHTEN_MIN.rib);
    // Stencil faces have thin bridges inside a letter that letter spacing cannot widen. Shrink the cut area a little so
    // every web between two pieces is a full rib (the strokes get thinner by the same amount, and text_thin below
    // catches a font that cannot afford it at this height).
    for (let pass = 0; pass < 3; pass++) {
      const web = thinnestWeb(polys);
      if (web === null || web >= LIGHTEN_MIN.rib + 0.002) break;
      const eroded = offset(polys, -(LIGHTEN_MIN.rib + 0.006 - web) / 2);
      if (eroded.length === 0) break;
      polys = eroded;
    }
  }
  const fillet = item.mode === "engraved" ? TEXT_MIN.engravedFillet : LIGHTEN_MIN.fillet;
  const eroded = offset(polys, -fillet);
  const opened = eroded.length > 0 ? offset(eroded, fillet) : [];
  const lost = Math.abs(netArea(polys)) - Math.abs(netArea(opened));
  if (opened.length === 0 || lost > 0.04 * Math.abs(netArea(polys))) {
    problems.push({
      code: "text_thin",
      message: `Some strokes of this text are thinner than the ${item.mode === "engraved" ? TEXT_MIN.engravedStroke : 2 * LIGHTEN_MIN.fillet} in the bit and the corner rule allow. Make the letters taller.`,
    });
  }
  const radii = [fillet];
  const outers = opened.filter((p) => signedArea(p) > 0);
  const counters = opened.filter((p) => signedArea(p) < 0);
  const pieces: TextPiece[] = [];
  for (const o of outers) {
    const loop = polyToLoop(o, { radii });
    if (!loop) continue;
    const mine = counters.filter((c) => insideRing(c[0] as Pt, o));
    const islands: Loop[] = [];
    for (const c of mine) {
      const il = polyToLoop([...c].reverse(), { radii });
      if (il) islands.push(il);
    }
    pieces.push({ loop, islands });
  }
  if (item.mode === "through" && pieces.some((p) => p.islands.length > 0)) {
    problems.push({ code: "text_island", message: "A through-cut letter would drop out an island. Use engraved text for this text." });
  }
  const web = pieces.length > 1 ? minRingDistance(outers) : null;
  if (web !== null && web < LIGHTEN_MIN.rib - 0.001) {
    problems.push({ code: "text_web", message: `The gap between two letters is ${web.toFixed(3)} in. ${item.mode === "through" ? "Through-cut" : "Engraved"} text needs ${LIGHTEN_MIN.rib} in of metal between the cut pieces. Make the letters taller.` });
  }
  return { pieces, region: opened, web, area: Math.abs(netArea(opened)), problems };
}

/** Stencil: tie every counter (the inside of an O) to the outside with a bridge `width` wide, across the shortest way. */
function tieCounters(polys: Poly[], width: number): Poly[] {
  const outers = polys.filter((p) => signedArea(p) > 0);
  const bridges: Pt[][] = [];
  for (const c of polys.filter((p) => signedArea(p) < 0)) {
    const owner = outers
      .filter((o) => insideRing(c[0] as Pt, o))
      .sort((a, b) => Math.abs(signedArea(a)) - Math.abs(signedArea(b)))[0];
    if (!owner) continue;
    let best: { d: number; a: Pt; b: Pt } | null = null;
    for (const p of c) {
      for (let i = 0; i < owner.length; i++) {
        const a = owner[i] as Pt;
        const b = owner[(i + 1) % owner.length] as Pt;
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const l2 = dx * dx + dy * dy;
        const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
        const q: Pt = [a[0] + t * dx, a[1] + t * dy];
        const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (best === null || d < best.d) best = { d, a: p, b: q };
      }
    }
    if (best) bridges.push([best.a, best.b]);
  }
  if (bridges.length === 0) return polys;
  return difference(polys, strokes(bridges, width / 2));
}

/**
 * Minimum letter heights (cap height, inches) per font and mode, found by scanning (scripts/cnc/measure-text-min.ts, the same
 * way the first Passion One numbers were found: the lowest height, in 0.025 in steps, at which every letter A-Z, digit 0-9
 * and five sample words build with no problem, and the next heights up also do). text.test.ts re-checks every number.
 */
export const TEXT_MIN_HEIGHTS: Record<FontId, { engraved: number; through: number }> = TEXT_MIN_TABLE;
/** The default font's numbers (kept for code written before fonts were choosable). */
export const TEXT_MIN_HEIGHT = TEXT_MIN_HEIGHTS[DEFAULT_FONT];

/** The minimum letter height for this font and mode. */
/** Height that also meets the 5090 rib rule (thinnest stroke >= 0.14 in), never below textMinHeight. Measured. */
export function textRuleMin(fontId: FontId | undefined, mode: "engraved" | "through"): number {
  const id = fontId ?? DEFAULT_FONT;
  return Math.max(TEXT_MIN_HEIGHTS[id][mode], TEXT_RULE_MIN[id][mode]);
}

/** Default height of a new text: the larger of the two minimums, rounded UP to 0.05 in, so the first-click job does not warn. */
export function textDefaultHeight(fontId: FontId | undefined, mode: "engraved" | "through"): number {
  return Math.round(Math.ceil(textRuleMin(fontId, mode) / 0.05 - 1e-9) * 0.05 * 1000) / 1000;
}

export function textMinHeight(fontId: FontId | undefined, mode: "engraved" | "through"): number {
  return TEXT_MIN_HEIGHTS[fontId ?? DEFAULT_FONT][mode];
}

const netArea = (polys: Poly[]): number => polys.reduce((s, p) => s + signedArea(p), 0);

function insideRing(pt: Pt, ring: Poly): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i] as Pt;
    const b = ring[j] as Pt;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Smallest distance between two different rings (vertex to segment, both ways; fine for the gaps measured here). */
function minRingDistance(rs: Poly[]): number {
  let best = Infinity;
  for (let i = 0; i < rs.length; i++) {
    for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i] as Poly;
      const b = rs[j] as Poly;
      for (const p of a) best = Math.min(best, distToRing(p, b));
      for (const p of b) best = Math.min(best, distToRing(p, a));
    }
  }
  return best;
}

function distToRing(p: Pt, ring: Poly): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i] as Pt;
    const b = ring[(i + 1) % ring.length] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    const t = l2 < 1e-24 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return best;
}

/**
 * Thinnest stroke of the letters, inches: twice the largest opening radius that still keeps 96 % of the area (what the
 * test measures to find the minimum heights; not used while building).
 */
export function thinnestStroke(polys: Poly[]): number {
  const total = Math.abs(netArea(polys));
  let lo = 0;
  let hi = 0.5;
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) / 2;
    const er = offset(polys, -mid);
    const op = er.length > 0 ? offset(er, mid) : [];
    if (Math.abs(netArea(op)) >= 0.96 * total) lo = mid;
    else hi = mid;
  }
  return 2 * lo;
}

/** Thinnest web between the pieces of these polygons (null: one piece). */
export function thinnestWeb(polys: Poly[]): number | null {
  const outers = polys.filter((p) => signedArea(p) > 0);
  return outers.length > 1 ? minRingDistance(outers) : null;
}

/**
 * Thinnest stroke the CAM's rib rule sees: the distance between the outer boundary of a letter and each of its islands
 * (the ring of "0", "9", "A" ...). The CAM measures the metal between a pocket's boundary and its island, which is exactly
 * the width of the letter stroke. null = no letter has a counter. (thinnestStroke above is a different, area-based number.)
 */
export function thinnestCounterStroke(b: TextBuild): number | null {
  let best = Infinity;
  for (const p of b.pieces) {
    const outer = sampleLoop(p.loop, 0.01) as Poly;
    for (const il of p.islands) best = Math.min(best, minRingDistance([outer, sampleLoop(il, 0.01) as Poly]));
  }
  return Number.isFinite(best) ? best : null;
}

export type { Point2 };

const buildCache = new Map<string, TextBuild>();

/** buildText, remembered by the item's numbers (the editor asks again on every drag frame). */
export function buildTextCached(item: TextItem): TextBuild {
  const key = JSON.stringify([item.text, item.mode, item.height, item.at, item.angleDeg, item.depth, item.font ?? DEFAULT_FONT, brandRevision]);
  const hit = buildCache.get(key);
  if (hit) return hit;
  const built = buildText(item);
  if (buildCache.size > 64) buildCache.clear();
  buildCache.set(key, built);
  return built;
}
