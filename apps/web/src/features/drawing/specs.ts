/** What goes on the dimensioned drawing for each Intake Lab tab. All heights are the real ones (frame height included). */
import {
  analyzeArm,
  barContact,
  exitXIn,
  lieOf,
  straightShape,
  FRAME_BOX,
  MOTOR_SPECS,
  ROLLER_SURFACES,
  rotateAbout,
  slapdownGeometry,
  straightenerWalls,
  type ArmAnalysis,
  type DrawingDim,
  type DrawingSpec,
  type GamePiece,
  type Layer,
  type Pt,
  type Shape,
  type SlapdownConfig,
  type StraightenerConfig,
  rollerLie,
} from "@frckickoff/shared";
import type { LabState } from "../intake-lab/labState";

const layer = (name: string, color: number, dashed = false): Layer => ({ name, color, stroke: "#000000", dashed, shapes: [], points: [], texts: [] });
const line = (ax: number, ay: number, bx: number, by: number): Shape => ({ kind: "line", a: { x: ax, y: ay }, b: { x: bx, y: by } });
const box = (x0: number, x1: number, y0: number, y1: number): Shape => ({ kind: "poly", pts: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }] });
const circle = (c: Pt, r: number): Shape => ({ kind: "circle", c: { x: c.x, y: c.y }, r });
const n2 = (v: number) => (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);
const surfaceName = (id: string) => ROLLER_SURFACES.find((s) => s.id === id)?.label ?? id;
const motorName = (id: string) => MOTOR_SPECS.find((m) => m.id === id)?.label ?? id;
/** Seen with the front of the robot to the right: "under" rollers turn clockwise. */
const spinName = (passes: "under" | "over") => (passes === "under" ? "CW, piece under" : "CCW, piece over");

const ordinates = (points: Pt[]): DrawingDim[] => points.flatMap((at): DrawingDim[] => [{ kind: "ordinate", at, axis: "x" }, { kind: "ordinate", at, axis: "y" }]);

/** Heights stacked to the left of the drawing, and sizes stacked above it. */
function sideDims(opts: {
  xLeft: number;
  top: number;
  frameBottomIn: number;
  bumper: { depthIn: number; bottomIn: number; topIn: number };
  /** furthest forward point of anything on the intake */
  front: Pt;
  heights: { label: string; at: Pt }[];
}): DrawingDim[] {
  const { xLeft, top, bumper, front } = opts;
  const height = (label: string, at: Pt, gap: number): DrawingDim => ({ kind: "linear", a: { x: at.x, y: 0 }, b: at, axis: "y", offset: -(at.x - xLeft + gap), label: `${label} <>` });
  const dims: DrawingDim[] = [
    height("frame", { x: xLeft, y: opts.frameBottomIn }, 1.5),
    height("bumper bottom", { x: 0, y: bumper.bottomIn }, 3),
    height("bumper top", { x: 0, y: bumper.topIn }, 4.5),
    ...opts.heights.map((h, i) => height(h.label, h.at, 6 + i * 1.5)),
    { kind: "linear", a: { x: 0, y: bumper.topIn }, b: { x: bumper.depthIn, y: bumper.topIn }, axis: "x", offset: top - bumper.topIn + 1.5, label: "bumper <>" },
  ];
  if (front.x > bumper.depthIn + 0.005)
    dims.push({ kind: "linear", a: { x: bumper.depthIn, y: bumper.topIn }, b: front, axis: "x", offset: top - Math.max(bumper.topIn, front.y) + 3, label: "past bumper <>" });
  return dims;
}

const highest = (circles: { x: number; y: number; r: number }[]): Pt => circles.reduce<Pt>((best, c) => (c.y + c.r > best.y ? { x: c.x, y: c.y + c.r } : best), { x: 0, y: 0 });
const furthest = (circles: { x: number; y: number; r: number }[]): Pt => circles.reduce<Pt>((best, c) => (c.x + c.r > best.x ? { x: c.x + c.r, y: c.y } : best), { x: -Infinity, y: 0 });

const BLOCK_NOTE = "x = inches in front of the frame edge (negative = inside the robot). y = inches above the carpet.";

/** The piece's own sizes in words. */
const sizeText = (p: LabState["piece"]): string => {
  const [l, w, h] = [n2(p.lengthIn), n2(p.widthIn), n2(p.heightIn)];
  switch (p.kind) {
    case "ball":
      return `${l} in diameter`;
    case "football":
    case "tube":
      return `${l} in long, ${w} in across`;
    case "disc":
      return `${l} in across, ${h} in thick${p.holeIn ? `, ${n2(p.holeIn)} in hole` : ""}`;
    case "box":
      return `${l} x ${w} x ${h} in`;
    case "cone":
      return `${l} in tall, ${w} in base`;
  }
};

