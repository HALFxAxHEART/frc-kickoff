/**
 * Re-measure the minimum letter height per font and mode (phase 8). The same rule that found TEXT_MIN_HEIGHT in phase 7:
 * the lowest cap height, in 0.025 in steps, at which every letter A-Z, digit 0-9 and five sample words build with no problem,
 * and the next four steps up also do (so it is not a lucky dip). Heights are scanned upward from 0.25 in (the schema floor)
 * in 0.05 steps to find the first clean one, then refined downward in 0.025 steps.
 *
 *   bun scripts/cnc/measure-text-min.ts [fontId ...]      prints a table; paste it into lighten/textMinTable.ts
 *
 * `--verify` skips the scan: it starts from the committed table and raises each number until the height and the next step
 * are clean at every position/angle in CONFIGS, then prints the table.
 *
 * The scan needs the table's own minimum out of the way, so it calls buildText with the table forced to the schema floor.
 */
import { FONT_IDS } from "../../src/cnc/lighten/fonts";
import type { FontId } from "../../src/cnc/lighten/fonts";
import { buildText } from "../../src/cnc/lighten/text";
import { TEXT_MIN_TABLE } from "../../src/cnc/lighten/textMinTable";

/** The scan runs at one position and angle; a height is only accepted when it is also clean at these (the area-loss test is borderline near the minimum, so the place on the plate must not matter). */
const CONFIGS: { at: [number, number]; angleDeg: number }[] = [
  { at: [0, 0], angleDeg: 0 },
  { at: [10.37, 1.13], angleDeg: 0 },
  { at: [15, 1], angleDeg: 90 },
  { at: [4.21, 3.07], angleDeg: 20 },
];

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".split("");
const WORDS = ["FRC 254", "TEAM 1234", "ROBOT", "WXYZ 0689", "QUICK BROWN FOX"];
const ALL = [...GLYPHS, ...WORDS];

function clean(font: FontId, mode: "engraved" | "through", height: number, configs = CONFIGS.slice(0, 1)): string | null {
  for (const c of configs) {
    for (const text of ALL) {
      const r = buildText({ text, mode, height, at: c.at, angleDeg: c.angleDeg, depth: 0.02, font });
      if (r.problems.length > 0) return `${text} at ${c.at} ${c.angleDeg} deg: ${r.problems[0]?.code}`;
    }
  }
  return null;
}

const verify = process.argv.includes("--verify");
const ids = (process.argv.slice(2).filter((a) => !a.startsWith("--")).length > 0 ? process.argv.slice(2).filter((a) => !a.startsWith("--")) : [...FONT_IDS]) as FontId[];
const out: Record<string, { engraved: number; through: number }> = {};
for (const font of ids) {
  const saved = { ...TEXT_MIN_TABLE[font] };
  TEXT_MIN_TABLE[font] = { engraved: 0.25, through: 0.25 };
  const row = { engraved: 0, through: 0 };
  for (const mode of ["engraved", "through"] as const) {
    if (verify) {
      let hv = saved[mode];
      for (;;) {
        const bad = [0, 1].map((k) => clean(font, mode, Math.round((hv + 0.025 * k) * 1000) / 1000, CONFIGS)).find((r) => r !== null);
        if (!bad) break;
        hv = Math.round((hv + 0.025) * 1000) / 1000;
      }
      row[mode] = hv;
      console.log(`${font} ${mode}: ${hv} in (table ${saved[mode]})`);
      continue;
    }
    let h = 0.25;
    let why: string | null = null;
    while (h <= 8) {
      why = clean(font, mode, h);
      if (why === null) break;
      h = Math.round((h + 0.05) * 1000) / 1000;
    }
    if (why !== null) {
      console.log(`${font} ${mode}: never clean up to 8 in (${why})`);
      row[mode] = 99;
      continue;
    }
    // refine downward
    while (h - 0.025 >= 0.25 && clean(font, mode, Math.round((h - 0.025) * 1000) / 1000) === null) h = Math.round((h - 0.025) * 1000) / 1000;
    // the next four steps up must be clean too
    let ok = false;
    while (!ok) {
      ok = true;
      for (let k = 1; k <= 4; k++) {
        const hk = Math.round((h + 0.025 * k) * 1000) / 1000;
        if (clean(font, mode, hk, CONFIGS) !== null) {
          h = hk;
          ok = false;
          break;
        }
      }
    }
    row[mode] = h;
    console.log(`${font} ${mode}: ${h} in (was ${saved[mode]})`);
  }
  out[font] = row;
  TEXT_MIN_TABLE[font] = saved;
}
console.log(JSON.stringify(out, null, 1));
