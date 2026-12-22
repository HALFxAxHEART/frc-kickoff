import { z } from "zod";
import type { Pt } from "./intake-arm";
import { weightResult, type WeightResult, type WeightRow } from "./weight";

/**
 * Concept sketcher geometry. Units are inches. Side view: x = forward from the robot's centre, y = up from the carpet.
 * Top view: x = forward, y = left. Everything drawn on screen, in SVG and in DXF comes from the shape list built here.
 */

export const BLOCK_TYPES = ["elevator", "arm", "intake", "shooter", "box", "piece", "field"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];

const num = (d: number, lo = -600, hi = 600) => z.number().min(lo).max(hi).catch(d);
const text = (d: string, max: number) => z.string().max(max).catch(d);

const blockSchema = z.object({
  id: z.string().min(1).max(20),
  type: z.enum(BLOCK_TYPES),
  name: text("Block", 40),
  /** Elevator: base point. Arm: pivot. Shooter: wheel centre. Box/intake/field: centre of the bottom edge. Piece: centre. */
  x: num(0),
  y: num(0),
  /** Top view: sideways centre (+ = left) and width. */
  z: num(0),
  widthIn: num(20, 0, 120),
  /** 0 = fixed to the frame. Otherwise the id of an elevator (rides the carriage) or an arm (rides its tip). */
  mount: text("", 20),
  weightLb: num(0, 0, 200),
  /** box/field size; deployed intake outline */
  w: num(8, 0, 600),
  h: num(8, 0, 600),
  /** intake stowed outline, same anchor convention */
  stowX: num(0),
  stowY: num(0),
  stowW: num(4, 0, 120),
  stowH: num(12, 0, 120),
  /** elevator: fixed frame height, moving stages (without carriage), travel, lean from vertical (+ = forward) */
  heightIn: num(30, 1, 120),
  stages: num(1, 0, 5),
  travelIn: num(30, 0, 120),
  tiltDeg: num(0, -90, 90),
  carriageLb: num(8, 0, 100),
  /** arm: length and hard stops (0 = level, 90 = up) */
  lengthIn: num(24, 1, 96),
  minDeg: num(-30, -360, 360),
  maxDeg: num(100, -360, 360),
  /** shooter wheel / piece / round field element diameter */
  diaIn: num(4, 0.5, 120),
  gapIn: num(5, 0, 60),
  round: z.boolean().catch(false),
});
export type Block = z.infer<typeof blockSchema>;

const poseSchema = z.object({
  id: z.string().min(1).max(20),
  name: text("Pose", 30),
  /** Per block id. Elevator: carriage travel (in). Arm and shooter: angle (deg). Intake: 1 = deployed, 0 = stowed. */
  values: z.record(z.string().max(20), num(0)).catch({}),
});
export type Pose = z.infer<typeof poseSchema>;

const frameSchema = z.object({
  lengthIn: num(27, 10, 60),
  widthIn: num(27, 10, 60),
  bumperIn: num(3.25, 0, 6),
  bumperBottomIn: num(2.5, 0, 10),
  bumperHeightIn: num(5, 0, 12),
  wheelDiaIn: num(4, 1, 8),
  /** wheel centre, measured in from each frame edge */
  wheelInsetIn: num(2.75, 0, 12),
  weightLb: num(55, 0, 150),
});
export type FrameSpec = z.infer<typeof frameSchema>;

const conceptSchema = z.object({
  id: z.string().min(1).max(20),
  name: text("Concept", 40),
  frame: frameSchema,
  blocks: z.array(blockSchema).max(20).catch([]),
  poses: z.array(poseSchema).min(1).max(10).catch([{ id: "stow", name: "Stow", values: {} }]),
  pros: text("", 500),
  cons: text("", 500),
});
export type Concept = z.infer<typeof conceptSchema>;

const limitsSchema = z.object({
  maxHeightIn: num(30, 10, 120),
  /** how far past the frame perimeter anything may reach */
  maxExtensionIn: num(12, 0, 60),
  weightLb: num(115, 30, 200),
});
export type Limits = z.infer<typeof limitsSchema>;

