/** CAM for a flat plate: one program, zero at the front-left corner, top of the stock. */
import { CAM_TOL, CLAMPS, CLEAR_CUTOUT_MAX_AREA, CLEAR_HOLE_MAX_DIAMETER, HEIGHTS, HELIX_ONLY_MAX_DIAMETER, MACHINE, MIN_HOLE_DIAMETER, TAP_8_32_DIAMETER, TAP_8_32_TOLERANCE, TABS, TOOL } from "../machine";
import { effectiveMaterial } from "../materials";
import type { Cutout, GeometryReport, Hole, Point2 } from "../report";
import type { CamOptions, CamProgram, CamResult, Finding } from "../types";
import type { ProgramSpec, ThroughRegion } from "../verify/spec";
import { PathBuilder } from "./builder";
import { leftover, mkFinding, orderTasks, previewFrom } from "./common";
import type { Task } from "./common";
import { circlePoly, perimeter, differencePolys, offsetPolys, polysArea, signedArea, simplifyRing, tessellateLoop, translate, wound } from "./geom";
import type { Poly, Pt } from "./geom";
import { boreHole, clearRegion, countProfileTabs, helixRevs, profile, spotMark, windForClimb } from "./ops";
import type { OpEnv } from "./ops";
import { GCODE_EXTENSION, post } from "./post";

export interface CamPlan {
  result: CamResult;
  specs: ProgramSpec[];
  /** per program: minutes by kind of move */
  breakdowns?: Record<string, number>[];
}

/** Fewest tabs the outline may have: with fewer an upcut bit lifts the part (review M1). */
const MIN_OUTLINE_TABS = 2;
/** Most helix turns a hole may need to go down at the ramp angle (review M7). A 0.14 in hole 1/4 in deep needs about 100 at the 3 degree ramp. */
const MAX_HELIX_REVS = 300;
/** A cutout narrower than twice this (inscribed width) leaves only a sliver as a slug, so it is cleared, not tabbed. */
const SLUG_MIN_HALF_WIDTH = 0.25;

const r4 = (x: number): number => Math.round(x * 1e4) / 1e4;
const n3 = (x: number): string => x.toFixed(3);

/** Lead's rule: at least 4 tabs, but 2 for a small feature (perimeter under 4 in). The outline always uses 4. */
export function minTabsFor(perimeterIn: number): number {
  return perimeterIn < 4 ? 2 : 4;
}

export function ceilToStep(x: number, step: number): number {
  return r4(Math.ceil(x / step - 1e-9) * step);
}

/** Rule in the brief: min sheet = part bbox + 2 x (0.375 + 0.25), rounded up to the next 0.25 in. */
export function sheetSizeFor(w: number, h: number): { x: number; y: number } {
  const margin = 2 * (CLAMPS.band + CLAMPS.partGap);
  return { x: ceilToStep(w + margin, CLAMPS.stockStep), y: ceilToStep(h + margin, CLAMPS.stockStep) };
}

export function emptyPlan(findings: Finding[]): CamPlan {
  return { result: { ok: false, findings, stock: { kind: "sheet", x: 0, y: 0, z: 0, partOffset: [0, 0] }, programs: [], preview: [] }, specs: [] };
}

/**
 * The test-coupon fit corrections are small (a few thousandths). A typo like 0.5 would cut a 0.201 hole at 0.701, so the
 * CAM never applies more than this either way (review M6). Said in the findings and the setup notes when it kicks in.
 */
export const FIT_LIMIT = 0.01;

export function clampFit(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.min(FIT_LIMIT, Math.max(-FIT_LIMIT, v));
}

function fitForHole(h: Hole, fits: CamOptions["fits"]): number {
  if (Math.abs(h.diameter - 1.125) <= 0.01) return clampFit(fits.bearingBore);
  if (h.diameter < 0.3) return clampFit(fits.boltHole);
  return 0;
}

function fitForCutout(c: Cutout, fits: CamOptions["fits"]): number {
  if (c.hint === "hex" || c.hint === "rounded_hex") return clampFit(fits.hexBore);
  if (c.hint === "spline") return clampFit(fits.maxSpline);
  return 0;
}

