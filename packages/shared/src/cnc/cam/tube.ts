/**
 * CAM for 6061 box tube on the side-clamped tube jig: one program per face that has features.
 * Per face the frame is: X along the tube from the start end (against the jig stop), Y from the
 * face's front edge (fence side). The toolpath is built in the FACE frame (Z0 = top of the face being cut) and the post
 * adds the tube size to every Z, because the machine is zeroed on the TOP OF THE TUBE BOARD (README section 3, the
 * lead's decision for review M4): the face being cut sits at Z = the tube size as it lies on the board.
 * Everything is cleared (no slugs, no tabs): a slug just drops into the hollow tube.
 * Through-wall depth = wall + 0.03 (HEIGHTS.tubeOvercut).
 */
import { CAM_TOL, HEIGHTS, HELIX_ONLY_MAX_DIAMETER, MACHINE, MIN_HOLE_DIAMETER, TAP_8_32_DIAMETER, TAP_8_32_TOLERANCE, TOOL } from "../machine";
import { effectiveMaterial } from "../materials";
import type { Features, GeometryReport } from "../report";
import type { CamOptions, CamProgram, CamResult, Finding } from "../types";
import type { ProgramSpec, ThroughRegion } from "../verify/spec";
import { PathBuilder } from "./builder";
import { leftover, mkFinding, orderTasks, previewFrom } from "./common";
import type { Task } from "./common";
import { circlePoly, differencePolys, tessellateLoop, wound } from "./geom";
import type { Pt } from "./geom";
import { boreHole, clearRegion, helixRevs, spotMark } from "./ops";
import type { OpEnv } from "./ops";
import { emptyPlan, fmtIn } from "./plate";
import type { CamPlan } from "./plate";
import { GCODE_EXTENSION, post } from "./post";
import { CLAMP_CHECK, endSwapPoint, isFarEndX, tubeStepInstruction, tubeSteps, tubeSetupShort } from "../tubeSetup";
import type { TubeStep } from "../tubeSetup";

const n3 = (x: number): string => x.toFixed(3);
/** Rounded tube corners: keep features this far from a face edge. DERIVED: 1x2 tube outer radius is about 1/8. */
const FACE_EDGE_MARGIN = 0.125;
/** most helix turns a hole may need (same limit as plates, review M7) */
const MAX_HELIX_REVS = 300;

interface Box {
  min: Pt;
  max: Pt;
  label: string;
  id: string;
  /** a hole is judged by its centre (a hole centred on the 1/2 in grid at x = 0.5 is fine), anything else by its whole box */
  isHole: boolean;
  center: Pt;
}

function featureBox(features: Features): Box[] {
  const out: Box[] = [];
  for (const h of features.holes) out.push({ min: [h.center[0] - h.diameter / 2, h.center[1] - h.diameter / 2], max: [h.center[0] + h.diameter / 2, h.center[1] + h.diameter / 2], label: `hole ${h.id}`, id: h.id, isHole: true, center: h.center });
  for (const c of features.cutouts) out.push({ min: [c.loop.bbox[0], c.loop.bbox[1]], max: [c.loop.bbox[2], c.loop.bbox[3]], label: `cutout ${c.id}`, id: c.id, isHole: false, center: [(c.loop.bbox[0] + c.loop.bbox[2]) / 2, (c.loop.bbox[1] + c.loop.bbox[3]) / 2] });
  for (const p of features.pockets) out.push({ min: [p.boundary.bbox[0], p.boundary.bbox[1]], max: [p.boundary.bbox[2], p.boundary.bbox[3]], label: `pocket ${p.id}`, id: p.id, isHole: false, center: [(p.boundary.bbox[0] + p.boundary.bbox[2]) / 2, (p.boundary.bbox[1] + p.boundary.bbox[3]) / 2] });
  return out;
}

/** "h1, h2 and 3 more" for a finding that groups many features. */
function nameList(ids: string[]): string {
  return ids.length <= 4 ? ids.join(", ") : `${ids.slice(0, 4).join(", ")} and ${ids.length - 4} more`;
}