// ---------------------------------------------------------------- roller bars and 4-bar

export function rollerDrawing(view: LabState, arm: ArmAnalysis = analyzeArm(view.linkage, view.armDrive, view.bars, view.bumper, view.surfaces)): DrawingSpec {
  const radius = (id: string) => {
    const b = view.bars.find((x) => x.id === id);
    return b ? barContact(b, view.surfaces).radiusIn : 0;
  };
  const down = view.bars.map((b) => ({ id: b.id, x: b.xIn, y: b.yIn, r: radius(b.id) }));
  const l = view.linkage;
  const joints: [string, Pt, string][] = [
    ["A", l.a, "Driver pivot (motor), on robot"],
    ["B", l.b, "Follower pivot, on robot"],
    ["C", l.c, "Driver link to intake plate"],
    ["D", l.d, "Follower link to intake plate"],
  ];
  const pose = arm.feasible ? arm.samples[0]?.pose : undefined;
  const stowedPose = pose?.feasible ? pose : null;
  const up = stowedPose ? down.map((b) => ({ ...b, ...(stowedPose.bars.find((m) => m.id === b.id) ?? {}), r: b.r })) : [];
  const xLeft = Math.min(-6, ...[...down, ...up].map((b) => b.x - b.r), ...joints.map(([, p]) => p.x)) - 1;
  const front = furthest(down);
  const xRight = Math.max(front.x, view.bumper.depthIn) + 1;

  const carpet = layer("CARPET", 8);
  carpet.shapes.push(line(xLeft, 0, xRight, 0));
  const frame = layer("FRAME", 7);
  const topDown = highest(down);
  const edgeTop = Math.max(topDown.y, view.bumper.topIn);
  frame.shapes.push(line(0, 0, 0, edgeTop), line(xLeft, view.frameHeightIn, 0, view.frameHeightIn));
  frame.texts.push({ at: { x: 0.3, y: edgeTop - 0.5 }, text: "frame edge" });
  const bumper = layer("BUMPER", 5);
  bumper.shapes.push(box(0, view.bumper.depthIn, view.bumper.bottomIn, view.bumper.topIn));
  bumper.texts.push({ at: { x: 0.3, y: (view.bumper.bottomIn + view.bumper.topIn) / 2 - 0.5 }, text: "bumper" });
  frame.texts.push({ at: { x: xLeft + 0.3, y: view.frameHeightIn + 0.4 }, text: "frame bottom" });
  const rollers = layer("ROLLERS", 3);
  for (const b of view.bars) {
    const r = radius(b.id);
    rollers.shapes.push(circle({ x: b.xIn, y: b.yIn }, r));
    // wheels slid onto a tube: show the tube inside them
    if (b.wheelOdIn > b.tubeOdIn) rollers.shapes.push(circle({ x: b.xIn, y: b.yIn }, b.tubeOdIn / 2));
    rollers.texts.push({ at: { x: b.xIn + r * 0.75, y: b.yIn + r * 0.75 }, text: b.id });
  }
  const links = layer("LINKAGE", 30);
  links.shapes.push(line(l.a.x, l.a.y, l.c.x, l.c.y), line(l.b.x, l.b.y, l.d.x, l.d.y), line(l.c.x, l.c.y, l.d.x, l.d.y));
  for (const [id, p] of joints) {
    links.shapes.push(circle(p, 0.25));
    links.texts.push({ at: { x: p.x - 0.9, y: p.y + 0.4 }, text: id });
  }
  const stowed = layer("STOWED", 8, true);
  if (stowedPose) {
    stowed.shapes.push(...up.filter((b) => stowedPose.bars.some((m) => m.id === b.id)).map((b) => circle(b, b.r)));
    const highestFolded = highest(up);
    stowed.texts.push({ at: { x: highestFolded.x + 1.2, y: highestFolded.y - 1 }, text: "folded" });
    stowed.shapes.push(line(l.a.x, l.a.y, stowedPose.c.x, stowedPose.c.y), line(l.b.x, l.b.y, stowedPose.d.x, stowedPose.d.y), line(stowedPose.c.x, stowedPose.c.y, stowedPose.d.x, stowedPose.d.y));
  }

  const heights = [{ label: "height down", at: highest([...down, ...joints.map(([, p]) => ({ ...p, r: 0 }))]) }];
  if (stowedPose) heights.push({ label: "height folded", at: highest([...up, { ...stowedPose.c, r: 0 }, { ...stowedPose.d, r: 0 }, { ...l.a, r: 0 }, { ...l.b, r: 0 }]) });
  const top = Math.max(view.bumper.topIn, ...down.map((b) => b.y + b.r), ...joints.map(([, p]) => p.y));
  const length = (p: Pt, q: Pt) => n2(Math.hypot(q.x - p.x, q.y - p.y));
  const linkDim = (a: Pt, b: Pt, name: string, side: number): DrawingDim => ({ kind: "linear", a, b, axis: "aligned", offset: side, label: `${name} <>` });

  return {
    title: "Roller intake with 4-bar",
    fileName: "roller-intake",
    view: stowedPose ? "Side view, deployed. Folded dashed" : "Side view, deployed",
    geometry: [carpet, frame, bumper, rollers, links, stowed],
    dims: [
      ...ordinates([...down, ...joints.map(([, p]) => p)]),
      ...sideDims({ xLeft, top, frameBottomIn: view.frameHeightIn, bumper: view.bumper, front, heights }),
      linkDim(l.a, l.c, "A-C", 0.8),
      linkDim(l.b, l.d, "B-D", -0.8),
      linkDim(l.c, l.d, "C-D", -0.8),
    ],
    table: {
      heading: "Rollers and joints",
      columns: ["id", "what", "x", "y", "diameter", "surface", "ratio", "spin"],
      rows: [
        ...view.bars.map((b) => {
          const contact = barContact(b, view.surfaces);
          return [b.id, view.linkage.barsFixed.includes(b.id) ? "Roller, fixed to robot" : "Roller, on intake", n2(b.xIn), n2(b.yIn), n2(contact.radiusIn * 2), contact.surface.label, `${b.ratio}:1`, spinName(b.passes)];
        }),
        ...joints.map(([id, p, what]) => [id, what, n2(p.x), n2(p.y), "", "", id === "A" ? `${view.armDrive.ratio}:1 arm` : "", ""]),
      ],
    },
    notes: [
      BLOCK_NOTE,
      `Tested with ${view.piece.name}, ${rollerLie(view.piece, view.lie).label.toLowerCase()}: ${sizeText(view.piece)}, ${n2(view.piece.weightLb)} lb${view.piece.weightKnown ? "" : " (weight is a guess)"}.`,
      `Link lengths, pin to pin: A-C ${length(l.a, l.c)}, B-D ${length(l.b, l.d)}, C-D ${length(l.c, l.d)}, A-B ${length(l.a, l.b)}.`,
      `Roller motor ${motorName(view.rollerMotorId)}. Arm motor ${motorName(view.armDrive.motorId)}. Spin is as seen here, front of robot to the right.`,
      stowedPose ? "Side plates, belts and motors are not drawn." : "This linkage cannot make the whole move, so no folded position is drawn.",
    ],
  };
}

