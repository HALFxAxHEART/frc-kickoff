import { buildTextCached, textClearZone, tubeTextItem, type Loop, type Point2, type TextItem } from "@frckickoff/shared";
import { loopPoints } from "./svgPath";

function insideRing(pt: Point2, ring: readonly Point2[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}

/** Even-odd inside test over several loops (outer boundaries and holes alike). */
export function insideLoops(pt: Point2, rings: readonly (readonly Point2[])[]): boolean {
  let n = 0;
  for (const r of rings) if (insideRing(pt, r)) n++;
  return n % 2 === 1;
}

function textBox(item: TextItem): [number, number, number, number] | null {
  const b = buildTextCached(item);
  if (b.pieces.length === 0) return null;
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const p of b.pieces) box = [Math.min(box[0], p.loop.bbox[0]), Math.min(box[1], p.loop.bbox[1]), Math.max(box[2], p.loop.bbox[2]), Math.max(box[3], p.loop.bbox[3])];
  return box;
}

/**
 * A position for a new text: the spot closest to `prefer` where every sampled point of the letters lies inside the
 * `allowed` loops and the letters stay 0.1 in clear of the texts already there. Null when nothing fits.
 */
export function findTextSpot(item: TextItem, allowed: readonly Loop[], existing: readonly TextItem[], prefer: Point2, step = 0.5): Point2 | null {
  if (allowed.length === 0) return null;
  const rings = allowed.map((l) => loopPoints(l));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const l of allowed) { minX = Math.min(minX, l.bbox[0]); minY = Math.min(minY, l.bbox[1]); maxX = Math.max(maxX, l.bbox[2]); maxY = Math.max(maxY, l.bbox[3]); }
  const at0: TextItem = { ...item, at: [0, 0] };
  const built = buildTextCached(at0);
  if (built.pieces.length === 0) return null;
  const samples: Point2[] = [];
  for (const p of built.pieces) for (const q of loopPoints(p.loop, 0.5)) samples.push(q);
  const taken = existing.map(textBox).filter((b): b is [number, number, number, number] => b !== null);
  const own = textBox(at0)!;
  const cands: Point2[] = [];
  for (let x = minX; x <= maxX; x += step) for (let y = minY; y <= maxY; y += step) cands.push([x, y]);
  cands.sort((a, b) => Math.hypot(a[0] - prefer[0], a[1] - prefer[1]) - Math.hypot(b[0] - prefer[0], b[1] - prefer[1]));
  for (const c of cands) {
    if (taken.some((t) => c[0] + own[0] < t[2] + 0.1 && c[0] + own[2] > t[0] - 0.1 && c[1] + own[1] < t[3] + 0.1 && c[1] + own[3] > t[1] - 0.1)) continue;
    if (samples.every((s) => insideLoops([c[0] + s[0], c[1] + s[1]], rings))) return [Math.round(c[0] * 100) / 100, Math.round(c[1] * 100) / 100];
  }
  return null;
}

/**
 * SVG path of the clear zone around a text (the text's box grown by its margin): no pattern hole or cutout comes inside.
 * `top` = the drawing frame's top (y flips on screen). Null while the text has no valid letters. `tube` applies along / across.
 */
export function textZonePath(item: TextItem, top: number, tube = false): string | null {
  const it = tube ? tubeTextItem(item) : item;
  const b = buildTextCached(it);
  if (b.problems.length > 0 || b.region.length === 0) return null;
  const zone = textClearZone(it, b.region);
  const r = (v: number): string => (Math.round(v * 1000) / 1000).toString();
  return zone.map((ring) => `M${ring.map(([x, y]) => `${r(x)} ${r(top - y)}`).join("L")}Z`).join("");
}