/** 2026 REBUILT values (R103, R105 to R107). Placeholders until the 2027 manual is out. */
export const DEFAULT_LIMITS: Limits = { maxHeightIn: 30, maxExtensionIn: 12, weightLb: 115 };

export const MAX_CONCEPTS = 4;

export const newBlock = (type: BlockType, id: string, patch: Partial<Block> = {}): Block => {
  const base = blockSchema.parse({ id, type, name: BLOCK_NAMES[type] });
  const defaults: Record<BlockType, Partial<Block>> = {
    elevator: { x: -5, y: 3.5, widthIn: 22, weightLb: 10, carriageLb: 6, heightIn: 26, travelIn: 30, stages: 1 },
    arm: { x: -6, y: 16, widthIn: 4, weightLb: 6, lengthIn: 20 },
    intake: { x: 18, y: 1, w: 8, h: 7, stowX: 9, stowY: 6, stowW: 4, stowH: 12, widthIn: 24, weightLb: 9 },
    shooter: { x: -4, y: 20, diaIn: 4, gapIn: 5, widthIn: 14, weightLb: 10 },
    box: { x: 0, y: 4, w: 10, h: 8, widthIn: 20, weightLb: 5 },
    piece: { x: 18, y: 3, diaIn: 6, widthIn: 6, weightLb: 0.5 },
    field: { x: 48, y: 0, w: 4, h: 40, widthIn: 24, diaIn: 12 },
  };
  return { ...base, ...defaults[type], ...patch };
};

export const BLOCK_NAMES: Record<BlockType, string> = {
  elevator: "Elevator",
  arm: "Arm",
  intake: "Intake",
  shooter: "Shooter",
  box: "Box",
  piece: "Game piece",
  field: "Field element",
};

export function newConcept(id: string, name: string): Concept {
  return conceptSchema.parse({
    id,
    name,
    frame: {},
    blocks: [],
    poses: [
      { id: "stow", name: "Stow", values: {} },
      { id: "intake", name: "Intake", values: {} },
      { id: "score", name: "Score high", values: {} },
    ],
  });
}

/** A saved setup or link can hold anything: unreadable parts fall back to defaults instead of crashing the page. */
export function readSketch(concepts: unknown, limits: unknown): { concepts: Concept[]; limits: Limits } {
  const list = Array.isArray(concepts)
    ? concepts.slice(0, MAX_CONCEPTS).flatMap((c: unknown) => {
        const p = conceptSchema.safeParse(c);
        return p.success ? [p.data] : [];
      })
    : [];
  const l = limitsSchema.safeParse(limits ?? {});
  return { concepts: list.length ? list : [newConcept("c1", "Concept A")], limits: l.success ? l.data : DEFAULT_LIMITS };
}

export type Shape =
  | { kind: "poly"; pts: Pt[] }
  | { kind: "line"; a: Pt; b: Pt }
  | { kind: "circle"; c: Pt; r: number }
  /** counter-clockwise from a0 to a1, degrees */
  | { kind: "arc"; c: Pt; r: number; a0: number; a1: number };

export interface Drawn {
  id: string;
  name: string;
  type: BlockType | "frame";
  /** The thing itself at this pose. These count for rule checks. */
  solid: Shape[];
  /** Swept range, stowed/deployed ghost, shot line: drawn thin, not part of the robot. */
  guide: Shape[];
  pivots: Pt[];
  /** Weight and where it acts (side view x, y; top view sideways position). */
  masses: { lb: number; x: number; y: number; z: number }[];
}

const rad = (d: number) => (d * Math.PI) / 180;
const rect = (cx: number, bottom: number, w: number, h: number): Shape => ({
  kind: "poly",
  pts: [
    { x: cx - w / 2, y: bottom },
    { x: cx + w / 2, y: bottom },
    { x: cx + w / 2, y: bottom + h },
    { x: cx - w / 2, y: bottom + h },
  ],
});
const circle = (x: number, y: number, r: number): Shape => ({ kind: "circle", c: { x, y }, r });

