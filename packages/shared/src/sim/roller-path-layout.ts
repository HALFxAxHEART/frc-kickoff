/** Roller path: automatic roller placement, motor grouping, the starting layouts and the drawing export. */
import type { Pt } from "./intake-arm";
import { findPiece, lieOf, pieceLies, OWN_PIECE_ID, type GamePiece } from "./game-pieces";
import { outlineExtent, outlinePoints } from "./outline";
import type { DrawingDim, DrawingSpec } from "./drawing";
import type { Layer } from "./sketch-export";
import type { Shape } from "./sketch";
import {
  analyzeRollerPath,
  buildLanes,
  circleHitsBox,
  dist,
  makeSweep,
  pathAt,
  poseAt,
  pulleyDiaIn,
  robotBoxes,
  rollerName,
  spinText,
  sweepRoller,
  TOUCH_IN,
  type Analysis,
  type LanePath,
  type PathDesign,
  type PathMotor,
  type PathPiece,
  type PathRobot,
  type PathRoller,
  type PiecePose,
  type RollerMode,
  type Sweep,
} from "./roller-path";

export * from "./roller-path";

// ---------------------------------------------------------------- pieces

const piece = (id: string, name: string, lengthIn: number, thickIn: number, shape: PathPiece["shape"], squeezeIn: number, gameId: string, lie: string, minRadiusIn = 0): PathPiece => ({
  id,
  name,
  lengthIn,
  thickIn,
  shape,
  squeezeIn,
  minRadiusIn,
  game: { ...findPiece(gameId)!, squeezeIn },
  lie,
});

export const PATH_PIECES: PathPiece[] = [
  piece("ring", "Ring lying flat (14 in, bends)", 14, 2, "flex", 0.25, "note-2024", "flat", 5),
  piece("football-nose", "Football, nose first", 11.42, 7.52, "ellipse", 0.5, "football", "nose"),
  piece("football-side", "Football, sideways", 7.52, 7.52, "round", 0.5, "football", "across"),
  piece("ball7", "Ball 7 in (2020)", 7, 7, "round", 0.75, "powercell-2020", "ball"),
  piece("ball9", "Ball 9.5 in (2022)", 9.5, 9.5, "round", 0.75, "cargo-2022", "ball"),
  piece("ball6", "Ball 5.91 in (2026)", 5.91, 5.91, "round", 0.75, "fuel-2026", "ball"),
  piece("coral", "Coral tube, end first (4.5 x 11.875)", 11.875, 4.5, "box", 0.5, "coral-2025", "end"),
];

/** A shared game piece, lying one way, as the path sees it: its side view, length along the path and thickness across it. */
export function pathPieceFrom(game: GamePiece, lieId?: string): PathPiece {
  const lie = lieOf(game, lieId ?? "");
  const e = outlineExtent(lie.side, 0);
  const lengthIn = Math.round((e.left + e.right) * 1000) / 1000;
  const thickIn = Math.round((e.up + e.down) * 1000) / 1000;
  const flex = game.bends && lie.id === "flat";
  const o = lie.side;
  const shape: PathPiece["shape"] = flex ? "flex" : o.kind === "ellipse" ? (Math.abs(o.a - o.b) < 1e-9 ? "round" : "ellipse") : "box";
  // cones keep their taper and soft cubes their round corners; pipes, discs and crates are close enough to rectangles
  const shaped = shape === "box" && o.kind === "poly" && (game.kind === "cone" || o.corner > 0.6);
  const label = pieceLies(game).length > 1 ? `, ${lie.label.toLowerCase()}` : "";
  return {
    id: game.id === OWN_PIECE_ID ? "own" : `${game.id}/${lie.id}`,
    name: `${game.name}${label}`.slice(0, 80),
    lengthIn,
    thickIn,
    shape,
    minRadiusIn: flex ? Math.round(lengthIn * 0.36 * 4) / 4 : 0,
    squeezeIn: Math.min(game.squeezeIn, thickIn / 3),
    ...(shaped ? { outline: outlinePoints(o, 3).map((p) => ({ x: Math.round((p.x + (e.left - e.right) / 2) * 1000) / 1000, y: Math.round((p.y + (e.down - e.up) / 2) * 1000) / 1000 })) } : {}),
    game,
    lie: lie.id,
  };
}

