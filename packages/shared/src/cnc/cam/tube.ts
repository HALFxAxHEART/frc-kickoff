/**
 * CAM for 6061 box tube on the side-clamped tube jig: one program per face that has features.
 * Per face the frame is: X along the tube from the start end (against the jig stop), Y from the
 * face's front edge (fence side), Z0 = top face of the tube. Everything is cleared (no slugs, no
 * tabs): a slug just drops into the hollow tube. Through-wall depth = wall + 0.012.
 */
import { CAM_TOL, HEIGHTS, HELIX_ONLY_MAX_DIAMETER, MACHINE, MIN_HOLE_DIAMETER, TOOL } from "../machine";
import { effectiveMaterial } from "../materials";
import type { Features, GeometryReport } from "../report";
import type { CamOptions, CamProgram, CamResult, Finding } from "../types";
import type { ProgramSpec, ThroughRegion } from "../verify/spec";
import { PathBuilder } from "./builder";
import { leftover, mkFinding, orderTasks, previewFrom } from "./common";
import type { Task } from "./common";
import { circlePoly, differencePolys, offsetPolys, polysArea, tessellateLoop, wound } from "./geom";
import type { Pt } from "./geom";
import { boreHole, clearRegion, spotMark } from "./ops";
import type { OpEnv } from "./ops";
import { emptyPlan } from "./plate";
import type { CamPlan } from "./plate";
import { GCODE_EXTENSION, post } from "./post";

const n3 = (x: number): string => x.toFixed(3);
/** Rounded tube corners: keep features this far from a face edge. DERIVED: 1x2 tube outer radius is about 1/8. */
const FACE_EDGE_MARGIN = 0.125;

const FACE_UP_NOTE: Record<string, string> = {
  top: "the TOP face (the 2 in wide face for a 2x1) UP",
  bottom: "the BOTTOM face UP (flip the tube over from the top-face job)",
  front: "the FRONT face UP (the tube on its side)",
  back: "the BACK face UP (the tube on its other side)",
};

function featureBox(features: Features): { min: Pt; max: Pt; label: string }[] {
  const out: { min: Pt; max: Pt; label: string }[] = [];
  for (const h of features.holes) out.push({ min: [h.center[0] - h.diameter / 2, h.center[1] - h.diameter / 2], max: [h.center[0] + h.diameter / 2, h.center[1] + h.diameter / 2], label: `hole ${h.id}` });
  for (const c of features.cutouts) out.push({ min: [c.loop.bbox[0], c.loop.bbox[1]], max: [c.loop.bbox[2], c.loop.bbox[3]], label: `cutout ${c.id}` });
  for (const p of features.pockets) out.push({ min: [p.boundary.bbox[0], p.boundary.bbox[1]], max: [p.boundary.bbox[2], p.boundary.bbox[3]], label: `pocket ${p.id}` });
  return out;
}