// ---------------------------------------------------------------- slap-down

/** "2025 Coral (pipe): 11.88 x 4.50 x 4.50 in, 1.45 lb" */
const pieceText = (p: GamePiece) => `${p.name}: ${n2(p.lengthIn)} x ${n2(p.widthIn)} x ${n2(p.heightIn)} in${p.holeIn > 0 ? `, ${n2(p.holeIn)} in hole` : ""}, ${n2(p.weightLb)} lb`;

export function slapDrawing(cfg: SlapdownConfig, lie = ""): DrawingSpec {
  const pivot = cfg.arm.pivot;
  const down = cfg.rollers.map((r) => ({ ...r, ...rotateAbout(pivot, r, cfg.arm.deployDeg) }));
  const up = cfg.rollers.map((r) => ({ ...r, ...rotateAbout(pivot, r, cfg.arm.stowDeg) }));
  const geometry = slapdownGeometry(cfg);
  const frameBox = cfg.frame ?? FRAME_BOX;
  const xLeft = Math.min(frameBox.x0, cfg.ramp.x0, ...[...down, ...up].map((r) => r.x - r.r), pivot.x) - 1;
  const front = furthest(down);
  const xRight = Math.max(front.x, cfg.bumper.depthIn) + 1;

  const carpet = layer("CARPET", 8);
  carpet.shapes.push(line(xLeft, 0, xRight, 0));
  const frame = layer("FRAME", 7);
  frame.shapes.push(box(frameBox.x0, frameBox.x1, frameBox.y0, frameBox.y1));
  const ramp = layer("RAMP", 6);
  ramp.shapes.push(box(cfg.ramp.x0, cfg.ramp.x1, cfg.ramp.y0, cfg.ramp.y1));
  const bumper = layer("BUMPER", 5);
  bumper.shapes.push(box(0, cfg.bumper.depthIn, cfg.bumper.bottomIn, cfg.bumper.topIn));
  frame.texts.push({ at: { x: frameBox.x0 + 0.6, y: (frameBox.y0 + frameBox.y1) / 2 - 0.5 }, text: "frame and modules" });
  ramp.texts.push({ at: { x: cfg.ramp.x0, y: cfg.ramp.y1 + 0.5 }, text: "ramp" });
  bumper.texts.push({ at: { x: 0.3, y: cfg.bumper.topIn - 1.5 }, text: "bumper" });
  const rollers = layer("ROLLERS", 3);
  const armLayer = layer("ARM", 30);
  for (const r of down) {
    rollers.shapes.push(circle(r, r.r));
    rollers.texts.push({ at: { x: r.x + r.r * 0.75, y: r.y + r.r * 0.75 }, text: r.id });
    if (Math.hypot(r.x - pivot.x, r.y - pivot.y) > 0.5) armLayer.shapes.push(line(pivot.x, pivot.y, r.x, r.y));
  }
  armLayer.shapes.push(circle(pivot, 0.35));
  const folded = layer("FOLDED", 8, true);
  folded.shapes.push(...up.map((r) => circle(r, r.r)));
  for (const r of up) if (Math.hypot(r.x - pivot.x, r.y - pivot.y) > 0.5) folded.shapes.push(line(pivot.x, pivot.y, r.x, r.y));

  // the arm angle is shown on the longest arm
  const tip = down.reduce((best, r) => (Math.hypot(r.x - pivot.x, r.y - pivot.y) > Math.hypot(best.x - pivot.x, best.y - pivot.y) ? r : best), down[0] ?? { x: pivot.x + 1, y: pivot.y, r: 0 });
  const fromDeg = (Math.atan2(tip.y - pivot.y, tip.x - pivot.x) * 180) / Math.PI;
  const reach = Math.hypot(tip.x - pivot.x, tip.y - pivot.y);

  const bodies = (list: typeof down) => [...list, { x: 0, y: cfg.bumper.topIn, r: 0 }, { x: frameBox.x0, y: frameBox.y1, r: 0 }];
  const top = Math.max(...down.map((r) => r.y + r.r), cfg.bumper.topIn, pivot.y);
  const heights = [
    { label: "height down", at: highest(bodies(down)) },
    { label: "height folded", at: highest(bodies(up)) },
  ];

  return {
    title: "Slap-down intake",
    fileName: "slap-down-intake",
    view: "Side view, arm down. Folded dashed",
    geometry: [carpet, frame, ramp, bumper, rollers, armLayer, folded],
    dims: [
      ...ordinates([...down, pivot]),
      ...sideDims({ xLeft, top, frameBottomIn: frameBox.y0, bumper: cfg.bumper, front, heights }),
      { kind: "angle", center: pivot, fromDeg, toDeg: fromDeg + (cfg.arm.stowDeg - cfg.arm.deployDeg), r: Math.max(2, reach * 0.45), label: "arm swing <>" },
      { kind: "leader", at: pivot, to: { x: pivot.x - 4, y: pivot.y - 2.5 }, text: "pivot" },
    ],
    table: {
      heading: "Rollers and pivot (arm down)",
      columns: ["id", "what", "x", "y", "diameter", "surface", "ratio", "spin"],
      rows: [
        ...down.map((r) => [r.id, r.label, n2(r.x), n2(r.y), n2(r.r * 2), surfaceName(r.surface), `${r.ratio}:1`, spinName(r.spin)]),
        ["P0", "Arm pivot", n2(pivot.x), n2(pivot.y), "", "", `${cfg.arm.ratio}:1 arm`, ""],
      ],
    },
    notes: [
      BLOCK_NOTE,
      `Arm ${n2(cfg.arm.deployDeg)} deg down, ${n2(cfg.arm.stowDeg)} deg folded. Arm motor ${motorName(cfg.arm.motorId)}. Roller motor ${motorName(cfg.rollerMotorId)}.`,
      `Closest to bumper ${n2(geometry.bumper.gapIn)} in, to frame ${n2(geometry.frame.gapIn)} in through the swing (negative = hits). Rollers only.`,
      `Piece ${pieceText(cfg.piece)}. ${lieOf(cfg.piece, lie).label}.`,
      "Positions come from a 2D estimate. Side plates, belts and motors are not drawn.",
    ],
  };
}