/** A library piece as this tab starts it: the ring keeps the light squeeze the practice layout was built with. */
export const pathLibraryPiece = (game: GamePiece): GamePiece => (game.id === "note-2024" ? { ...game, squeezeIn: 0.25 } : game);

/** The game piece behind a design, including designs saved before the shared list. */
export function pathGame(p: PathPiece): { game: GamePiece; lie: string } {
  if (p.game) return { game: p.game, lie: p.lie ?? pieceLies(p.game)[0]!.id };
  const old = PATH_PIECES.find((q) => q.id === p.id);
  if (old) return { game: old.game!, lie: old.lie! };
  const kind = p.shape === "round" ? "ball" : p.shape === "ellipse" ? "football" : p.shape === "flex" ? "disc" : "box";
  const template = findPiece(kind === "ball" ? "fuel-2026" : kind === "football" ? "football" : kind === "disc" ? "note-2024" : "cube-2018")!;
  const thick = p.thickIn;
  const game: GamePiece = {
    ...template,
    id: OWN_PIECE_ID,
    name: "My own piece",
    kind,
    lengthIn: p.lengthIn,
    widthIn: kind === "box" || kind === "disc" ? p.lengthIn : thick,
    heightIn: thick,
    holeIn: 0,
    bends: p.shape === "flex",
    squeezeIn: p.squeezeIn,
    note: "Your own numbers.",
    weightKnown: true,
  };
  return { game, lie: kind === "football" ? "nose" : kind === "disc" ? "flat" : kind === "box" ? "flat" : "ball" };
}

/** How far along the path one roller stays pressed on the piece. */
export function contactSpan(p: PathPiece, rollerR: number): number {
  if (p.shape !== "round") return p.lengthIn;
  const reach = p.thickIn / 2 + rollerR;
  const at = reach - p.squeezeIn;
  return 2 * Math.sqrt(Math.max(0, reach * reach - at * at));
}

export function autoSpacing(p: PathPiece, rollerDia: number): number {
  const span = contactSpan(p, rollerDia / 2);
  const want = p.shape === "round" ? 0.75 * span : 0.55 * span;
  return Math.min(7, Math.max(rollerDia + 0.25, want));
}

// ---------------------------------------------------------------- placement

export const MAX_ROLLERS = 60;

const nextNumber = (ids: string[], prefix: string): number => ids.reduce((n, id) => Math.max(n, Number(id.slice(prefix.length)) || 0), 0) + 1;
export const nextRollerId = (rollers: PathRoller[]): string => `r${nextNumber(rollers.map((r) => r.id), "r")}`;
export const nextMotorId = (motors: PathMotor[]): string => `m${nextNumber(motors.map((m) => m.id), "m")}`;

/**
 * Put driven rollers along both lanes so the piece is always held. Regular spacing first, then any gap left is
 * filled. A roller that would cut into either lane is pushed outwards, and dropped if it then no longer touches.
 */