export function camTube(report: GeometryReport, options: CamOptions): CamPlan {
  const tube = report.tube;
  const mat = effectiveMaterial(options.material, options.speed);
  if (!tube) return emptyPlan([mkFinding("cam_no_tube", "error", "No tube geometry in the report.", "Re-run the analysis.", null, null)]);
  if (mat.form !== "tube") return emptyPlan([mkFinding("material_mismatch", "error", `A tube can't be cut as ${mat.label}.`, "Pick '6061 box tube'.", null, null)]);
  if (tube.length > MACHINE.maxTubeLength) {
    return emptyPlan([mkFinding("part_too_big", "error", `Tube is ${n3(tube.length)} in long; the jig holds ${MACHINE.maxTubeLength} in.`, "Use a shorter tube.", null, null)]);
  }
  const findings: Finding[] = [];
  const programs: CamProgram[] = [];
  const preview: CamResult["preview"] = [];
  const specs: ProgramSpec[] = [];
  const breakdowns: Record<string, number>[] = [];
  const zThrough = -(tube.wall + HEIGHTS.overcut);
  const filenames = new Set<string>();

  for (const face of tube.faces) {
    const b = new PathBuilder(mat.feed, mat.feed);
    const env: OpEnv = { b, mat };
    const f = face.features;
    const regions: ThroughRegion[] = [];
    const loops: Pt[][] = [];
    let cornersLeft = 0;
    // keep-out + face edge findings
    for (const bx of featureBox(f)) {
      if (bx.min[0] < MACHINE.tubeKeepOutStart || bx.max[0] > tube.length - MACHINE.tubeKeepOutEnd) {
        findings.push(mkFinding("tube_keepout", "warning", `${face.face} face: ${bx.label} reaches into the jig keep-out (first ${MACHINE.tubeKeepOutStart} in or last ${MACHINE.tubeKeepOutEnd} in of the tube).`, "Move it inward, or drill it by hand.", bx.min, null));
      }
      if (bx.min[1] < FACE_EDGE_MARGIN || bx.max[1] > face.faceWidth - FACE_EDGE_MARGIN) {
        findings.push(mkFinding("tube_near_corner", "warning", `${face.face} face: ${bx.label} is closer than ${FACE_EDGE_MARGIN} in to the rounded tube corner; the bit will ride off the flat.`, "Move it toward the middle of the face.", bx.min, null));
      }
    }
    const tasks: Task[] = [];
    for (const hole of f.holes) {
      const c = hole.center;
      const dia = hole.diameter;
      loops.push(circlePoly(c, dia / 2));
      const z0 = -hole.topDepth;
      const zb = hole.through ? zThrough : -hole.bottomDepth;
      if (dia < MIN_HOLE_DIAMETER) {
        tasks.push({
          anchor: c,
          run: () => {
            findings.push(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${face.face} face hole ${hole.id} (Ø${n3(dia)} in) is narrower than the 1/8 in bit.`, options.spotSmallHoles ? "Drill it by hand; the G-code marks the spot." : "Drill it by hand.", c, hole.id));
            if (options.spotSmallHoles) spotMark(env, c, z0);
          },
        });
        continue;
      }
      if (hole.through) regions.push({ id: hole.id, polygon: circlePoly(c, dia / 2), mode: "clear" });
      tasks.push({
        anchor: c,
        run: () => {
          b.comment(`HOLE ${hole.id} DIA ${dia.toFixed(3)}`);
          boreHole(env, c, dia, z0, zb, HELIX_ONLY_MAX_DIAMETER, "hole");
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
        run: () => {
          b.comment(`CUTOUT ${co.id} ${co.hint}`);
          const lo = leftover(region);
          if (lo.unreachable) findings.push(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${face.face} face cutout ${co.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, co.id));
          else {
            if (lo.bigLeftover > CAM_TOL.leftoverArea) findings.push(mkFinding("cam_uncut_material", "warning", `Part of ${face.face} face cutout ${co.id} (${lo.bigLeftover.toFixed(4)} sq in) is narrower than the bit and stays uncut.`, "Widen the narrow part.", anchor, co.id));
            cornersLeft += lo.corners;
            clearRegion(env, region, -co.topDepth, zThrough, "cutout");
          }
        },
      });
    }
    for (const pk of f.pockets) {
      const boundary = wound(tessellateLoop(pk.boundary), true);
      const islands = pk.islands.map((il) => wound(tessellateLoop(il), false));
      const region = islands.length ? differencePolys([boundary], islands) : [boundary];
      loops.push(boundary);
      const anchor: Pt = [pk.boundary.bbox[0], pk.boundary.bbox[1]];
      tasks.push({
        anchor,
        run: () => {
          b.comment(`POCKET ${pk.id} DEPTH ${pk.depth.toFixed(3)}`);
          if (!clearRegion(env, region, -pk.topDepth, -pk.depth, "pocket").ok) findings.push(mkFinding("cam_narrower_than_bit", "error", `Can't be machined: ${face.face} face pocket ${pk.id} is narrower than the 1/8 in bit.`, "Make it wider than 0.14 in.", anchor, pk.id));
        },
      });
    }
    for (const t1 of orderTasks(tasks, [0, 0])) t1.run();
    if (cornersLeft > 0) findings.push(mkFinding("cam_corner_radius", "info", `${face.face} face: ${cornersLeft} sharp inside corner(s) come out R${TOOL.radius}.`, null, null, null));

    const stock = { x: tube.length, y: face.faceWidth };
    const faceHeight = face.face === "top" || face.face === "bottom" ? tube.height : tube.width;
    const filename = `${options.jobName}-${face.face}.${GCODE_EXTENSION}`;
    if (filenames.has(filename)) continue;
    filenames.add(filename);
    const header = [
      `JOB ${options.jobName} ${face.face} FACE`,
      `MATERIAL ${mat.label} WALL ${tube.wall.toFixed(4)} IN, TUBE ${tube.width} X ${tube.height} X ${tube.length.toFixed(2)}`,
      `X0 = START END AGAINST THE STOP, Y0 = FRONT EDGE OF THE ${face.face.toUpperCase()} FACE AT THE FENCE`,
      "ZERO = TOP OF THE FACE BEING CUT (G54)",
      `TOOL ${TOOL.name} 0.125 IN, ${mat.rpm} RPM`,
      `FEED ${mat.feed} IPM RAMP ${mat.rampFeed} DOC ${mat.doc}`,
      `SPEED SCALE FEED ${mat.feedScale} DOC ${mat.docScale}`,
      "VERIFY ON SCRAP BEFORE CUTTING THE REAL PART",
    ];
    const out = post(b.items, { comments: header, rpm: mat.rpm, parkY: stock.y }, mat.rampFeed);
    breakdowns.push(out.breakdown);
    programs.push({
      setup: face.face,
      filename,
      gcode: out.gcode,
      setupNotes: [
        `Put the tube on the tube board with ${FACE_UP_NOTE[face.face] ?? `the ${face.face} face up`}, pushed against the stop at the start end, side against the fence. Clamp the SIDES only.`,
        "Zero (G54): X0 = start end of the tube (against the stop), Y0 = the face's front edge (fence side), Z0 = TOP of the tube face being cut.",
        "Re-zero Z on the top of the tube every time you flip it.",
        `Features reach through the wall (${tube.wall} in) into the hollow tube; the bit goes ${HEIGHTS.overcut} in past the wall.`,
        ...mat.notes.map((n) => n.charAt(0) + n.slice(1).toLowerCase()),
        tube.faces.length > 1 ? `This tube has ${tube.faces.length} programs (one per face). Flip the tube for the next face, re-zero Z on top.` : "One face only.",
        "Run an air cut first. Verify feeds on scrap.",
      ],
      stats: out.stats,
    });
    preview.push(previewFrom(b.items, stock, 0, loops.map((p) => [...p, p[0] as Pt])));
    specs.push({
      setup: face.face,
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
      feeds: { cut: mat.feed, ramp: mat.rampFeed },
      rpm: mat.rpm,
      rampAngleDeg: mat.rampAngleDeg,
      doc: mat.doc,
      toolRadius: TOOL.radius,
      regions,
      outline: [[0, 0], [tube.length, 0], [tube.length, face.faceWidth], [0, face.faceWidth]],
      minAllowedZ: zThrough,
    });
    void faceHeight;
  }
  void offsetPolys;
  void polysArea;
  const ok = !findings.some((x) => x.severity === "error");
  return { result: { ok, findings, stock: { kind: "tube", x: tube.length, y: tube.width, z: tube.height, partOffset: [0, 0] }, programs, preview }, specs, breakdowns };
}