export function camTube(report: GeometryReport, options: CamOptions): CamPlan {
  const tube = report.tube;
  const mat = effectiveMaterial(options.material, options.speed);
  if (!tube) return emptyPlan([mkFinding("cam_no_tube", "error", "No tube geometry in the report.", "Re-run the analysis.", null, null)]);
  if (mat.form !== "tube") return emptyPlan([mkFinding("material_mismatch", "error", `A tube can't be cut as ${mat.label}.`, "Pick '6061 box tube'.", null, null)]);
  if (tube.length > MACHINE.maxTubeLength) {
    return emptyPlan([mkFinding("part_too_big", "error", `Tube is ${n3(tube.length)} in long; the jig holds ${MACHINE.maxTubeLength} in.`, "Use a shorter tube.", null, null)]);
  }
  if (Math.max(tube.width, tube.height) > MACHINE.maxTubeSize + 0.01) {
    return emptyPlan([mkFinding("part_too_big", "error", `The tube is ${tube.width} x ${tube.height} in. The machine height was only checked for tube up to ${MACHINE.maxTubeSize} in (the program is zeroed on the tube board, so the bit would have to travel higher).`, "Use a tube no bigger than 2 in.", null, null)]);
  }
  const findings: Finding[] = [];
  const programs: CamProgram[] = [];
  const preview: CamResult["preview"] = [];
  const specs: ProgramSpec[] = [];
  const breakdowns: Record<string, number>[] = [];
  const zThrough = -(tube.wall + HEIGHTS.tubeOvercut);
  const filenames = new Set<string>();

  // Holes whose centre is in the last tubeKeepOutEnd of the tube are cut in their OWN programs after an END-SWAP (the tube
  // turned end for end, the far end on the stop), so they are measured from the stop like start-end holes (tubeSetup.ts).
  // The keep-out is not relaxed: a hand-cut tube is not the exact length, so those holes are never cut from the start stop.
  interface Job { step: TubeStep; face: (typeof tube.faces)[number]; features: Features }
  const nearJobs: Job[] = [];
  const farJobs: Job[] = [];
  for (const face of tube.faces) {
    const far = face.features.holes.filter((h) => isFarEndX(h.center[0], tube.length));
    const near: Features = { ...face.features, holes: face.features.holes.filter((h) => !isFarEndX(h.center[0], tube.length)) };
    const nearEmpty = near.holes.length + near.cutouts.length + near.pockets.length === 0;
    if (!nearEmpty || far.length === 0) nearJobs.push({ step: { face: face.face, farEnd: false }, face, features: near });
    if (far.length > 0) {
      const holes = far.map((h) => ({ ...h, center: endSwapPoint(h.center, tube.length, face.faceWidth) }));
      farJobs.push({ step: { face: face.face, farEnd: true }, face, features: { ...face.features, holes, cutouts: [], pockets: [] } });
    }
  }
  const order = tubeSteps(nearJobs.map((j) => j.step.face), farJobs.map((j) => j.step.face));
  const jobs: Job[] = order.map((st) => (st.farEnd ? farJobs : nearJobs).find((j) => j.step.face === st.face) as Job);

  // Programs always run in the fixed order (tubeSetup.ts), whatever order the report lists them in.
  let prevStep: TubeStep | null = null;
  for (const { step, face, features: f } of jobs) {
    const b = new PathBuilder(mat.feed, mat.feed);
    const env: OpEnv = { b, mat };
    const farEnd = step.farEnd;
    const label = farEnd ? `${face.face} (far end)` : face.face;
    const regions: ThroughRegion[] = [];
    const loops: Pt[][] = [];
    let cornersLeft = 0;
    // keep-out + face edge findings, one line per kind with the list of features
    const keepOut: string[] = [];
    const nearCorner: string[] = [];
    for (const bx of featureBox(f)) {
      const lo = bx.isHole ? bx.center[0] : bx.min[0];
      const hi = bx.isHole ? bx.center[0] : bx.max[0];
      if (lo < MACHINE.tubeKeepOutStart || hi > tube.length - MACHINE.tubeKeepOutEnd) keepOut.push(bx.label);
      if (bx.min[1] < FACE_EDGE_MARGIN || bx.max[1] > face.faceWidth - FACE_EDGE_MARGIN) nearCorner.push(bx.label);
    }
    if (keepOut.length > 0) {
      findings.push(mkFinding("tube_keepout", "warning", `${label} face: ${keepOut.length} feature${keepOut.length === 1 ? "" : "s"} (${nameList(keepOut)}) reach${keepOut.length === 1 ? "es" : ""} into the jig keep-out (first ${MACHINE.tubeKeepOutStart} in or last ${MACHINE.tubeKeepOutEnd} in of the tube).`, "Move them inward, or drill them by hand.", null, null));
    }
    if (nearCorner.length > 0) {
      findings.push(mkFinding("tube_near_corner", "warning", `${label} face: ${nearCorner.length} feature${nearCorner.length === 1 ? " is" : "s are"} (${nameList(nearCorner)}) closer than ${FACE_EDGE_MARGIN} in to the rounded tube corner; the bit will ride off the flat.`, "Move them toward the middle of the face.", null, null));
    }
    const tasks: Task[] = [];
    for (const hole of f.holes) {
      const c = hole.center;
      const dia = hole.diameter;
      loops.push(circlePoly(c, dia / 2));
      const zb = hole.through ? zThrough : -hole.bottomDepth;
      if (dia < MIN_HOLE_DIAMETER) {
        tasks.push({
          anchor: c,
          tier: hole.topDepth,
          run: () => {
            findings.push(
              options.spotSmallHoles || Math.abs(dia - TAP_8_32_DIAMETER) <= TAP_8_32_TOLERANCE
                ? mkFinding("cam_hand_drill", "warning", `${label} face hole ${hole.id} (Ø${n3(dia)} in) is too small for the 1/8 in bit: the program only marks the spot. Drill it by hand.`, "Drill it by hand at the dimple.", c, hole.id)
                : mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${label} face hole ${hole.id} (Ø${n3(dia)} in) is narrower than the 1/8 in bit.`, "Drill it by hand.", c, hole.id),
            );
            if (options.spotSmallHoles) spotMark(env, c);
          },
        });
        continue;
      }
      const rFinal = (dia - TOOL.diameter) / 2;
      if (dia <= HELIX_ONLY_MAX_DIAMETER && helixRevs(rFinal, -zb, mat) > MAX_HELIX_REVS) {
        findings.push(mkFinding("cam_hole_too_small_deep", "error", `Can't be machined safely: ${label} face hole ${hole.id} (Ø${n3(dia)} in) is so close to the bit size that the ramp angle would take ${helixRevs(rFinal, -zb, mat)} turns.`, "Make the hole at least Ø0.17 in, or drill it by hand.", c, hole.id));
        continue;
      }
      if (hole.through) regions.push({ id: hole.id, polygon: circlePoly(c, dia / 2), mode: "clear" });
      tasks.push({
        anchor: c,
        tier: hole.topDepth,
        run: () => {
          b.comment(`HOLE ${hole.id} DIA ${dia.toFixed(3)}`);
          boreHole(env, c, dia, zb, HELIX_ONLY_MAX_DIAMETER, "hole");
        },
      });
    }
    for (const co of f.cutouts) {
      const region = [wound(tessellateLoop(co.loop), true)];
      loops.push(...region);
      for (const rg of region) regions.push({ id: co.id, polygon: rg, mode: "clear" });
      const anchor: Pt = [co.loop.bbox[0], co.loop.bbox[1]];
      tasks.push({
        anchor,
        tier: co.topDepth,
        run: () => {
          b.comment(`CUTOUT ${co.id} ${co.hint}`);
          const lo = leftover(region);
          if (lo.unreachable) findings.push(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${label} face cutout ${co.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, co.id));
          else {
            if (lo.bigLeftover > CAM_TOL.leftoverArea) findings.push(mkFinding("cam_uncut_material", "warning", `Part of ${label} face cutout ${co.id} (${lo.bigLeftover.toFixed(4)} sq in) is narrower than the bit and stays uncut.`, "Widen the narrow part.", anchor, co.id));
            cornersLeft += lo.corners;
            clearRegion(env, region, zThrough, "cutout");
          }
        },
      });
    }
    for (const pk of [...f.pockets].sort((p, q) => p.topDepth - q.topDepth || p.depth - q.depth)) {
      const boundary = wound(tessellateLoop(pk.boundary), true);
      const islands = pk.islands.map((il) => wound(tessellateLoop(il), false));
      const region = islands.length ? differencePolys([boundary], islands) : [boundary];
      loops.push(boundary);
      const anchor: Pt = [pk.boundary.bbox[0], pk.boundary.bbox[1]];
      tasks.push({
        anchor,
        tier: pk.topDepth,
        run: () => {
          b.comment(`POCKET ${pk.id} DEPTH ${pk.depth.toFixed(3)}`);
          if (!clearRegion(env, region, -pk.depth, "pocket").ok) findings.push(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${label} face pocket ${pk.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, pk.id));
        },
      });
    }
    // shallow features before the deeper ones that sit on their floor
    for (const t1 of orderTasks(tasks, [0, 0])) t1.run();
    if (cornersLeft > 0) findings.push(mkFinding("cam_corner_radius", "info", `${label} face: ${cornersLeft} sharp inside corner(s) come out R${TOOL.radius}.`, null, null, null));

    const stock = { x: tube.length, y: face.faceWidth };
    /** height of the face being cut above the tube board as the tube lies: Z of the face in the program */
    const faceZ = face.face === "top" || face.face === "bottom" ? tube.height : tube.width;
    const filename = `${options.jobName}-${face.face}${farEnd ? "-farend" : ""}.${GCODE_EXTENSION}`;
    if (filenames.has(filename)) continue;
    filenames.add(filename);
    const faceZtxt = fmtIn(faceZ);
    const header = [
      `JOB ${options.jobName} ${face.face} FACE${farEnd ? " FAR END" : ""}`,
      `MATERIAL ${mat.label} WALL ${fmtIn(tube.wall)} IN, TUBE ${tube.width} X ${tube.height} X ${tube.length.toFixed(2)}`,
      "Z0 = TOP OF THE TUBE BOARD, NOT THE TUBE. IF YOU ZEROED ON THE TUBE, STOP",
      `THE ${face.face.toUpperCase()} FACE BEING CUT IS AT Z = ${faceZtxt}, SAFE Z = ${fmtIn(faceZ + HEIGHTS.safeZ)}`,
      farEnd ? "X0 = STOP FACE = FAR END OF THE TUBE AFTER END-SWAP, Y0 = FENCE EDGE" : "X0 = STOP FACE = LEFT END OF TUBE, Y0 = FENCE EDGE",
      tubeSetupShort(face.face, farEnd),
      `TOOL ${TOOL.name} 0.125 IN, ${mat.rpm} RPM`,
      `FEED ${mat.feed} IPM RAMP ${mat.rampFeed} DOC ${mat.doc}`,
      `SPEED SCALE FEED ${mat.feedScale} DOC ${mat.docScale}`,
      "VERIFY ON SCRAP BEFORE CUTTING THE REAL PART",
    ];
    const out = post(b.items, { comments: header, rpm: mat.rpm, parkY: stock.y, zOffset: faceZ }, mat.rampFeed);
    breakdowns.push(out.breakdown);
    const clamps = options.clampX ?? [...MACHINE.tubeClampX];
    programs.push({
      setup: label,
      filename,
      gcode: out.gcode,
      setupNotes: [
        tubeStepInstruction(step, prevStep),
        `Zero (G54): X0 = the stop face (${farEnd ? "the FAR end after the end-swap" : "the tube's left end"}), Y0 = the fence edge, Z0 = the TOP OF THE TUBE BOARD, not the tube. If you zeroed on the tube, stop and zero again. The ${face.face} face being cut is at Z = ${faceZtxt} in this program.`,
        "Z0 stays on the board when you flip the tube: do not re-zero on the tube. Check that the tube size really is " + `${faceZtxt} in with calipers (the program goes ${HEIGHTS.tubeOvercut} in past the wall).`,
        `Features reach through the wall (${tube.wall} in) into the hollow tube; the bit goes ${HEIGHTS.tubeOvercut} in past the wall.`,
        `Side clamps: ${options.clampX ? "put them at" : "they start at"} X = ${clamps.join(", ")} in from the stop. They press the tube's sides. The whole top face is cut. ${CLAMP_CHECK}`,
        ...mat.notes.map((n) => n.charAt(0) + n.slice(1).toLowerCase()),
        jobs.length > 1 ? `This tube has ${jobs.length} programs (one per face${farJobs.length > 0 ? ", then the far-end holes after the END-SWAP" : ""}). Flip the tube for the next one; Z0 stays on the tube board.` : "One face only.",
        "Run an air cut first. Verify feeds on scrap.",
      ],
      stats: out.stats,
    });
    preview.push(previewFrom(b.items, stock, 0, loops.map((p) => [...p, p[0] as Pt])));
    prevStep = step;
    specs.push({
      setup: label,
      filename,
      form: "tube",
      material: options.material,
      thickness: tube.wall,
      stock,
      band: null,
      tubeKeepOut: { start: MACHINE.tubeKeepOutStart, end: MACHINE.tubeKeepOutEnd },
      throughBottom: zThrough,
      tabTop: null,
      safeZ: HEIGHTS.safeZ,
      zOffset: faceZ,
      overcut: HEIGHTS.tubeOvercut,
      feeds: { cut: mat.feed, ramp: mat.rampFeed },
      rpm: mat.rpm,
      rampAngleDeg: mat.rampAngleDeg,
      doc: mat.doc,
      toolRadius: TOOL.radius,
      regions,
      outline: [[0, 0], [tube.length, 0], [tube.length, face.faceWidth], [0, face.faceWidth]],
      minAllowedZ: zThrough,
    });
  }
  const ok = !findings.some((x) => x.severity === "error");
  return { result: { ok, findings, stock: { kind: "tube", x: tube.length, y: tube.width, z: tube.height, partOffset: [0, 0] }, programs, preview }, specs, breakdowns };
}