export function placeRollers(d: PathDesign): PathRoller[] {
  const lanes = buildLanes(d);
  const p = d.piece;
  const r = d.rollerDiaIn / 2;
  const sweeps: Sweep[] = [makeSweep(lanes.shooter, p), ...(lanes.amp ? [makeSweep(lanes.amp, p)] : [])];
  const boxes = robotBoxes(d.robot);
  const out: PathRoller[] = [];
  const placeholder = "auto";
  const sides: (1 | -1)[] = d.mode === "right" ? [-1, 1] : [1, -1];
  const gap = d.mode === "both" ? 0.1 : 0.2;

  const free = (c: Pt) =>
    out.every((o) => dist(o, c) >= o.r + r + gap) && c.y - r >= 0.05 && c.y + r <= d.robot.maxHeightIn && boxes.every((b) => !circleHitsBox(c, r + 0.05, b));

  /** A roller beside the lane at arc length s, or null when there is no clean spot. */
  const spots = new Map<string, Pt | null>();
  const candidate = (path: LanePath, s: number, side: 1 | -1): PathRoller | null => {
    const key = `${path === lanes.shooter ? "s" : "a"}${s.toFixed(2)}/${side}`;
    let spot = spots.get(key);
    if (spot === undefined) spots.set(key, (spot = fit(path, s, side)));
    return spot && free(spot) ? { id: "", x: spot.x, y: spot.y, r, motorId: placeholder } : null;
  };
  /** Where that roller would sit, looking only at the lanes. */
  const fit = (path: LanePath, s: number, side: 1 | -1): Pt | null => {
    const at = pathAt(path, s);
    let offset = p.thickIn / 2 + r - p.squeezeIn;
    for (let tries = 0; tries < 6; tries++) {
      const c = { x: Math.round((at.p.x - side * at.t.y * offset) * 100) / 100, y: Math.round((at.p.y + side * at.t.x * offset) * 100) / 100 };
      let deepest = -Infinity;
      for (const sweep of sweeps) deepest = Math.max(deepest, sweepRoller(sweep, { ...c, r }).maxDepth);
      if (deepest > p.squeezeIn + 0.2) {
        offset += Math.max(0.05, deepest - p.squeezeIn);
        continue;
      }
      return deepest >= Math.max(TOUCH_IN, p.squeezeIn * 0.4) ? c : null;
    }
    return null;
  };

  // a saved setup holds at most MAX_ROLLERS
  const push = (roller: PathRoller) => {
    if (out.length < MAX_ROLLERS) out.push({ ...roller, id: nextRollerId(out) });
  };
  const touches = (pose: PiecePose, o: PathRoller) => dist(pose.centre, o) <= pose.reach + o.r && o.r - pose.sd(o) >= TOUCH_IN;

  const spacing = autoSpacing(p, d.rollerDiaIn);
  sweeps.forEach((sweep, branch) => {
    const path = sweep.path;
    // the second lane only needs new rollers once it has left the trunk
    const from = branch === 0 ? 0 : lanes.divertS;
    const run = path.length - from;
    const n = Math.max(1, Math.ceil(run / spacing));
    for (let i = 0; i <= n; i++) {
      const s = from + (run * i) / n;
      if (d.mode === "both") {
        for (const side of sides) {
          const c = candidate(path, s, side);
          if (c) push(c);
        }
      } else {
        const c = candidate(path, s, sides[0]!) ?? candidate(path, s, sides[1]!);
        if (c) push(c);
      }
    }
  });

  // fill what is still not held
  const reach = contactSpan(p, r) / 2 + spacing;
  for (const sweep of sweeps) {
    const path = sweep.path;
    const last = path.length - p.lengthIn / 2;
    for (let i = 0; i < sweep.s.length && sweep.s[i]! <= last; i++) {
      const s = sweep.s[i]!;
      const pose = sweep.poses[i]!;
      if (out.some((o) => touches(pose, o))) continue;
      let found: PathRoller | null = null;
      // furthest first: fewest rollers
      for (let ahead = reach; ahead >= -reach && !found; ahead -= 0.5) {
        for (const side of sides) {
          const c = candidate(path, Math.round((s + ahead) * 4) / 4, side);
          if (c && touches(pose, c)) {
            found = c;
            break;
          }
        }
      }
      if (found) push(found);
    }
  }
  return out;
}

// ---------------------------------------------------------------- motors

export const MOTOR_DEFAULTS = { motor: "kraken-x44", ratio: 5 };

/**
 * One motor per job: rollers both exits use the same way, rollers that must change direction between exits,
 * shooter-only rollers and amp-only rollers. A group like this never has a direction conflict.
 */
