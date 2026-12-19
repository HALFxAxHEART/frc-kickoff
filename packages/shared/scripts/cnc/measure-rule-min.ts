/**
 * Measure `ruleMin` per font and mode (phase 8 fix): the lowest cap height, in 0.025 in steps from the font's own
 * cuts-from minimum, at which the thinnest letter stroke the CAM's rib rule sees (outer boundary to island, i.e. the
 * ring of 0, 9, A, B ...) is at least the 0.14 in standard, for every letter A-Z, digit 0-9 and the sample words, and the
 * next four steps up also pass.
 *
 *   bun scripts/cnc/measure-rule-min.ts     prints the table; paste it into lighten/textMinTable.ts (TEXT_RULE_MIN)
 *
 * Through-cut letters have no islands (counters are bridged), so no stroke is measured and ruleMin = cuts-from minimum.
 */
import { FONT_IDS } from "../../src/cnc/lighten/fonts";
import type { FontId } from "../../src/cnc/lighten/fonts";
import { LIGHTEN_MIN } from "../../src/cnc/lighten/contract";
import { buildText, thinnestCounterStroke } from "../../src/cnc/lighten/text";
import { TEXT_MIN_TABLE } from "../../src/cnc/lighten/textMinTable";

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
const WORDS = ["FRC 254", "TEAM 1234", "ROBOT", "WXYZ 0689", "QUICK BROWN FOX"];
const r3 = (x: number): number => Math.round(x * 1000) / 1000;

function thinnest(font: FontId, mode: "engraved" | "through", height: number): number {
  let best = Infinity;
  for (const text of [...GLYPHS, ...WORDS]) {
    const b = buildText({ text, mode, height, at: [15, 1], angleDeg: 0, depth: 0.02, font });
    if (b.problems.length > 0) continue; // below the cuts-from minimum: not a candidate
    const s = thinnestCounterStroke(b);
    if (s !== null) best = Math.min(best, s);
  }
  return best;
}

const out: Record<string, { engraved: number; through: number }> = {};
for (const font of FONT_IDS) {
  const row = { engraved: 0, through: 0 };
  for (const mode of ["engraved", "through"] as const) {
    let h = TEXT_MIN_TABLE[font][mode];
    const ok = (hh: number): boolean => thinnest(font, mode, hh) >= LIGHTEN_MIN.rib + 0.002;
    while (![0, 1, 2, 3, 4].every((k) => ok(r3(h + 0.025 * k)))) h = r3(h + 0.025);
    row[mode] = h;
    console.log(`${font} ${mode}: ruleMin ${h} (cuts from ${TEXT_MIN_TABLE[font][mode]}), thinnest stroke there ${thinnest(font, mode, h).toFixed(3)}`);
  }
  out[font] = row;
}
console.log(JSON.stringify(out, null, 1));
