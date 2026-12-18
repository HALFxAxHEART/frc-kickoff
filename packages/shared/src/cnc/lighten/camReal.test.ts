/**
 * Every plate pattern (through cuts, through text, engraved text) -> generator -> the REAL Python worker build and
 * analysis -> the real CAM with its own safety check. Each combination must either give a program that passes the check or
 * be refused with a reason; a "cam_self_check_failed" (the CAM refusing a program the generator should never have handed
 * it) fails the test. The CAM check is not touched here.
 * Skipped when the geometry venv or the corpus STEP files are not on the machine. Full matrix: scripts/cnc/cam-sweep.ts.
 */
import { describe, expect, test } from "bun:test";
import { ALL_PATTERNS, sweep, sweepAvailable } from "../../../scripts/cnc/cam-sweep";

const PLATES = ["5090-Elevator-Gearbox-Plate-HolesOnly", "P305_gearbox_plate", "bearing-plate"];
const run = sweepAvailable(PLATES);
const t = run ? test : test.skip;

const FULL = process.env.CAM_SWEEP_FULL === "1";
const PATTERNS_FAST = ["truss", "isogrid", "x_truss", "diamonds"] as const;

describe("real CAM on lightened plates", () => {
  t("rib patterns, no text, on the 5090 gearbox plate and P305 (full matrix: CAM_SWEEP_FULL=1)", () => {
    const rows = sweep(PLATES.slice(0, 2), FULL ? ALL_PATTERNS : [...PATTERNS_FAST], ["none"], false);
    const bad = rows.filter((r) => r.verdict === "FAIL");
    expect(bad.map((r) => `${r.plate} ${r.pattern}: ${r.detail}`)).toEqual([]);
    expect(rows.filter((r) => r.verdict === "ok").length).toBeGreaterThanOrEqual(rows.length - 2);
    for (const r of rows.filter((r) => r.verdict === "refused")) expect(r.detail.length).toBeGreaterThan(15);
  }, 3_600_000);

  t("every pattern on the bearing plate", () => {
    const rows = sweep(["bearing-plate"], FULL ? ALL_PATTERNS : [...PATTERNS_FAST], ["none"], false);
    expect(rows.filter((r) => r.verdict === "FAIL").map((r) => `${r.pattern}: ${r.detail}`)).toEqual([]);
    for (const r of rows.filter((r) => r.verdict === "refused")) expect(r.detail.length).toBeGreaterThan(15);
  }, 3_600_000);

  t("through text and engraved text on the 5090 gearbox plate: G-code that passes the check", () => {
    const rows = sweep([PLATES[0]!], FULL ? ["truss", "isogrid", "x_truss", "diamonds"] : ["truss"], ["through", "engraved"], false);
    expect(rows.filter((r) => r.verdict === "FAIL").map((r) => `${r.pattern} ${r.text}: ${r.detail}`)).toEqual([]);
    expect(rows.some((r) => r.text === "through" && r.verdict === "ok")).toBe(true);
    expect(rows.some((r) => r.text === "engraved" && r.verdict === "ok")).toBe(true);
  }, 3_600_000);
});
