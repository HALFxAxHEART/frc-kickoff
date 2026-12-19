/**
 * Putting the text of a plate or a tube face on its allowed area (phase 7): checks and the cuts to send to the worker.
 */
import type { Point2 } from "../report";
import { LIGHTEN_MIN, TEXT_CLEAR_DEFAULT } from "./contract";
import type { LightenIssue, TextCut, TextItem } from "./contract";
import { difference, intersect, netArea, offset } from "./geo";
import type { Poly, Pt } from "./geo";
import { buildTextCached } from "./text";
import type { TextBuild } from "./text";

/**
 * The clear zone of a text (phase 8): its bounding box, measured along the text's own direction, grown by the item's
 * clearMargin (default TEXT_CLEAR_DEFAULT). No pattern hole or cutout may touch it. `region` = the text's cut area.
 */
export function textClearZone(item: Pick<TextItem, "at" | "angleDeg" | "clearMargin">, region: readonly Poly[]): Poly[] {
  if (region.length === 0) return [];
  const a = (item.angleDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const ring of region) {
    for (const [px, py] of ring) {
      // into the text's own frame (undo the rotation about `at`)
      const dx = px - item.at[0];
      const dy = py - item.at[1];
      const u = c * dx + s * dy;
      const v = -s * dx + c * dy;
      x0 = Math.min(x0, u);
      x1 = Math.max(x1, u);
      y0 = Math.min(y0, v);
      y1 = Math.max(y1, v);
    }
  }
  const m = item.clearMargin ?? TEXT_CLEAR_DEFAULT;
  const box: Pt[] = [[x0 - m, y0 - m], [x1 + m, y0 - m], [x1 + m, y1 + m], [x0 - m, y1 + m]];
  return [box.map(([u, v]): Pt => [item.at[0] + c * u - s * v, item.at[1] + s * u + c * v])];
}

/** A text as it is cut on a tube face: "along" reads along the tube (0 deg), "across" is turned 90 deg. No orientation = angleDeg as given. */
export function tubeTextItem(t: TextItem): TextItem {
  return t.orientation ? { ...t, angleDeg: t.orientation === "across" ? 90 : 0 } : t;
}

export interface PlacedText {
  item: TextItem;
  build: TextBuild;
}

export interface TextPlan {
  placed: PlacedText[];
  /** the cut regions of all the text, as polygons */
  region: Poly[];
  /** the clear zones of the texts that were placed (phase 8), as polygons */
  zones: Poly[];
  cuts: TextCut[];
  /** area removed all the way through / engraved, sq in */
  throughArea: number;
  engravedArea: number;
  /** blind depth per engraved area, for the weight (sum of area x depth) */
  engravedVolume: number;
  issues: LightenIssue[];
}

/**
 * `ok` = where text may go (inside the border, off the bosses, clear of the existing cuts). Each text must lie wholly
 * inside it (never clipped silently) and texts must keep LIGHTEN_MIN.rib apart (a rib between letters).
 */
export function planTexts(items: readonly TextItem[] | undefined, ok: Poly[], where: string, face?: LightenIssue["face"], allowEngraved = true): TextPlan {
  const plan: TextPlan = { placed: [], region: [], zones: [], cuts: [], throughArea: 0, engravedArea: 0, engravedVolume: 0, issues: [] };
  const add = (code: string, message: string, at: Point2): void => {
    plan.issues.push(face ? { code, severity: "error", message, at, face } : { code, severity: "error", message, at });
  };
  (items ?? []).forEach((item, n) => {
    const name = `${where}text ${n + 1} ("${item.text.length > 12 ? `${item.text.slice(0, 12)}...` : item.text}")`;
    if (item.mode === "engraved" && !allowEngraved) {
      add("text_engraved_tube", `${name} is engraved, and engraved text is not available on tube faces yet (the tube reader only handles cuts all the way through the wall). Use through-cut text, or put the text on a plate.`, item.at);
      return;
    }
    const build = buildTextCached(item);
    for (const p of build.problems) add(p.code, `${name}: ${p.message}`, item.at);
    if (build.problems.length > 0 || build.pieces.length === 0) return;
    const outside = difference(build.region, ok);
    if (Math.abs(netArea(outside)) > 1e-6) {
      add("text_blocked", `${name} reaches outside the area that may be cut (border, bosses, holes, cutouts or the face edge). Move it, make it smaller or delete it.`, item.at);
      return;
    }
    if (plan.region.length > 0 && Math.abs(netArea(intersect(offset(plan.region, LIGHTEN_MIN.rib), build.region))) > 1e-6) {
      add("text_overlap", `${name} touches another text. Move one of them.`, item.at);
      return;
    }
    plan.placed.push({ item, build });
    plan.region.push(...build.region);
    plan.zones.push(...textClearZone(item, build.region));
    const depth = item.mode === "engraved" ? item.depth : null;
    for (const piece of build.pieces) plan.cuts.push({ loop: piece.loop, islands: piece.islands, depth });
    if (item.mode === "through") plan.throughArea += build.area;
    else {
      plan.engravedArea += build.area;
      plan.engravedVolume += build.area * item.depth;
    }
  });
  return plan;
}