export function groupMotors(d: PathDesign): { rollers: PathRoller[]; motors: PathMotor[] } {
  const rows = analyzeRollerPath({ ...d, motors: [], rollers: d.rollers.map((r) => ({ ...r, motorId: null })) }).rows;
  const jobs = [
    { key: "feed", name: "Feed", ratio: 5 },
    { key: "divert", name: "Divert", ratio: 5 },
    { key: "shooter", name: "Shooter side", ratio: 4 },
    { key: "amp", name: "Amp side", ratio: 5 },
  ];
  const keyOf = (id: string): string | null => {
    const row = rows.find((x) => x.id === id)!;
    if (row.shooter && row.amp) return row.shooter === row.amp ? "feed" : "divert";
    return row.shooter ? "shooter" : row.amp ? "amp" : null;
  };
  const used = jobs.filter((j) => d.rollers.some((r) => keyOf(r.id) === j.key));
  const motors: PathMotor[] = used.map((j, i) => ({ id: `m${i + 1}`, name: d.amp.length ? j.name : "Feed", motor: MOTOR_DEFAULTS.motor, ratio: d.amp.length ? j.ratio : 5 }));
  // with one exit there is only one job
  const rollers = d.rollers.map((r) => {
    const i = used.findIndex((j) => j.key === keyOf(r.id));
    return { ...r, motorId: i < 0 ? null : d.amp.length ? motors[i]!.id : motors[0]!.id };
  });
  return { rollers, motors: d.amp.length ? motors : motors.slice(0, 1) };
}

/** Place rollers and group them in one go. */
export function autoBuild(d: PathDesign): PathDesign {
  const placed = { ...d, rollers: placeRollers(d), motors: [] };
  return { ...placed, ...groupMotors(placed) };
}

// ---------------------------------------------------------------- examples

export const DEFAULT_ROBOT: PathRobot = {
  frameLengthIn: 28,
  railBottomIn: 2.5,
  frontRailCut: true,
  bumperBottomIn: 2.5,
  bumperTopIn: 7.5,
  bumperDepthIn: 3.25,
  frameHeightIn: 36,
  maxHeightIn: 42,
};

const pt = (x: number, y: number): Pt => ({ x, y });
const base = { slip: 0.2, belt: { kind: "htd5" as const, teeth: 18, insidePlates: false }, rollers: [], motors: [] };
const byId = (id: string) => PATH_PIECES.find((p) => p.id === id)!;

export interface PathExample {
  id: string;
  label: string;
  design: () => PathDesign;
}

const cache = new Map<string, PathDesign>();
const example = (id: string, label: string, input: () => PathDesign): PathExample => ({
  id,
  label,
  design: () => {
    let built = cache.get(id);
    if (!built) cache.set(id, (built = autoBuild(input())));
    return structuredClone(built);
  },
});

export const PATH_EXAMPLES: PathExample[] = [
  example("under-bumper", "2024 style: under-bumper intake to shooter or amp", () => ({
    ...base,
    piece: byId("ring"),
    trunk: [pt(12, 1.2), pt(6, 2), pt(1, 5), pt(-1.5, 11), pt(-1.5, 16)],
    shooter: [pt(0, 22), pt(4, 27), pt(9, 30)],
    amp: [pt(-3.5, 22), pt(-7.5, 26.5), pt(-12, 28.5)],
    backUpIn: 0,
    mode: "left",
    rollerDiaIn: 2,
    robot: DEFAULT_ROBOT,
  })),
  example("football-tower", "Football: tower to shooter or place", () => ({
    ...base,
    piece: byId("football-nose"),
    trunk: [pt(11, 8), pt(3, 12), pt(-1.5, 19), pt(-2, 26)],
    shooter: [pt(0, 34), pt(4, 39), pt(11, 42)],
    amp: [pt(-4, 34), pt(-8, 39), pt(-15, 42)],
    backUpIn: 0,
    mode: "right",
    rollerDiaIn: 2,
    robot: { ...DEFAULT_ROBOT, frameHeightIn: 48, maxHeightIn: 52 },
  })),
  example("ball-serpentine", "Balls: serpentine to shooter", () => ({
    ...base,
    piece: byId("ball6"),
    trunk: [pt(11, 5), pt(3, 6), pt(-3, 10), pt(-4, 16), pt(0, 22)],
    shooter: [pt(3, 28), pt(3.5, 34)],
    amp: [],
    backUpIn: 0,
    mode: "right",
    rollerDiaIn: 2,
    robot: DEFAULT_ROBOT,
  })),
];