/** Findings for any fit offset that was cut back to +-FIT_LIMIT. */
export function fitClampFindings(fits: CamOptions["fits"]): Finding[] {
  const out: Finding[] = [];
  for (const [name, v] of Object.entries(fits)) {
    if (Number.isFinite(v) && Math.abs(v) > FIT_LIMIT + 1e-12) {
      out.push(mkFinding("cam_fit_clamped", "warning", `The ${name} fit correction is ${v} in; the program only applies up to +-${FIT_LIMIT} in.`, "Re-measure the test coupon. Corrections are normally a few thousandths of an inch.", null, null));
    }
  }
  return out;
}

/** Inches for a header: as many decimals as the number needs, at most 4. */
export function fmtIn(x: number): string {
  return String(Math.round(x * 1e4) / 1e4);
}

function ccwRing(p: Poly): Poly {
  return wound(p, true);
}

/** Internal knobs (used by the test coupon); the public generateCam always uses the defaults. */
export interface PlateTuning {
  /** cap the depth of cut (inches); used to retry a tabbed part with passes no deeper than its tabs (index.ts) */
  maxDoc?: number;
  /** extra shallow spot marks (part frame) */
  spots?: Pt[];
  /** through holes above this diameter are profiled with tabs instead of cleared (default 1.5) */
  clearHoleMaxDia?: number;
}

