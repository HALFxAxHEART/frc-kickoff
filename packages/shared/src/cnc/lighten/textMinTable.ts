/**
 * Minimum letter heights (cap height, inches) per font and mode. MEASURED by scripts/cnc/measure-text-min.ts on 2026-12-18
 * (the rule that found the phase 7 numbers: lowest height in 0.025 in steps where every letter A-Z, digit 0-9 and five
 * sample words build with no problem, and the next four steps up also do), then raised by `measure-text-min.ts --verify` until the height and the next step are
 * also clean at three other positions and angles (the area-loss test is borderline near the minimum). phase8.test.ts re-checks each number.
 * Big numbers are real: stencil bridges and serif hairlines are thinner than the 1/8 in bit and the 0.14 in rib rule allow
 * until the letters are tall. A font with a large number is still offered, with that number shown next to it.
 */
import type { FontId } from "./fonts";

export const TEXT_MIN_TABLE: Record<FontId, { engraved: number; through: number }> = {
  passion_one: { engraved: 0.55, through: 0.85 },
  allerta_stencil: { engraved: 1.875, through: 2.325 },
  saira_stencil_one: { engraved: 1.25, through: 1.8 },
  big_shoulders_stencil: { engraved: 2.075, through: 3.475 },
  russo_one: { engraved: 0.8, through: 1.425 },
  black_ops_one: { engraved: 1.2, through: 1.7 },
  oswald_bold: { engraved: 1.025, through: 1.625 },
  bebas_neue: { engraved: 1.25, through: 1.975 },
  brand: { engraved: 3.75, through: 5.975 },
};
