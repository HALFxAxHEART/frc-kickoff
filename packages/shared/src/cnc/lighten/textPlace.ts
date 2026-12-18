/**
 * Putting the text of a plate or a tube face on its allowed area (phase 7): checks and the cuts to send to the worker.
 */
import type { Point2 } from "../report";
import { LIGHTEN_MIN } from "./contract";
import type { LightenIssue, TextCut, TextItem } from "./contract";
import { difference, intersect, netArea, offset } from "./geo";
import type { Poly } from "./geo";
import { buildTextCached } from "./text";
import type { TextBuild } from "./text";

export interface PlacedText {
  item: TextItem;
  build: TextBuild;
}

export interface TextPlan {
  placed: PlacedText[];
  /** the cut regions of all the text, as polygons */
  region: Poly[];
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
  const plan: TextPlan = { placed: [], region: [], cuts: [], throughArea: 0, engravedArea: 0, engravedVolume: 0, issues: [] };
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