export function camPlate(report: GeometryReport, options: CamOptions, tuning: PlateTuning = {}): CamPlan {
  const extraSpots = tuning.spots ?? [];
  const clearHoleMax = tuning.clearHoleMaxDia ?? CLEAR_HOLE_MAX_DIAMETER;
  const plate = report.plate;
  const mat0 = effectiveMaterial(options.material, options.speed);
  const mat = tuning.maxDoc !== undefined && mat0.doc > tuning.maxDoc ? { ...mat0, doc: tuning.maxDoc } : mat0;
  if (!plate) return emptyPlan([mkFinding("cam_no_plate", "error", "No plate geometry in the report.", "Re-run the analysis.", null, null)]);
  if (mat.form !== "plate") {
    return emptyPlan([mkFinding("material_mismatch", "error", `A plate can't be cut as ${mat.label}.`, "Pick a plate material.", null, null)]);
  }
  const t = plate.thickness;
  const findings: Finding[] = [...fitClampFindings(options.fits)];
  const [bx0, by0, bx1, by1] = plate.outline.bbox;
  const w = bx1 - bx0;
  const h = by1 - by0;
  const sheet = sheetSizeFor(w, h);
  if (sheet.x > MACHINE.maxStockX + 1e-9 || sheet.y > MACHINE.maxStockY + 1e-9) {
    return emptyPlan([
      mkFinding("part_too_big", "error", `The part needs a ${n3(sheet.x)} x ${n3(sheet.y)} in sheet (with the clamp band), but the machine takes ${MACHINE.maxStockX} x ${MACHINE.maxStockY} in.`, "Split it into smaller parts, or rotate it 90 degrees.", null, null),
    ]);
  }
  if (t > TOOL.maxCutDepth) {
    return emptyPlan([mkFinding("thickness_too_thick", "error", `Thickness ${n3(t)} in is more than the ${TOOL.maxCutDepth} in the bit can cut.`, "Use thinner stock.", null, null)]);
  }
  // the part sits centred in the sheet
  const offX = r4((sheet.x - w) / 2 - bx0);
  const offY = r4((sheet.y - h) / 2 - by0);
  const tr = (p: Poly): Poly => translate(p, offX, offY);
  const trPt = (p: Point2): Pt => [p[0] + offX, p[1] + offY];

  const zThrough = -(t + HEIGHTS.overcut);
  const tabTh = mat.tabThickness ? mat.tabThickness(t) : null;
  const b = new PathBuilder(mat.feed, mat.feed);
  const env: OpEnv = { b, mat };
  const regions: ThroughRegion[] = [];
  const previewLoops: Pt[][] = [];
  const f = plate.features;
  let cornersLeft = 0;
  const fewTabsOn: string[] = [];
  const addFinding = (x: Finding): void => {
    if (!findings.some((o) => o.code === x.code && o.featureId === x.featureId && o.message === x.message)) findings.push(x);
  };

  const uncutIds = new Set<string>();
  const noteLeftover = (region: Poly[], label: string, id: string, at: Pt, changesFit: boolean): void => {
    const lo = leftover(region);
    if (lo.unreachable || lo.bigLeftover > CAM_TOL.leftoverArea) uncutIds.add(id);
    if (lo.unreachable) {
      addFinding(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${label} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in, or drill/cut it by hand.", at, id));
    } else if (lo.bigLeftover > CAM_TOL.leftoverArea) {
      addFinding(
        mkFinding("cam_uncut_material", changesFit ? "error" : "warning", `Can't be fully machined: part of ${label} (${lo.bigLeftover.toFixed(4)} sq in) is narrower than the 1/8 in bit and would be left uncut.`, "Widen the narrow part to at least 0.14 in, or accept the leftover.", at, id),
      );
    }
    cornersLeft += lo.corners;
  };

  // ---------------- pockets (shallow outer first, then deeper) ----------------
  const pockets = [...f.pockets].sort((p, q) => p.topDepth - q.topDepth || p.depth - q.depth);
  const pocketTasks: Task[] = [];
  for (const pk of pockets) {
    const boundary = ccwRing(tr(tessellateLoop(pk.boundary)));
    const islands = pk.islands.map((il) => wound(tr(tessellateLoop(il)), false));
    const region = islands.length > 0 ? differencePolys([boundary], islands) : [boundary];
    previewLoops.push(boundary, ...islands);
    const anchor: Pt = [pk.boundary.bbox[0] + offX, pk.boundary.bbox[1] + offY];
    pocketTasks.push({
      anchor,
      tier: pk.topDepth,
      run: () => {
        b.comment(`POCKET ${pk.id} DEPTH ${pk.depth.toFixed(3)}`);
        noteLeftover(region, `pocket ${pk.id}`, pk.id, anchor, false);
        if (!clearRegion(env, region, -pk.depth, "pocket").ok) {
          addFinding(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: pocket ${pk.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, pk.id));
        }
      },
    });
  }

  // ---------------- holes ----------------
  const holeTasks: Task[] = [];
  for (const hole of f.holes) {
    const c = trPt(hole.center);
    const fit = fitForHole(hole, options.fits);
    const dia = hole.diameter + fit;
    const zBottom = hole.through ? zThrough : -hole.bottomDepth;
    previewLoops.push(circlePoly(c, hole.diameter / 2));
    if (dia < MIN_HOLE_DIAMETER) {
      holeTasks.push({
        anchor: c,
        tier: hole.topDepth,
        run: () => {
          // with spot marks the bit makes the dimple and the hole is drilled by hand: that is a plan, not a failure
          addFinding(
            options.spotSmallHoles || Math.abs(hole.diameter - TAP_8_32_DIAMETER) <= TAP_8_32_TOLERANCE
              ? mkFinding("cam_hand_drill", "warning", `Hole ${hole.id} (Ø${n3(hole.diameter)} in) is too small for the 1/8 in bit (smallest hole Ø${MIN_HOLE_DIAMETER}): the program only marks the spot with a shallow dimple. Drill it by hand.`, "Drill it by hand at the dimple after cutting.", c, hole.id)
              : mkFinding("cam_narrower_than_bit", "error", `Can't be machined: hole ${hole.id} (Ø${n3(hole.diameter)} in) is narrower than the 1/8 in bit (smallest hole Ø${MIN_HOLE_DIAMETER}).`, "Drill it by hand after cutting.", c, hole.id),
          );
          if (options.spotSmallHoles) {
            b.comment(`SPOT MARK FOR HAND DRILLING HOLE ${hole.id}`);
            spotMark(env, c);
          }
        },
      });
      continue;
    }
    // review M7: below about 0.162 the helix radius is so small that the ramp angle needs a huge number of turns
    const rFinal = (dia - TOOL.diameter) / 2;
    if (dia <= HELIX_ONLY_MAX_DIAMETER && helixRevs(rFinal, -zBottom, mat) > MAX_HELIX_REVS) {
      addFinding(
        mkFinding("cam_hole_too_small_deep", "error", `Can't be machined safely: hole ${hole.id} (Ø${n3(dia)} in, ${n3(-zBottom)} in deep) is so close to the bit size that going down at the ${mat.rampAngleDeg} degree ramp angle would take ${helixRevs(rFinal, -zBottom, mat)} turns.`, "Make the hole at least Ø0.17 in, or drill it by hand.", c, hole.id),
      );
      continue;
    }
    if (hole.through) regions.push({ id: hole.id, polygon: circlePoly(c, dia / 2), mode: dia > clearHoleMax ? "tabs" : "clear" });
    if (hole.through && dia > clearHoleMax) {
      holeTasks.push({
        anchor: c,
        tier: hole.topDepth,
        run: () => {
          b.comment(`HOLE ${hole.id} DIA ${dia.toFixed(3)} PROFILE WITH TABS`);
          const rings = offsetPolys([ccwRing(circlePoly(c, dia / 2))], -TOOL.radius);
          for (const ring of rings) {
            const res = profile(env, windForClimb(ring, mat.climb), zBottom, tabTh, -t, "hole", minTabsFor(perimeter(ccwRing(circlePoly(c, dia / 2)))));
            if (res.tabsPlaced < res.tabsWanted) fewTabsOn.push(`hole ${hole.id}`);
          }
        },
      });
    } else {
      holeTasks.push({
        anchor: c,
        tier: hole.topDepth,
        run: () => {
          b.comment(`HOLE ${hole.id} DIA ${dia.toFixed(3)}${fit !== 0 ? ` FIT ${fit >= 0 ? "+" : ""}${fit.toFixed(4)}` : ""}`);
          boreHole(env, c, dia, zBottom, HELIX_ONLY_MAX_DIAMETER, "hole");
        },
      });
    }
  }

  // extra shallow spot marks (the test coupon's column numbers), in the part frame
  for (const sp of extraSpots) {
    const c = trPt(sp);
    holeTasks.push({
      anchor: c,
      run: () => {
        b.comment("SPOT MARK LABEL");
        spotMark(env, c);
      },
    });
  }

  // ---------------- cutouts ----------------
  const cutTasks: Task[] = [];
  const cutNotes: string[] = [];
  for (const co of f.cutouts) {
    const fit = fitForCutout(co, options.fits);
    let region = [ccwRing(tr(tessellateLoop(co.loop)))];
    if (fit !== 0) region = offsetPolys(region, fit / 2);
    previewLoops.push(...region);
    const area = polysArea(region);
    const anchor: Pt = [co.loop.bbox[0] + offX, co.loop.bbox[1] + offY];
    const router = co.hint === "hex" || co.hint === "rounded_hex" || co.hint === "spline";
    const perim = region.reduce((a, rg) => a + perimeter(rg), 0);
    // A slug is only worth tabbing when one can exist and be held: big enough, wide enough that it is not a sliver
    // (review LOW: width as well as area), and room for two tabs with their long ramps. Otherwise clear it all away.
    let clear = area <= CLEAR_CUTOUT_MAX_AREA;
    if (!clear && offsetPolys(region, -SLUG_MIN_HALF_WIDTH).length === 0) clear = true;
    if (!clear && tabTh !== null) {
      const rings = offsetPolys(region, -TOOL.radius).map((ring) => windForClimb(ring, mat.climb));
      const fewest = Math.min(...rings.map((ring) => countProfileTabs(env, ring, zThrough, tabTh, -t, minTabsFor(perim))));
      if (rings.length === 0 || fewest < 2) {
        clear = true;
        cutNotes.push(`Cutout ${co.id} is too small to hold its slug with two tabs, so it is cleared away completely (slower, no slug).`);
      }
    }
    for (const rg of region) regions.push({ id: co.id, polygon: rg, mode: clear ? "clear" : "tabs" });
    cutTasks.push({
      anchor,
      tier: co.topDepth,
      run: () => {
        b.comment(`CUTOUT ${co.id} ${co.hint} AREA ${area.toFixed(2)} ${clear ? "CLEARED" : "PROFILE WITH TABS"}`);
        noteLeftover(region, `cutout ${co.id}`, co.id, anchor, router);
        if (clear) {
          if (!clearRegion(env, region, zThrough, "cutout").ok) {
            addFinding(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: cutout ${co.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, co.id));
          }
        } else {
          for (const ring of offsetPolys(region, -TOOL.radius)) {
            const res = profile(env, windForClimb(ring, mat.climb), zThrough, tabTh, -t, "cutout", minTabsFor(perim));
            if (res.tabsPlaced < res.tabsWanted) fewTabsOn.push(`cutout ${co.id}`);
          }
        }
      },
    });
  }

  // ---------------- outline ----------------
  const outlinePoly = ccwRing(tr(tessellateLoop(plate.outline)));
  previewLoops.unshift(outlinePoly);
  regions.push({ id: "outline", polygon: outlinePoly, mode: "tabs" });

  // run everything in order
  const start: Pt = [offX, offY];
  for (const t1 of orderTasks(pocketTasks, start)) t1.run();
  for (const t1 of orderTasks(holeTasks, start)) t1.run();
  for (const t1 of orderTasks(cutTasks, start)) t1.run();
  b.comment("OUTLINE LAST WITH TABS");
  // the outline ring bounds the part (kept material inside): CW is climb with M3
  let outlinePlaced = 0;
  let outlineWanted = 0;
  const outlineRings = offsetPolys([outlinePoly], TOOL.radius);
  const biggest = [...outlineRings].sort((p, q) => Math.abs(signedArea(q)) - Math.abs(signedArea(p)))[0];
  if (!biggest) return emptyPlan([mkFinding("cam_outline", "error", "The outline couldn't be offset for the bit.", "Check the outline for self-intersections.", null, "outline")]);
  {
    const res = profile(env, wound(simplifyRing(biggest), !mat.climb), zThrough, tabTh, -t, "profile");
    outlinePlaced = res.tabsPlaced;
    outlineWanted = res.tabsWanted;
  }
  if (outlinePlaced < MIN_OUTLINE_TABS) {
    addFinding(
      mkFinding("cam_part_too_small", "error", `The part is too small to be held while it is cut: only ${outlinePlaced} tab${outlinePlaced === 1 ? "" : "s"} fit on the outline, and an upcut bit lifts a loose part. The program needs at least ${MIN_OUTLINE_TABS}.`, "Make the part bigger (about 1.5 in or more across), or cut it out of a larger piece with a hand saw.", null, "outline"),
    );
  } else if (outlinePlaced < outlineWanted) {
    addFinding(mkFinding("cam_few_tabs", "warning", `Only ${outlinePlaced} of ${outlineWanted} tabs fit on the outline (the part is small, mostly curves, or the tab ramps need straight runs). Hold the part down with tape as well.`, "Use double-sided tape under small parts, and expect to deburr the tab spots.", null, "outline"));
  }
  if (fewTabsOn.length > 0) {
    addFinding(mkFinding("cam_few_tabs", "warning", `Fewer tabs than planned on ${fewTabsOn.length === 1 ? fewTabsOn[0] : `${fewTabsOn.length} features (${fewTabsOn.slice(0, 4).join(", ")}${fewTabsOn.length > 4 ? ", ..." : ""})`}: a slug may come loose at the end of the cut.`, "Watch the last pass; keep the vacuum on.", null, null));
  }
  if (cornersLeft > 0) {
    addFinding(mkFinding("cam_corner_radius", "info", `${cornersLeft} sharp inside corner${cornersLeft === 1 ? "" : "s"} will come out rounded to R${TOOL.radius} (the bit radius).`, null, null, null));
  }

  // ---------------- output ----------------
  const tabNote = tabTh !== null ? `${fmtIn(tabTh)} IN TABS` : "NO TABS";
  const header = [
    `JOB ${options.jobName}`,
    `MATERIAL ${mat.label} ${fmtIn(t)} IN THICK`,
    `STOCK ${sheet.x.toFixed(2)} X ${sheet.y.toFixed(2)} IN, PART OFFSET ${offX.toFixed(4)} ${offY.toFixed(4)}`,
    "ZERO = FRONT-LEFT CORNER TOP OF STOCK (G54)",
    `TOOL ${TOOL.name} 0.125 IN, ${mat.rpm} RPM`,
    `FEED ${mat.feed} IPM RAMP ${mat.rampFeed} DOC ${mat.doc}, ${tabNote}`,
    `SPEED SCALE FEED ${mat.feedScale} DOC ${mat.docScale}`,
    "VERIFY ON SCRAP BEFORE CUTTING THE REAL PART",
  ];
  const out = post(b.items, { comments: header, rpm: mat.rpm, parkY: sheet.y }, mat.rampFeed);
  const filename = `${options.jobName}.${GCODE_EXTENSION}`;
  const clampedFits = fitClampFindings(options.fits).length > 0;
  const program: CamProgram = {
    setup: "plate",
    filename,
    gcode: out.gcode,
    setupNotes: [
      `Cut a sheet of ${mat.label}, ${fmtIn(t)} in thick, at least ${sheet.x.toFixed(2)} x ${sheet.y.toFixed(2)} in.`,
      `Clamp it on the EDGES only. Clamps may bite at most ${CLAMPS.bite} in; the whole ${CLAMPS.band} in strip along each edge is the clamp zone and is never cut.`,
      "Zero (G54): probe the FRONT-LEFT corner of the sheet and the TOP of the sheet (touch probe).",
      `Load the 1/8 in single-flute O-flute upcut bit, 1/4 in collet, stick-out as short as you can. Spindle ${mat.rpm} RPM (the program starts it).`,
      "Vacuum (M7) and air (M8) start automatically after the spindle.",
      ...mat.notes.map((n) => n.charAt(0) + n.slice(1).toLowerCase()),
      "Run an air cut first, then the real cut. Verify feeds on scrap: this program has not been proven on your machine yet.",
      tabTh !== null ? `When it finishes the part and slugs are held by ${fmtIn(tabTh)} in tabs: cut or snap the tabs, then file them flush.` : "No tabs.",
      ...(outlinePlaced < outlineWanted ? [`Small part: only ${outlinePlaced} tabs hold it. Put double-sided tape under it too and watch the last pass.`] : []),
      ...cutNotes,
      ...(clampedFits ? [`Fit corrections are limited to +-${FIT_LIMIT} in in the program. Check the numbers you entered.`] : [`Fit corrections are applied up to +-${FIT_LIMIT} in.`]),
    ],
    stats: out.stats,
  };
  const preview = previewFrom(b.items, sheet, CLAMPS.band, previewLoops.map((p) => [...p, p[0] as Pt]));
  const spec: ProgramSpec = {
    setup: "plate",
    filename,
    form: "plate",
    material: options.material,
    thickness: t,
    stock: sheet,
    band: CLAMPS.band,
    tubeKeepOut: null,
    throughBottom: zThrough,
    tabTop: tabTh !== null ? -t + tabTh : null,
    safeZ: HEIGHTS.safeZ,
    zOffset: 0,
    overcut: HEIGHTS.overcut,
    feeds: { cut: mat.feed, ramp: mat.rampFeed },
    rpm: mat.rpm,
    rampAngleDeg: mat.rampAngleDeg,
    tabRampDeg: TABS.downAngleDeg,
    tabHeight: tabTh ?? undefined,
    doc: mat.doc,
    toolRadius: TOOL.radius,
    regions,
    outline: outlinePoly,
    minAllowedZ: zThrough,
    allowFewTabs: findings.some((x) => x.code === "cam_few_tabs"),
  };
  for (const g of regions) if (uncutIds.has(g.id)) g.skipCoverage = true;
  const ok = !findings.some((x) => x.severity === "error");
  return {
    result: { ok, findings, stock: { kind: "sheet", x: sheet.x, y: sheet.y, z: t, partOffset: [offX, offY] }, programs: [program], preview: [preview] },
    specs: [spec],
    breakdowns: [out.breakdown],
  };
}