// ---------------------------------------------------------------- straightener (top view)

/** Top view: drawing x = sideways from the middle of the lane (+ right), drawing y = into the robot from the entrance. */
export function straightDrawing(cfg: StraightenerConfig): DrawingSpec {
  const R = cfg.wheelDiaIn / 2;
  const laneEnd = exitXIn(cfg) + Math.max(2, R);
  const wallShapes = straightenerWalls(cfg, laneEnd).map((w) => line(w.p0.y, w.p0.x, w.p1.y, w.p1.x));
  const half = cfg.laneWidthIn / 2;
  const walls = layer("WALLS", 7);
  walls.shapes.push(...wallShapes);
  const centre = layer("CENTERLINE", 1, true);
  centre.shapes.push(line(0, -4, 0, laneEnd), line(-half, 0, half, 0));
  const wheels = layer("WHEELS", 3);
  const spots = cfg.pairs.flatMap((p, i) => [
    { id: `L${i + 1}`, side: "left" as const, x: p.left.y, y: p.left.x },
    { id: `R${i + 1}`, side: "right" as const, x: p.right.y, y: p.right.x },
  ]);
  for (const w of spots) {
    wheels.shapes.push(circle(w, R));
    wheels.texts.push({ at: { x: w.x + (w.side === "right" ? R * 0.75 : -R * 0.75 - 0.9), y: w.y + R * 0.75 }, text: w.id });
  }

  const dims: DrawingDim[] = [...ordinates(spots)];
  dims.push({ kind: "linear", a: { x: -half, y: laneEnd }, b: { x: half, y: laneEnd }, axis: "x", offset: 2, label: "lane width <>" });
  cfg.pairs.forEach((p) => {
    // clear space between the two wheel faces, straight across
    const gap = p.right.y - p.left.y - cfg.wheelDiaIn;
    if (gap > 0.005) dims.push({ kind: "linear", a: { x: p.left.y + R, y: p.left.x }, b: { x: p.right.y - R, y: p.right.x }, axis: "x", offset: 0.01, label: "gap <>" });
  });
  const depths = [...new Set(cfg.pairs.map((p) => p.right.x))].sort((a, b) => a - b);
  depths.slice(1).forEach((y, i) => dims.push({ kind: "linear", a: { x: -half, y: depths[i]! }, b: { x: -half, y }, axis: "y", offset: -2, label: "spacing <>" }));
  if (cfg.funnelDeg > 0.5) dims.push({ kind: "angle", center: { x: half, y: 0 }, fromDeg: 270, toDeg: 270 + cfg.funnelDeg, r: 6, label: "funnel <>" });
  const first = spots[1];
  if (first) dims.push({ kind: "leader", at: { x: first.x + R * Math.SQRT1_2, y: first.y - R * Math.SQRT1_2 }, to: { x: first.x + R + 3, y: first.y - R - 2 }, text: `wheel dia ${n2(cfg.wheelDiaIn)}` });

  const speed = (side: "left" | "right") => (side === "left" ? cfg.leftSpeedFtPerSec : cfg.rightSpeedFtPerSec);
  // seen from above, a wheel pulling in turns counter-clockwise on the left and clockwise on the right
  const turn = (side: "left" | "right") => {
    const pulling = (side === "left" ? cfg.leftDir : cfg.rightDir) === "in";
    return `${(side === "left") === pulling ? "CCW" : "CW"}, ${pulling ? "pulling in" : "pushing out"}`;
  };

  return {
    title: "Game piece straightener",
    fileName: "straightener",
    view: "Top view, into the robot is up",
    geometry: [walls, centre, wheels],
    dims,
    table: {
      heading: "Wheels",
      columns: ["id", "what", "x (right of middle)", "y (into robot)", "diameter", "surface", "speed ft/s", "spin"],
      rows: spots.map((w) => [w.id, `${w.side === "left" ? "Left" : "Right"} wheel`, n2(w.x), n2(w.y), n2(cfg.wheelDiaIn), surfaceName(cfg.surface), String(speed(w.side)), turn(w.side)]),
    },
    notes: [
      "Zero is the middle of the lane at the straightener entrance.",
      "Gap = clear space between wheel faces.",
      `Piece ${pieceText(cfg.piece)}. ${straightShape(cfg.piece, cfg.lie).label}.`,
      "Positions come from a flat 2D estimate. Frame, motors and belts are not drawn.",
    ],
  };
}