// ---------------------------------------------------------------- fitting the layout to a piece

export type PathFit = { ok: true; design: PathDesign; notes: string[] } | { ok: false; reason: string };

/** An arc of `deg` degrees from `from`, heading `headingDeg`, turning clockwise (-1) or counter-clockwise (+1). */
function arcPoints(from: Pt, headingDeg: number, radius: number, deg: number, turn: 1 | -1, n: number): Pt[] {
  const at = (h: number): Pt => ({ x: Math.cos((h * Math.PI) / 180), y: Math.sin((h * Math.PI) / 180) });
  const toCentre = at(headingDeg + 90 * turn);
  const centre = { x: from.x + toCentre.x * radius, y: from.y + toCentre.y * radius };
  return Array.from({ length: n }, (_, i) => {
    const out = at(headingDeg + turn * ((deg * (i + 1)) / n) - 90 * turn);
    return { x: Math.round((centre.x + out.x * radius) * 100) / 100, y: Math.round((centre.y + out.y * radius) * 100) / 100 };
  });
}

const round2 = (v: number) => Math.round(v * 100) / 100;

interface Shape2 {
  trunk: Pt[];
  shooter: Pt[];
  amp: Pt[];
}

/** Path shapes worth trying for a piece, gentlest first: the current one, curved towers, then a straight ramp. */
function pathShapes(d: PathDesign): Shape2[] {
  const T = d.piece.thickIn;
  const L = d.piece.lengthIn;
  const half = d.robot.frameLengthIn / 2;
  // the tightest curve this piece likes
  const need = d.piece.shape === "flex" ? d.piece.minRadiusIn * 1.3 : d.piece.shape === "round" ? T * 0.8 + 2 : L / 2 + T / 2 + 3;
  const out: Shape2[] = [{ trunk: d.trunk, shooter: d.shooter, amp: d.amp }];
  const y0 = round2(Math.max(T / 2 + 0.4, 1.2));
  const twoExits = d.amp.length > 0;
  const tower = (radius: number) => {
    const x0 = round2(half - 2);
    // back and up: from level, turning until the piece climbs at `climb` degrees
    for (const climb of [70, 90, 50]) {
      const start = { x: x0, y: y0 };
      const curve = arcPoints(start, 180, radius, climb, -1, 4);
      const end = curve[curve.length - 1]!;
      const heading = 180 - climb;
      const up = { x: round2(end.x + Math.cos((heading * Math.PI) / 180) * 4), y: round2(end.y + Math.sin((heading * Math.PI) / 180) * 4) };
      if (up.x < -half + 2) continue;
      const shooter = arcPoints(up, heading, radius, heading - 45, -1, 3);
      const trunk = [start, ...curve, up];
      if (twoExits) out.push({ trunk, shooter, amp: arcPoints(up, heading, radius, 45, 1, 3) });
      out.push({ trunk, shooter, amp: [] });
    }
  };
  tower(need);
  // no bends at all: a straight ramp up and back, for long stiff pieces
  for (const deg of [30, 45, 60]) {
    const x0 = half - 3;
    const rise = Math.tan((deg * Math.PI) / 180);
    const start = { x: round2(x0), y: round2(Math.max(y0, T / 2 / Math.cos((deg * Math.PI) / 180) + 0.3)) };
    const along = (x: number): Pt => ({ x: round2(x), y: round2(start.y + (x0 - x) * rise) });
    const end = Math.max(-half + 3, x0 - Math.max(12, L));
    out.push({ trunk: [start, along((x0 + end) / 2)], shooter: [along(end)], amp: [] });
  }
  tower(need * 1.5);
  tower(need * 2.2);
  return out;
}