/** The pose value of a block, held inside its real range. */
export function poseValue(block: Block, pose: Pose): number {
  const v = pose.values[block.id];
  if (block.type === "elevator") return Math.max(0, Math.min(block.travelIn, v ?? 0));
  if (block.type === "arm") return Math.max(Math.min(block.minDeg, block.maxDeg), Math.min(Math.max(block.minDeg, block.maxDeg), v ?? block.minDeg));
  if (block.type === "intake") return (v ?? 0) >= 0.5 ? 1 : 0;
  if (block.type === "shooter") return Math.max(-90, Math.min(180, v ?? 60));
  return 0;
}

/** Where the carriage (elevator) or tip (arm) is, relative to where it sits at zero travel. Used by mounted blocks. */
function mountOffset(concept: Concept, block: Block, pose: Pose, depth = 0): Pt {
  const parent = concept.blocks.find((b) => b.id === block.mount && b.id !== block.id);
  if (!parent || depth > 4) return { x: 0, y: 0 };
  const up = mountOffset(concept, parent, pose, depth + 1);
  if (parent.type === "elevator") {
    const e = poseValue(parent, pose);
    return { x: up.x + e * Math.sin(rad(parent.tiltDeg)), y: up.y + e * Math.cos(rad(parent.tiltDeg)) };
  }
  if (parent.type === "arm") {
    // A block on an arm has x, y measured from the arm tip.
    const a = rad(poseValue(parent, pose));
    return { x: up.x + parent.x + parent.lengthIn * Math.cos(a), y: up.y + parent.y + parent.lengthIn * Math.sin(a) };
  }
  return up;
}

export function drawBlock(concept: Concept, block: Block, pose: Pose): Drawn {
  const off = mountOffset(concept, block, pose);
  const x = block.x + off.x;
  const y = block.y + off.y;
  const d: Drawn = { id: block.id, name: block.name, type: block.type, solid: [], guide: [], pivots: [], masses: [] };
  const mass = (lb: number, mx: number, my: number) => {
    if (lb > 0 && block.type !== "field") d.masses.push({ lb, x: mx, y: my, z: block.z });
  };

  if (block.type === "elevator") {
    const s = Math.sin(rad(block.tiltDeg));
    const c = Math.cos(rad(block.tiltDeg));
    // local (across, along) -> world, rotated about the base point
    const at = (across: number, along: number): Pt => ({ x: x + across * c + along * s, y: y - across * s + along * c });
    const bar = (from: number, len: number, half: number): Shape => ({ kind: "poly", pts: [at(-half, from), at(half, from), at(half, from + len), at(-half, from + len)] });
    const e = poseValue(block, pose);
    const n = Math.round(block.stages);
    d.solid.push(bar(0, block.heightIn, 1));
    for (let k = 1; k <= n; k++) d.solid.push(bar((e * k) / (n + 1) + 0.5 * k, block.heightIn, 1 - (0.25 * k) / (n + 1)));
    d.solid.push(bar(e + 1, 6, 2));
    d.guide.push({ kind: "line", a: at(0, 4), b: at(0, block.travelIn + 4) }, bar(block.travelIn + 1, 6, 2));
    d.pivots.push(at(0, e + 4));
    mass(block.weightLb, at(0, block.heightIn / 2).x, at(0, block.heightIn / 2).y);
    mass(block.carriageLb, at(0, e + 4).x, at(0, e + 4).y);
  } else if (block.type === "arm") {
    // Mounted on an elevator the pivot rides along; block.x/y is where it sits with the elevator down.
    const a = rad(poseValue(block, pose));
    const dir = { x: Math.cos(a), y: Math.sin(a) };
    const tip = { x: x + block.lengthIn * dir.x, y: y + block.lengthIn * dir.y };
    const h = 1;
    d.solid.push({
      kind: "poly",
      pts: [
        { x: x - dir.y * h, y: y + dir.x * h },
        { x: tip.x - dir.y * h, y: tip.y + dir.x * h },
        { x: tip.x + dir.y * h, y: tip.y - dir.x * h },
        { x: x + dir.y * h, y: y - dir.x * h },
      ],
    });
    const lo = Math.min(block.minDeg, block.maxDeg);
    const hi = Math.max(block.minDeg, block.maxDeg);
    d.guide.push({ kind: "arc", c: { x, y }, r: block.lengthIn, a0: lo, a1: hi });
    for (const end of [lo, hi]) d.guide.push({ kind: "line", a: { x, y }, b: { x: x + block.lengthIn * Math.cos(rad(end)), y: y + block.lengthIn * Math.sin(rad(end)) } });
    d.pivots.push({ x, y });
    mass(block.weightLb, x + (block.lengthIn / 2) * dir.x, y + (block.lengthIn / 2) * dir.y);
  } else if (block.type === "intake") {
    const out = poseValue(block, pose) === 1;
    const deployed = rect(x, y, block.w, block.h);
    const stowed = rect(block.stowX + off.x, block.stowY + off.y, block.stowW, block.stowH);
    d.solid.push(out ? deployed : stowed);
    d.guide.push(out ? stowed : deployed);
    mass(block.weightLb, out ? x : block.stowX + off.x, out ? y + block.h / 2 : block.stowY + off.y + block.stowH / 2);
  } else if (block.type === "shooter") {
    const angle = poseValue(block, pose);
    const r = block.diaIn / 2;
    d.solid.push(circle(x, y, r));
    // Hood: an arc one gap outside the wheel, behind the shot direction; the piece leaves along `angle`.
    const hoodR = r + block.gapIn;
    d.solid.push({ kind: "arc", c: { x, y }, r: hoodR, a0: angle + 90, a1: angle + 180 });
    const exit = { x: x + (r + block.gapIn / 2) * Math.cos(rad(angle + 90)), y: y + (r + block.gapIn / 2) * Math.sin(rad(angle + 90)) };
    d.guide.push({ kind: "line", a: exit, b: { x: exit.x + 30 * Math.cos(rad(angle)), y: exit.y + 30 * Math.sin(rad(angle)) } });
    d.pivots.push({ x, y });
    mass(block.weightLb, x, y);
  } else if (block.type === "piece") {
    d.solid.push(circle(x, y, block.diaIn / 2));
    mass(block.weightLb, x, y);
  } else if (block.type === "field" && block.round) {
    d.solid.push(circle(x, y + block.diaIn / 2, block.diaIn / 2));
  } else {
    d.solid.push(rect(x, y, block.w, block.h));
    mass(block.weightLb, x, y + block.h / 2);
  }
  return d;
}

export function drawFrame(f: FrameSpec): Drawn {
  const half = f.lengthIn / 2;
  const r = f.wheelDiaIn / 2;
  const wheelX = half - f.wheelInsetIn;
  const solid: Shape[] = [rect(0, 1.5, f.lengthIn, 2), circle(wheelX, r, r), circle(-wheelX, r, r)];
  const guide: Shape[] = f.bumperIn > 0 ? [rect(half + f.bumperIn / 2, f.bumperBottomIn, f.bumperIn, f.bumperHeightIn), rect(-half - f.bumperIn / 2, f.bumperBottomIn, f.bumperIn, f.bumperHeightIn)] : [];
  return { id: "frame", name: "Frame", type: "frame", solid, guide, pivots: [], masses: [{ lb: f.weightLb, x: 0, y: 3.5, z: 0 }] };
}

export const drawConcept = (concept: Concept, pose: Pose): Drawn[] => [drawFrame(concept.frame), ...concept.blocks.map((b) => drawBlock(concept, b, pose))];

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export function shapeBounds(s: Shape): Bounds {
  const of = (pts: Pt[]): Bounds => ({
    x0: Math.min(...pts.map((p) => p.x)),
    x1: Math.max(...pts.map((p) => p.x)),
    y0: Math.min(...pts.map((p) => p.y)),
    y1: Math.max(...pts.map((p) => p.y)),
  });
  if (s.kind === "poly") return of(s.pts);
  if (s.kind === "line") return of([s.a, s.b]);
  if (s.kind === "circle") return { x0: s.c.x - s.r, x1: s.c.x + s.r, y0: s.c.y - s.r, y1: s.c.y + s.r };
  const span = s.a1 - s.a0;
  const angles = [s.a0, s.a1];
  for (let a = Math.ceil(s.a0 / 90) * 90; a <= s.a0 + span; a += 90) angles.push(a);
  return of(angles.map((a) => ({ x: s.c.x + s.r * Math.cos(rad(a)), y: s.c.y + s.r * Math.sin(rad(a)) })));
}