const laneErrors = (a: Analysis): number => a.problems.filter((p) => p.severity === "error" && !p.text.includes("can stall")).length;
const topOf = (s: Shape2): number => Math.max(...[...s.trunk, ...s.shooter, ...s.amp].map((p) => p.y));

/**
 * Looks for a path, roller size and roller placement with no blocking problems for this piece: the current path first,
 * then gentler curves, then a straight ramp. Frame height and height limit go up only if nothing fits under them.
 */
export function fitPathLayout(d: PathDesign, maxBuilds = 24): PathFit {
  const T = d.piece.thickIn;
  const shapes = pathShapes(d);
  const dias = [...new Set([d.rollerDiaIn, 2, ...(d.piece.shape === "box" || T > 10 ? [3] : [])])];
  const modes: RollerMode[] = [...new Set<RollerMode>([d.mode, "right", "left"])];
  // how tall the robot is allowed to get, in steps
  const ceilings = [d.robot.maxHeightIn, 52, 66].filter((v, i) => i === 0 || v > d.robot.maxHeightIn);
  let builds = 0;
  for (const ceiling of ceilings) {
    const fitting = shapes.filter((s) => topOf(s) + T / 2 <= ceiling - 0.5);
    for (const s of fitting) {
      const robot = { ...d.robot, maxHeightIn: ceiling, frameHeightIn: Math.min(ceiling, Math.max(d.robot.frameHeightIn, Math.ceil(topOf(s) + T / 2 + 3))) };
      const bare: PathDesign = { ...d, ...s, backUpIn: s.amp.length ? d.backUpIn : 0, robot, rollers: [], motors: [] };
      if (laneErrors(analyzeRollerPath(bare))) continue;
      for (const rollerDiaIn of dias) {
        for (const mode of modes) {
          if (builds++ >= maxBuilds) return { ok: false, reason: noFit(d) };
          const built = autoBuild({ ...bare, rollerDiaIn, mode });
          if (analyzeRollerPath(built).problems.some((p) => p.severity === "error")) continue;
          const notes: string[] = [];
          if (s.trunk !== d.trunk) notes.push("the path was redrawn");
          if (d.amp.length && !s.amp.length) notes.push("there is only one exit now");
          if (rollerDiaIn !== d.rollerDiaIn) notes.push(`rollers are now ${rollerDiaIn} in`);
          if (robot.frameHeightIn !== d.robot.frameHeightIn) notes.push(`frame height is now ${robot.frameHeightIn} in`);
          if (ceiling !== d.robot.maxHeightIn) notes.push(`the height limit is now ${ceiling} in: check that your game allows it`);
          return { ok: true, design: built, notes };
        }
      }
    }
  }
  return { ok: false, reason: noFit(d) };
}

const noFit = (d: PathDesign): string =>
  d.piece.lengthIn < 0.5
    ? `Seen from the side it is only ${d.piece.lengthIn.toFixed(2)} in long, so rollers cannot keep hold of it as it moves. Try another way for it to lie.`
    : d.piece.thickIn > 14 || d.piece.lengthIn > 16
    ? `This piece is ${d.piece.lengthIn.toFixed(1)} in long and ${d.piece.thickIn.toFixed(1)} in thick in this view. A ${d.robot.frameLengthIn} in robot has no room to carry it up through rollers. Teams usually hold a piece this size outside the robot with an intake and arm.`
    : `No path we tried keeps this piece held with no clashes. Try another way for it to lie, a longer frame, or shape the path yourself.`;

// ---------------------------------------------------------------- drawing

const layer = (name: string, color: number, stroke: string, dashed = false): Layer => ({ name, color, stroke, dashed, shapes: [], points: [], texts: [] });
const seg = (a: Pt, b: Pt): Shape => ({ kind: "line", a, b });

export function pathPolyline(path: LanePath, step = 0.5): Pt[] {
  const out: Pt[] = [];
  for (let s = 0; s < path.length; s += step) out.push(pathAt(path, s).p);
  out.push(pathAt(path, path.length).p);
  return out;
}

/**
 * Backing plate in a one-side layout, as polylines: at each spot it sits across the lane from the nearest roller,
 * and it is broken where a roller or the other lane is in the way.
 */
export function plateLines(d: PathDesign, lanes: ReturnType<typeof buildLanes>): Pt[][] {
  if (d.mode === "both") return [];
  const T = d.piece.thickIn;
  const paths = [lanes.shooter, ...(lanes.amp ? [lanes.amp] : [])];
  const fine = paths.map((p) => pathPolyline(p, 0.5));
  const out: Pt[][] = [];
  paths.forEach((path, i) => {
    const sweep = makeSweep(path, d.piece);
    const near = d.rollers.map((r) => sweepRoller(sweep, r)).filter((c) => c.at.length);
    let run: Pt[] = [];
    let was = 0;
    const cut = () => {
      if (run.length > 1) out.push(run);
      run = [];
    };
    for (let s = i === 0 ? 0 : lanes.divertS; s <= path.length; s += 0.5) {
      const closest = near.reduce<(typeof near)[number] | null>((best, c) => (!best || Math.abs(c.meanS - s) < Math.abs(best.meanS - s) ? c : best), null);
      const side = closest?.side ?? (d.mode === "left" ? 1 : -1);
      if (side !== was) cut();
      was = side;
      const { p, t } = pathAt(path, s);
      const q = { x: p.x + side * t.y * (T / 2), y: p.y - side * t.x * (T / 2) };
      const blocked = fine.some((other, k) => k !== i && other.some((o) => dist(o, q) < T / 2 - 0.1));
      if (blocked || d.rollers.some((r) => dist(r, q) < r.r)) cut();
      else run.push(q);
    }
    cut();
  });
  return out;
}