export function unionBounds(shapes: Shape[]): Bounds | null {
  return shapes.map(shapeBounds).reduce<Bounds | null>((a, b) => (a ? { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: Math.min(a.y0, b.y0), y1: Math.max(a.y1, b.y1) } : b), null);
}

export interface PoseCheck {
  heightIn: number;
  /** reach past the frame perimeter */
  frontIn: number;
  backIn: number;
  sideIn: number;
  problems: string[];
  weight: WeightResult;
  tipHint: string | null;
}

const TOL = 0.01;

/** Rule lines, weight and tipping for one pose. `first` marks the starting configuration. */
export function checkPose(concept: Concept, limits: Limits, pose: Pose, first: boolean): PoseCheck {
  const halfL = concept.frame.lengthIn / 2;
  const halfW = concept.frame.widthIn / 2;
  const robot = concept.blocks.filter((b) => b.type !== "field");
  const drawn = robot.map((b) => ({ block: b, d: drawBlock(concept, b, pose) }));
  let heightIn = 0;
  let frontIn = 0;
  let backIn = 0;
  let sideIn = 0;
  const problems: string[] = [];
  const frameBox = unionBounds(drawFrame(concept.frame).solid)!;
  heightIn = frameBox.y1;
  for (const { block, d } of drawn) {
    const box = unionBounds(d.solid);
    // A game piece is not part of the robot.
    if (!box || block.type === "piece") continue;
    const front = box.x1 - halfL;
    const back = -halfL - box.x0;
    const side = Math.abs(block.z) + block.widthIn / 2 - halfW;
    heightIn = Math.max(heightIn, box.y1);
    frontIn = Math.max(frontIn, front);
    backIn = Math.max(backIn, back);
    sideIn = Math.max(sideIn, side);
    if (box.y1 > limits.maxHeightIn + TOL) problems.push(`${block.name} is ${box.y1.toFixed(1)} in high (limit ${limits.maxHeightIn}).`);
    const reach = Math.max(front, back, side);
    if (reach > limits.maxExtensionIn + TOL) problems.push(`${block.name} reaches ${reach.toFixed(1)} in past the frame (limit ${limits.maxExtensionIn}).`);
    if (first && reach > TOL) problems.push(`${block.name} sticks ${reach.toFixed(1)} in outside the frame in the starting pose.`);
    if (box.y0 < -TOL) problems.push(`${block.name} goes ${(-box.y0).toFixed(1)} in into the carpet.`);
  }
  if ([frontIn, backIn, sideIn].filter((v) => v > TOL).length > 1) problems.push("Reaches past the frame in more than one direction at once (not allowed in 2026; check 2027).");

  const rows: WeightRow[] = [drawFrame(concept.frame), ...drawn.map((x) => x.d)].flatMap((d) =>
    d.masses.map((m, i) => ({ id: `${d.id}-${i}`, name: d.name, weightLb: m.lb, xIn: m.x, yIn: m.z, zIn: m.y })),
  );
  const weight = weightResult({
    rows,
    limitLb: limits.weightLb,
    wheelbaseIn: concept.frame.lengthIn - 2 * concept.frame.wheelInsetIn,
    trackIn: concept.frame.widthIn - 2 * concept.frame.wheelInsetIn,
    frictionCoeff: 1.1,
  });
  if (weight.overLimit) problems.push(`Weight ${weight.totalLb.toFixed(0)} lb is over the ${limits.weightLb} lb limit (battery and bumpers not counted).`);
  const tip = weight.worst;
  const tipHint =
    tip.angleDeg <= 0
      ? `Falls over: the centre of gravity is outside the wheels (${tip.direction}).`
      : weight.tipAccelG < 0.6
        ? `Tippy: ${weight.tipAccelG.toFixed(2)} g tips it ${tip.direction}. Limit acceleration in this pose.`
        : weight.tipAccelG < 1.1
          ? `Can tip ${tip.direction} under hard driving (${weight.tipAccelG.toFixed(2)} g). Plan an acceleration limit.`
          : null;
  return { heightIn, frontIn: Math.max(0, frontIn), backIn: Math.max(0, backIn), sideIn: Math.max(0, sideIn), problems, weight, tipHint };
}