export function pathDrawingSpec(d: PathDesign, a: Analysis): DrawingSpec {
  const frame = layer("ROBOT", 7, "#222222");
  const limit = layer("LIMITS", 1, "#c02f2f", true);
  const shooter = layer("PATH_SHOOTER", 5, "#236ac4", true);
  const amp = layer("PATH_AMP", 3, "#199e70", true);
  const plate = layer("PLATE", 8, "#777777");
  const driven = layer("ROLLERS", 30, "#d95926");
  const idle = layer("ROLLERS_IDLE", 8, "#888888");
  const belts = layer("BELTS", 6, "#7a3fb5");
  const half = d.robot.frameLengthIn / 2;
  for (const b of robotBoxes(d.robot)) frame.shapes.push({ kind: "poly", pts: [pt(b.x0, b.y0), pt(b.x1, b.y0), pt(b.x1, b.y1), pt(b.x0, b.y1)] });
  const xs = [-half - d.robot.bumperDepthIn - 2, half + d.robot.bumperDepthIn + 4];
  limit.shapes.push(seg(pt(xs[0]!, d.robot.maxHeightIn), pt(xs[1]!, d.robot.maxHeightIn)), seg(pt(xs[0]!, 0), pt(xs[1]!, 0)), seg(pt(-half, d.robot.frameHeightIn), pt(half, d.robot.frameHeightIn)));
  limit.texts.push({ at: pt(xs[0]!, d.robot.maxHeightIn + 0.5), text: `height limit ${d.robot.maxHeightIn}` }, { at: pt(-half, d.robot.frameHeightIn + 0.5), text: `frame height ${d.robot.frameHeightIn}` });
  const lines = (pts: Pt[]) => pts.slice(1).map((p, i) => seg(pts[i]!, p));
  shooter.shapes.push(...lines(pathPolyline(a.lanes.shooter)));
  if (a.lanes.amp) amp.shapes.push(...lines(pathPolyline(a.lanes.amp)));
  for (const run of plateLines(d, a.lanes)) plate.shapes.push(...lines(run));
  for (const r of d.rollers) {
    const to = r.motorId ? driven : idle;
    to.shapes.push({ kind: "circle", c: pt(r.x, r.y), r: r.r });
    to.points.push(pt(r.x, r.y));
    to.texts.push({ at: pt(r.x - 0.6, r.y - 0.4), text: rollerName(r.id) });
  }
  const pr = pulleyDiaIn(d.belt.kind, d.belt.teeth) / 2;
  for (const run of a.belts) {
    if (run.method === "gear pair") {
      belts.shapes.push(seg(run.a, run.b));
      continue;
    }
    const n = { x: (-(run.b.y - run.a.y) / run.centreIn) * pr, y: ((run.b.x - run.a.x) / run.centreIn) * pr };
    belts.shapes.push(seg(pt(run.a.x + n.x, run.a.y + n.y), pt(run.b.x + n.x, run.b.y + n.y)), seg(pt(run.a.x - n.x, run.a.y - n.y), pt(run.b.x - n.x, run.b.y - n.y)));
  }
  const fork = pathAt(a.lanes.shooter, a.lanes.forkS).p;
  // the piece as it enters
  const sketch = layer("PIECE", 4, "#1a8f8f", true);
  const entry = poseAt(a.lanes.shooter, 0, d.piece);
  sketch.shapes.push({ kind: "poly", pts: entry.outline });
  const dims: DrawingDim[] = [
    { kind: "linear", a: pt(-half, 0), b: pt(half, 0), axis: "x", offset: -4, label: `frame ${d.robot.frameLengthIn}` },
    { kind: "linear", a: pt(xs[0]!, 0), b: pt(xs[0]!, d.robot.maxHeightIn), axis: "y", offset: -3, label: `limit ${d.robot.maxHeightIn}` },
    { kind: "leader", at: fork, to: pt(half + 3, fork.y), text: `fork (${fork.x.toFixed(1)}, ${fork.y.toFixed(1)})` },
  ];
  return {
    title: `Roller path: ${d.piece.name}`,
    fileName: "roller-path",
    view: "Side view. x forward from robot centre, y up from the floor, inches",
    geometry: [frame, limit, sketch, plate, shooter, amp, driven, idle, belts].filter((l) => l.shapes.length),
    dims,
    table: {
      heading: "Rollers and spin direction",
      columns: ["Roller", "x", "y", "Dia", "Motor", "Shooter", "Amp", "Spit out"],
      rows: d.rollers.map((r, i) => {
        const row = a.rows[i]!;
        const short = (s: number) => (s === 1 ? "CCW" : s === -1 ? "CW" : "-");
        return [row.name, r.x.toFixed(2), r.y.toFixed(2), (2 * r.r).toFixed(2), row.motorName ?? "idle", short(row.shooter), short(row.amp), short(row.spit)];
      }),
    },
    notes: [
      `Game piece: ${d.piece.name}: ${d.piece.lengthIn.toFixed(2)} in along the path, ${d.piece.thickIn.toFixed(2)} in thick.`,
      "Geometry and speed estimate, not a force simulation. Check with a prototype.",
      `CCW = ${spinText(1)}, CW = ${spinText(-1)}, as seen in this view.`,
      ...d.motors.flatMap((m) => {
        const runs = a.belts.filter((b) => b.motorId === m.id);
        const word = (b: (typeof runs)[number]) => (b.method === "belt" ? `${b.loopCount ?? "?"} ${d.belt.kind.startsWith("chain") ? "links" : "T"}` : b.method);
        return runs.length ? [`${m.name} belts: ${runs.map((b) => `${b.from}-${b.to} (${word(b)})`).join(", ")}`] : [];
      }),
    ],
  };
}

export const ROLLER_MODES: { id: RollerMode; label: string }[] = [
  { id: "both", label: "Rollers on both sides" },
  { id: "left", label: "Rollers left of travel, plate right" },
  { id: "right", label: "Rollers right of travel, plate left" },
];