/** Problems anywhere in a mechanism's travel, not just at the named poses. */
export function rangeProblems(concept: Concept, limits: Limits): string[] {
  const out: string[] = [];
  const halfL = concept.frame.lengthIn / 2;
  for (const b of concept.blocks) {
    if (b.type !== "arm" && b.type !== "elevator" && b.type !== "intake") continue;
    const values =
      b.type === "intake" ? [0, 1] : Array.from({ length: 37 }, (_, i) => (b.type === "arm" ? b.minDeg + ((b.maxDeg - b.minDeg) * i) / 36 : (b.travelIn * i) / 36));
    let top = 0;
    let reach = 0;
    // Try it with everything else at each named pose.
    for (const pose of concept.poses) {
      for (const v of values) {
        const at = { ...pose, values: { ...pose.values, [b.id]: v } };
        for (const other of concept.blocks) {
          if (other.id !== b.id && other.mount !== b.id) continue;
          if (other.type === "piece" || other.type === "field") continue;
          const box = unionBounds(drawBlock(concept, other, at).solid);
          if (!box) continue;
          top = Math.max(top, box.y1);
          reach = Math.max(reach, box.x1 - halfL, -halfL - box.x0);
        }
      }
    }
    if (top > limits.maxHeightIn + TOL) out.push(`${b.name}: somewhere in its travel it reaches ${top.toFixed(1)} in high.`);
    if (reach > limits.maxExtensionIn + TOL) out.push(`${b.name}: somewhere in its travel it reaches ${reach.toFixed(1)} in past the frame.`);
  }
  return out;
}

/** Starting layouts so nobody faces a blank page. */
export const TEMPLATES: { id: string; label: string; build: (c: Concept) => Concept }[] = [
  {
    id: "elevator",
    label: "Elevator + arm + intake",
    build: (c) => ({
      ...c,
      blocks: [
        newBlock("elevator", "e1"),
        newBlock("arm", "a1", { x: -2, y: 14, lengthIn: 14, minDeg: -90, maxDeg: 80, mount: "e1" }),
        newBlock("intake", "i1"),
      ],
      poses: [
        { id: "stow", name: "Stow", values: { e1: 0, a1: -90, i1: 0 } },
        { id: "intake", name: "Intake", values: { e1: 0, a1: -60, i1: 1 } },
        { id: "score", name: "Score high", values: { e1: 30, a1: 45, i1: 0 } },
      ],
    }),
  },
  {
    id: "shooter",
    label: "Shooter + intake + hopper",
    build: (c) => ({
      ...c,
      blocks: [newBlock("box", "b1", { name: "Hopper", x: 3, y: 4, w: 14, h: 10 }), newBlock("shooter", "s1", { x: -7, y: 17 }), newBlock("intake", "i1")],
      poses: [
        { id: "stow", name: "Stow", values: { i1: 0, s1: 70 } },
        { id: "intake", name: "Intake", values: { i1: 1, s1: 70 } },
        { id: "score", name: "Shoot", values: { i1: 0, s1: 60 } },
      ],
    }),
  },
  {
    id: "pivot",
    label: "Pivot arm + intake",
    build: (c) => ({
      ...c,
      blocks: [
        newBlock("box", "b1", { name: "Tower", x: -7, y: 3.5, w: 3, h: 17, weightLb: 6 }),
        newBlock("arm", "a1", { x: -7, y: 19, lengthIn: 22, minDeg: -55, maxDeg: 100 }),
        newBlock("piece", "p1", { x: 0, y: 0, mount: "a1" }),
      ],
      poses: [
        { id: "stow", name: "Stow", values: { a1: -55 } },
        { id: "intake", name: "Intake", values: { a1: -35 } },
        { id: "score", name: "Score high", values: { a1: 45 } },
      ],
    }),
  },
];
