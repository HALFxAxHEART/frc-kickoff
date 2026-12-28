import { ellipseBoxContact, ellipseCircleContact, ellipseSupport, shellInertiaPerMass, type Ellipse, type EllipseContact } from "./ellipse";
import { lieOf, pieceLies, type GamePiece, type PieceLie } from "./game-pieces";
import { boxOutline, outlineBoxContacts, outlineCircleContact, outlineExtent, outlineInertia, outlineRadius, type Outline } from "./outline";
import { getMotor, freeSpeedRadPerSec } from "./motors";
import { INCH_TO_M, LB_TO_KG } from "./units";

/**
 * 2D side-view roller intake sandbox. Everything is in the ROBOT's frame: the robot sits still and
 * the carpet slides toward it at the drive speed (same physics as the robot driving at a piece
 * that is sitting still on the field). x = forward from the frame perimeter (+ = out in front of
 * the robot), y = up from the carpet. Inputs are inches/lb; the simulation runs in SI internally.
 *
 * Contact model: a stiff spring + damper pushes overlapping circles apart (normal force N), and
 * friction (up to mu * N) tries to make the two surfaces move together. That is enough to show the
 * real behaviours students care about: rollers that grab vs. rollers that just shove the piece,
 * pieces that stall in a pinch, and roller motors that bog down when there's too much squish.
 */

export type RollerSurfaceId =
  | "poly-bare"
  | "poly-grip"
  | "poly-silicone"
  | "compliant-wheel"
  | "flex-wheel"
  | "star-flex-30a"
  | "star-flex-45a"
  | "star-flex-60a"
  | "stealth-wheel";

export interface RollerSurfaceSpec {
  id: RollerSurfaceId;
  label: string;
  /** "tube" = a polycarb tube cover, "wheel" = a wheel slid onto the bar */
  kind: "tube" | "wheel";
  /** Rough friction coefficient against smooth plastic game pieces (PVC / foam-core). ESTIMATE — measure yours. */
  mu: number;
  /** How hard it pushes back per unit of squish, N/m. ESTIMATE from wheel durometer / tube stiffness. */
  stiffnessNPerM: number;
  note: string;
}

export const ROLLER_SURFACES: RollerSurfaceSpec[] = [
  { id: "poly-bare", label: "Polycarb tube, bare", kind: "tube", mu: 0.3, stiffnessNPerM: 8000, note: "Smooth and hard: slides on PVC. Fine for guide rollers, poor for grabbing." },
  { id: "poly-grip", label: "Polycarb tube + grip tape", kind: "tube", mu: 0.9, stiffnessNPerM: 8000, note: "Cheap, durable, lots of grip. Stiffer than wheels, so a little squish squeezes hard." },
  { id: "poly-silicone", label: "Polycarb tube + silicone sleeve", kind: "tube", mu: 1.0, stiffnessNPerM: 6000, note: "Grippy and a little soft. Sleeves can roll or tear at the ends: glue or tape them." },
  { id: "compliant-wheel", label: "Compliant wheels", kind: "wheel", mu: 1.0, stiffnessNPerM: 2500, note: "Soft rubber-like wheels: lots of squish, forgiving height. Wear over a season." },
  { id: "flex-wheel", label: "Flex wheels", kind: "wheel", mu: 1.1, stiffnessNPerM: 5000, note: "Spoked urethane wheels: grippy, medium squish, very durable." },
  // WCP Star Flex Wheels: silicone, 30A / 45A / 60A, 1.625-4 in on 1/2 in hex (and 5 in). The points bend, so they squish a lot for their size.
  { id: "star-flex-30a", label: "WCP Star Flex wheels, 30A (soft)", kind: "wheel", mu: 1.2, stiffnessNPerM: 1500, note: "Silicone stars that fold around the piece. Most grip and squish; wears fastest." },
  { id: "star-flex-45a", label: "WCP Star Flex wheels, 45A (medium)", kind: "wheel", mu: 1.1, stiffnessNPerM: 3000, note: "The middle choice: good grip, holds its shape. A sensible first pick." },
  { id: "star-flex-60a", label: "WCP Star Flex wheels, 60A (hard)", kind: "wheel", mu: 1.0, stiffnessNPerM: 6000, note: "Stiffer points: less squish, longest life. Good for feeders and funnels." },
  { id: "stealth-wheel", label: "Stealth (hard urethane) wheels", kind: "wheel", mu: 0.6, stiffnessNPerM: 40000, note: "Hard and smooth. 4795 found them too slippery on coral in 2025." },
];

export function getSurface(id: RollerSurfaceId, surfaces: RollerSurfaceSpec[] = ROLLER_SURFACES): RollerSurfaceSpec {
  const s = surfaces.find((x) => x.id === id) ?? ROLLER_SURFACES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown roller surface: ${id}`);
  return s;
}

export interface GamePieceSpec {
  id: string;
  name: string;
  diameterIn: number;
  weightLb: number;
  /** "tube" (mass at the outside, I = m r^2), "ball" (hollow ball, I = 2/3 m r^2) or "ellipsoid" (hollow, longer than it is wide) */
  shape: "tube" | "ball" | "ellipsoid";
  /** How hard the piece itself is, N/m. PVC coral is very stiff; a foam ball is soft. */
  stiffnessNPerM: number;
  /** Friction of the piece sliding on carpet */
  carpetMu: number;
  /** Tubes and ellipsoids: how long the piece is. Tubes (coral: 11-7/8 in). Used when it points at the robot or stands up. */
  lengthIn?: number;
}

/** Which way a tube lies on the carpet, as seen from the side of the robot. */
export type PieceOrientation = "sideways" | "end-on" | "standing";

/** The piece as the simulator sees it from the side: a circle, a box or an ellipse (half-width hx along x, half-height hy). */
export type PieceShape = { kind: "circle"; r: number } | { kind: "box"; hx: number; hy: number } | { kind: "ellipse"; hx: number; hy: number };

export function pieceShapeIn(piece: GamePieceSpec, orientation: PieceOrientation = "sideways"): PieceShape {
  const r = piece.diameterIn / 2;
  const len = piece.lengthIn ?? 0;
  if (piece.shape === "ellipsoid" && orientation !== "sideways" && len > piece.diameterIn) {
    return orientation === "end-on" ? { kind: "ellipse", hx: len / 2, hy: r } : { kind: "ellipse", hx: r, hy: len / 2 };
  }
  if (piece.shape !== "tube" || orientation === "sideways" || len <= piece.diameterIn) return { kind: "circle", r };
  return orientation === "end-on" ? { kind: "box", hx: len / 2, hy: r } : { kind: "box", hx: r, hy: len / 2 };
}

export const GAME_PIECE_PRESETS: GamePieceSpec[] = [
  { id: "coral-2025", name: "Coral (2025)", diameterIn: 4.5, weightLb: 1.5, shape: "tube", stiffnessNPerM: 200000, carpetMu: 0.4, lengthIn: 11.875 },
  { id: "cargo-2022", name: "Cargo (2022)", diameterIn: 9.5, weightLb: 0.6, shape: "ball", stiffnessNPerM: 6000, carpetMu: 0.6 },
  { id: "football", name: "Football (practice piece)", diameterIn: 7.52, lengthIn: 11.42, weightLb: 1, shape: "ellipsoid", stiffnessNPerM: 20000, carpetMu: 0.7 },
];

/** The ways a piece can lie in this lab: the shared ones, plus a football balanced on its nose (old saves use it). */
export function rollerLies(piece: GamePiece): PieceLie[] {
  const all = pieceLies(piece);
  if (piece.kind !== "football" || piece.lengthIn <= piece.widthIn) return all;
  const nose = lieOf(piece, "nose");
  const L = piece.lengthIn / 2;
  const W = piece.widthIn / 2;
  return [...all, { id: "standing", label: "Standing on its nose", side: { kind: "ellipse", a: W, b: L }, top: nose.top, roundSide: false, roundTop: true }];
}

export const rollerLie = (piece: GamePiece, id: string | undefined): PieceLie => {
  const all = rollerLies(piece);
  return all.find((q) => q.id === id) ?? all[0]!;
};

/** Everything the lab needs to know about the piece as it lies. Inches, except the inertia. */
export interface LabPiece {
  /** side view: x = travel, y = up, centred on the piece's middle */
  outline: Outline;
  /** a circle from the side */
  round: boolean;
  halfWidthIn: number;
  halfHeightIn: number;
  /** the smaller side view size: what a pinch between two rollers squeezes */
  sizeIn: number;
  weightLb: number;
  stiffnessNPerM: number;
  carpetMu: number;
  /** moment of inertia per kg of piece, m^2 */
  inertiaPerMassM2: number;
}

const isCircle = (o: Outline): boolean => o.kind === "ellipse" && Math.abs(o.a - o.b) < 1e-9;

function gameInertia(piece: GamePiece, lieId: string, side: Outline): number {
  const R = (piece.widthIn / 2) * INCH_TO_M;
  const L = piece.lengthIn * INCH_TO_M;
  const hole = (piece.holeIn / 2) * INCH_TO_M;
  switch (piece.kind) {
    case "ball":
      return (2 / 3) * R * R;
    case "football": {
      const shell = shellInertiaPerMass(L / 2, R);
      return lieId === "across" ? shell.long : shell.across;
    }
    case "tube":
      return lieId === "across" ? R * R : (R * R) / 2 + (L * L) / 12;
    case "disc": {
      const rim = (L / 2) ** 2 + hole * hole;
      return lieId === "rolling" ? rim / 2 : rim / 4 + (piece.heightIn * INCH_TO_M) ** 2 / 12;
    }
    default:
      return outlineInertia(side) * INCH_TO_M * INCH_TO_M;
  }
}

/** The side view of an old-style piece (saves from before the shared game piece list). */
function specLabPiece(piece: GamePieceSpec, orientation: PieceOrientation): LabPiece {
  const shape = pieceShapeIn(piece, orientation);
  const rp = (piece.diameterIn / 2) * INCH_TO_M;
  const len = (piece.lengthIn ?? piece.diameterIn) * INCH_TO_M;
  const outline: Outline = shape.kind === "circle" ? { kind: "ellipse", a: shape.r, b: shape.r } : shape.kind === "ellipse" ? { kind: "ellipse", a: shape.hx, b: shape.hy } : boxOutline(shape.hx, shape.hy);
  let inertia: number;
  if (piece.shape === "ellipsoid") {
    const shell = shellInertiaPerMass(len / 2, rp);
    inertia = shape.kind === "circle" ? shell.long : shell.across;
  } else if (shape.kind === "circle") inertia = piece.shape === "tube" ? rp * rp : (2 / 3) * rp * rp;
  // a thin-walled tube tumbling end over end: m (r^2 / 2 + L^2 / 12)
  else inertia = (rp * rp) / 2 + (len * len) / 12;
  const halfWidthIn = shape.kind === "circle" ? shape.r : shape.hx;
  const halfHeightIn = shape.kind === "circle" ? shape.r : shape.hy;
  return { outline, round: shape.kind === "circle", halfWidthIn, halfHeightIn, sizeIn: piece.diameterIn, weightLb: piece.weightLb, stiffnessNPerM: piece.stiffnessNPerM, carpetMu: piece.carpetMu, inertiaPerMassM2: inertia };
}

export function labPiece(cfg: Pick<IntakeLabConfig, "piece" | "lie" | "orientation">): LabPiece {
  const piece = cfg.piece;
  if (!("kind" in piece)) return specLabPiece(piece, cfg.orientation ?? "sideways");
  const lie = rollerLie(piece, cfg.lie);
  const e = outlineExtent(lie.side, 0);
  const halfWidthIn = Math.max(e.left, e.right);
  return {
    outline: lie.side,
    round: isCircle(lie.side),
    halfWidthIn,
    halfHeightIn: e.down,
    sizeIn: 2 * Math.min(halfWidthIn, e.down),
    weightLb: piece.weightLb,
    stiffnessNPerM: piece.stiffnessNPerM,
    carpetMu: piece.carpetMu,
    inertiaPerMassM2: gameInertia(piece, lie.id, lie.side),
  };
}

export interface IntakeBar {
  id: string;
  /** Center of the bar, inches. x forward of the frame perimeter, y above the carpet. */
  xIn: number;
  yIn: number;
  tubeOdIn: number;
  tubeSurface: RollerSurfaceId;
  /** 0 = no wheels on this bar */
  wheelOdIn: number;
  wheelSurface: RollerSurfaceId;
  /** Motor turns per bar turn */
  ratio: number;
  /** "under": the piece goes under this bar (bar spins so its bottom moves toward the robot).
   *  "over": the piece rides over it (its top moves toward the robot). */
  passes: "under" | "over";
}

export interface IntakeLabConfig {
  piece: GamePiece | GamePieceSpec;
  /** How a shared game piece lies (rollerLies). Ignored for old-style pieces, which use `orientation`. */
  lie?: string;
  /** Where the piece starts on the carpet, inches in front of the frame perimeter */
  pieceStartXIn: number;
  bars: IntakeBar[];
  driveSpeedFtPerSec: number;
  rollerMotorId: string;
  /** Roller motor output, 0..1 (like percent output) */
  rollerOutput: number;
  bumper: { depthIn: number; bottomIn: number; topIn: number };
  /** Optional measured friction/stiffness values that replace the built-in estimates */
  surfaces?: RollerSurfaceSpec[];
  /** How a tube-shaped piece lies on the carpet (balls ignore this) */
  orientation?: PieceOrientation;
  maxTimeS?: number;
}

/** What actually touches the piece on a bar: the bigger of the tube and its wheels. */
export function barContact(bar: IntakeBar, surfaces?: RollerSurfaceSpec[]): { radiusIn: number; surface: RollerSurfaceSpec } {
  const useWheel = bar.wheelOdIn > bar.tubeOdIn;
  return useWheel
    ? { radiusIn: bar.wheelOdIn / 2, surface: getSurface(bar.wheelSurface, surfaces) }
    : { radiusIn: bar.tubeOdIn / 2, surface: getSurface(bar.tubeSurface, surfaces) };
}

export interface BarAnalysis {
  id: string;
  contactDiameterIn: number;
  surface: RollerSurfaceSpec;
  /** Bar speed with the motor spinning freely at the chosen output */
  freeRpm: number;
  surfaceSpeedFtPerSec: number;
  /** Surface speed divided by drive speed. Want 2 or more on the front bar. */
  speedRatioToDrive: number;
  /** Smallest contact angle where friction can win: atan(1 / mu) */
  minGrabAngleDeg: number;
  /** Angle above level of the contact line (from where it touches the piece to the bar's center), at first touch with a
   *  piece on the carpet. Sideways tube/ball: from the piece's center. End-on / standing tube: from the top front corner.
   *  0 = it hits the flat end face square on. null = the bar never touches the piece (too high). */
  firstTouchAngleDeg: number | null;
  /** How much the piece on the carpet would have to squish to pass under this bar (inches, <= 0 means it fits without touching) */
  floorSquishIn: number;
  /** Where that first touch happens: the piece's centre x and the contact point, inches */
  touch: { cxIn: number; pxIn: number; pyIn: number } | null;
}

export interface IntakeAnalysis {
  bars: BarAnalysis[];
  piece: LabPiece;
  /** How tall the piece is on the carpet (in) */
  pieceHeightIn: number;
  /** The bar a piece on the carpet hits first (furthest forward that it can touch) */
  frontBarId: string | null;
  /** Pinch points: an "under" bar and an "over" bar close enough that the piece squeezes between them */
  gaps: { fromId: string; toId: string; gapIn: number; squishIn: number }[];
}

/** Slides the piece along the carpet in from the front until it first meets the bar. null = it passes under. */
export function firstTouch(piece: LabPiece, barX: number, barY: number, barR: number): { angleDeg: number; cxIn: number; pxIn: number; pyIn: number } | null {
  const at = (cx: number) => outlineCircleContact(piece.outline, { cx, cy: piece.halfHeightIn, angle: 0 }, barX, barY, barR);
  const clear = barX + piece.halfWidthIn + barR + 1;
  // walk in from clear until it touches, then halve the last step
  const step = Math.max(0.1, Math.min(barR, piece.halfWidthIn) / 2);
  let hi = clear;
  let lo: number | null = null;
  for (let x = clear - step; x >= barX - piece.halfWidthIn - barR; x -= step) {
    if (at(x)) {
      lo = x;
      break;
    }
    hi = x;
  }
  if (lo === null) return null;
  let inner: number = lo;
  for (let i = 0; i < 40; i++) {
    const mid: number = (inner + hi) / 2;
    if (at(mid)) inner = mid;
    else hi = mid;
  }
  const hit = at(inner)!;
  return { angleDeg: (Math.atan2(-hit.ny, hit.nx) * 180) / Math.PI, cxIn: inner, pxIn: hit.px, pyIn: hit.py };
}

export function analyzeIntake(cfg: IntakeLabConfig): IntakeAnalysis {
  const motor = getMotor(cfg.rollerMotorId);
  const piece = labPiece(cfg);
  const rp = piece.halfHeightIn;
  const pieceHeightIn = piece.halfHeightIn * 2;
  const driveInPerSec = Math.max(cfg.driveSpeedFtPerSec * 12, 1e-6);
  const bars: BarAnalysis[] = cfg.bars.map((bar) => {
    const { radiusIn, surface } = barContact(bar, cfg.surfaces);
    const freeRpm = (motor.freeSpeedRPM * cfg.rollerOutput) / Math.max(bar.ratio, 1e-6);
    const surfaceInPerSec = (Math.PI * 2 * radiusIn * freeRpm) / 60;
    let firstTouchAngleDeg: number | null = null;
    let touch: BarAnalysis["touch"] = null;
    if (piece.round) {
      const reach = rp + radiusIn;
      const dy = bar.yIn - rp;
      if (Math.abs(dy) < reach) {
        const th = Math.asin(dy / reach);
        firstTouchAngleDeg = (th * 180) / Math.PI;
        const cx = bar.xIn + reach * Math.cos(th);
        touch = { cxIn: cx, pxIn: cx - rp * Math.cos(th), pyIn: rp + rp * Math.sin(th) };
      }
    } else {
      const hit = firstTouch(piece, bar.xIn, bar.yIn, radiusIn);
      if (hit) {
        // a flat face met square on reads as exactly zero
        firstTouchAngleDeg = Math.abs(hit.angleDeg) < 1e-6 ? 0 : hit.angleDeg;
        touch = { cxIn: hit.cxIn, pxIn: hit.pxIn, pyIn: hit.pyIn };
      }
    }
    return {
      id: bar.id,
      contactDiameterIn: radiusIn * 2,
      surface,
      freeRpm,
      surfaceSpeedFtPerSec: surfaceInPerSec / 12,
      speedRatioToDrive: surfaceInPerSec / driveInPerSec,
      minGrabAngleDeg: (Math.atan(1 / surface.mu) * 180) / Math.PI,
      firstTouchAngleDeg,
      floorSquishIn: pieceHeightIn - (bar.yIn - radiusIn),
      touch,
    };
  });
  const touchable = cfg.bars
    .map((b, i) => ({ b, a: bars[i] }))
    .filter(({ a }) => a !== undefined && a.firstTouchAngleDeg !== null)
    .sort((p, q) => q.b.xIn - p.b.xIn);
  const gaps: IntakeAnalysis["gaps"] = [];
  for (const a of cfg.bars) {
    if (a.passes !== "under") continue;
    for (const b of cfg.bars) {
      if (b.passes !== "over") continue;
      const gap = Math.hypot(a.xIn - b.xIn, a.yIn - b.yIn) - barContact(a, cfg.surfaces).radiusIn - barContact(b, cfg.surfaces).radiusIn;
      // only pairs the piece can actually be squeezed between
      if (gap < piece.sizeIn + 0.5) gaps.push({ fromId: a.id, toId: b.id, gapIn: gap, squishIn: piece.sizeIn - gap });
    }
  }
  return { bars, piece, pieceHeightIn, frontBarId: touchable[0]?.b.id ?? null, gaps };
}

// ---------------------------------------------------------------------------------------------
// Time-domain simulation

export interface ContactForce {
  /** "floor" | "bumper" | bar id */
  with: string;
  /** Contact point, inches */
  xIn: number;
  yIn: number;
  /** Force ON the piece, newtons */
  fx: number;
  fy: number;
}

export interface IntakeFrame {
  t: number;
  xIn: number;
  yIn: number;
  angleRad: number;
  rollerRpmFraction: number;
  contacts: ContactForce[];
}

export type IntakeOutcome =
  | { kind: "in"; timeS: number }
  | { kind: "stuck"; timeS: number; nearBarId: string | null }
  | { kind: "missed"; timeS: number }
  | { kind: "thrown"; timeS: number }
  | { kind: "timeout"; timeS: number };

export interface IntakeSimResult {
  frames: IntakeFrame[];
  outcome: IntakeOutcome;
  /** Highest roller-motor torque needed, as a fraction of the motor's stall torque */
  peakMotorLoadFraction: number;
  /** Lowest roller speed seen, as a fraction of its free speed (1 = never slowed down) */
  minRollerSpeedFraction: number;
  /** Biggest push between a bar and the piece, newtons */
  peakBarForceN: number;
  /** Biggest push per bar (by bar id), newtons */
  peakForceByBarN: Record<string, number>;
  /** Where the piece really started: moved further out when the asked spot was inside a roller or the bumper */
  startXIn: number;
}

const G = 9.81;

/** The asked start, or the first clear spot beyond it. */
export function clearStartXIn(cfg: IntakeLabConfig, piece: LabPiece = labPiece(cfg)): number {
  const box = { x0: 0, x1: cfg.bumper.depthIn, y0: cfg.bumper.bottomIn, y1: cfg.bumper.topIn };
  const bars = cfg.bars.map((b) => ({ x: b.xIn, y: b.yIn, r: barContact(b, cfg.surfaces).radiusIn }));
  let x = cfg.pieceStartXIn;
  for (let i = 0; i < 600; i++, x += 0.25) {
    const at = { cx: x, cy: piece.halfHeightIn, angle: 0 };
    if (outlineBoxContacts(piece.outline, at, box).length === 0 && bars.every((b) => !outlineCircleContact(piece.outline, at, b.x, b.y, b.r))) break;
  }
  return x;
}

export function simulateIntake(cfg: IntakeLabConfig): IntakeSimResult {
  const motor = getMotor(cfg.rollerMotorId);
  const piece = labPiece(cfg);
  const inches = piece.outline;
  const circleR = piece.round ? piece.halfHeightIn * INCH_TO_M : null;
  const outline: Outline =
    inches.kind === "ellipse"
      ? { kind: "ellipse", a: inches.a * INCH_TO_M, b: inches.b * INCH_TO_M }
      : { kind: "poly", corner: inches.corner * INCH_TO_M, pts: inches.pts.map((p) => ({ x: p.x * INCH_TO_M, y: p.y * INCH_TO_M })) };
  const rp = (piece.sizeIn / 2) * INCH_TO_M;
  const halfWidth = piece.halfWidthIn * INCH_TO_M;
  /** half-height of the piece as it sits on the carpet */
  const restHalfHeight = piece.halfHeightIn * INCH_TO_M;
  const m = Math.max(piece.weightLb * LB_TO_KG, 0.009);
  const I = m * piece.inertiaPerMassM2;
  const startXIn = clearStartXIn(cfg, piece);
  const vFloor = -cfg.driveSpeedFtPerSec * 0.3048;
  const bumper = {
    x0: 0,
    x1: cfg.bumper.depthIn * INCH_TO_M,
    y0: cfg.bumper.bottomIn * INCH_TO_M,
    y1: cfg.bumper.topIn * INCH_TO_M,
  };
  const bars = cfg.bars.map((bar) => {
    const { radiusIn, surface } = barContact(bar, cfg.surfaces);
    return {
      id: bar.id,
      x: bar.xIn * INCH_TO_M,
      y: bar.yIn * INCH_TO_M,
      r: radiusIn * INCH_TO_M,
      mu: surface.mu,
      k: 1 / (1 / surface.stiffnessNPerM + 1 / piece.stiffnessNPerM),
      ratio: Math.max(bar.ratio, 1e-6),
      // sign of the bar's spin (counter-clockwise = +). See IntakeBar.passes.
      spin: bar.passes === "under" ? -1 : 1,
    };
  });
  const motorFreeRad = freeSpeedRadPerSec(motor) * cfg.rollerOutput;

  // state
  let x = startXIn * INCH_TO_M;
  let y = restHalfHeight;
  let vx = 0;
  let vy = 0;
  let w = 0;
  let angle = 0;
  let motorSpeedFrac = 1; // roller motor speed as a fraction of its commanded free speed
  let loadTorque = 0;

  const kFloor = 1 / (1 / 50000 + 1 / piece.stiffnessNPerM);
  const kBumper = 1 / (1 / 8000 + 1 / piece.stiffnessNPerM);
  // Light, stiff pieces ring faster than heavy soft ones: keep the step well under that time (the usual pieces stay at 5e-5 s).
  const reachM = outlineRadius(outline);
  const effMass = 1 / (1 / m + (reachM * reachM) / I);
  const dt = Math.min(5e-5, Math.sqrt(effMass / Math.max(kFloor, kBumper, ...bars.map((b) => b.k))) / 20);
  const maxT = cfg.maxTimeS ?? 3;
  const frameEvery = 1 / 120;
  const frames: IntakeFrame[] = [];
  let nextFrame = 0;
  let peakLoad = 0;
  let minSpeed = 1;
  let peakBarForce = 0;
  const peakForceByBar: Record<string, number> = {};
  let firstBarTouchT: number | null = null;
  let lastProgressX = x;
  let lastProgressT = 0;
  let lastBarTouched: string | null = null;
  let outcome: IntakeOutcome | null = null;

  const vEps = 0.02; // m/s: smooths friction around zero slip so the integration stays stable

  for (let t = 0; t <= maxT; t += dt) {
    let fx = 0;
    let fy = -m * G;
    let torque = 0;
    let stepLoad = 0;
    const contacts: ContactForce[] = [];
    const at = { cx: x, cy: y, angle };

    /**
     * One contact. (px, py) = the touching point on the piece, (nx, ny) = unit normal pushing INTO the piece,
     * depth = overlap. Spring + damper along n, friction (up to mu * N) along the surface.
     */
    const contact = (who: string, px: number, py: number, nx: number, ny: number, depth: number, k: number, mu: number, surfVx: number, surfVy: number): number => {
      const rx = px - x;
      const ry = py - y;
      // velocity of the piece's material at the contact point: v + w x r
      const pvx = vx - w * ry;
      const pvy = vy + w * rx;
      const c = 2 * 0.4 * Math.sqrt(k * m);
      const depthRate = -(pvx * nx + pvy * ny);
      const N = Math.max(0, k * depth + c * depthRate);
      if (N <= 0) return 0;
      const tx = -ny;
      const ty = nx;
      const vt = (pvx - surfVx) * tx + (pvy - surfVy) * ty;
      let Ft = -mu * N * Math.tanh(vt / vEps);
      // flat-sided pieces touch at single corners: friction may stop the slip, never reverse it in one step
      if (outline.kind === "poly") Ft = Math.sign(Ft) * Math.min(Math.abs(Ft), (effMass * Math.abs(vt)) / dt / 2);
      const Fx = N * nx + Ft * tx;
      const Fy = N * ny + Ft * ty;
      fx += Fx;
      fy += Fy;
      torque += rx * Fy - ry * Fx;
      contacts.push({ with: who, xIn: px / INCH_TO_M, yIn: py / INCH_TO_M, fx: Fx, fy: Fy });
      return Ft;
    };

    const ell: Ellipse | null = outline.kind === "ellipse" && circleR === null ? { ...at, a: outline.a, b: outline.b } : null;
    const hitWith = (who: string, hit: EllipseContact, k: number, mu: number, sx: number, sy: number) => contact(who, hit.px, hit.py, hit.nx, hit.ny, hit.depth, k, mu, sx, sy);

    // carpet
    if (circleR !== null) {
      if (y < circleR) contact("floor", x, y - circleR, 0, 1, circleR - y, kFloor, piece.carpetMu, vFloor, 0);
    } else if (ell) {
      const low = ellipseSupport(ell, 0, -1);
      if (low.y < 0) contact("floor", low.x, low.y, 0, 1, -low.y, kFloor, piece.carpetMu, vFloor, 0);
    } else if (outline.kind === "poly") {
      const c = Math.cos(angle);
      const sn = Math.sin(angle);
      for (const q of outline.pts) {
        const px = x + q.x * c - q.y * sn;
        const py = y + q.x * sn + q.y * c - outline.corner;
        if (py < 0) contact("floor", px, py, 0, 1, -py, kFloor, piece.carpetMu, vFloor, 0);
      }
    }

    // bumper (axis-aligned box, fixed to the robot)
    if (circleR !== null) {
      const qx = Math.min(Math.max(x, bumper.x0), bumper.x1);
      const qy = Math.min(Math.max(y, bumper.y0), bumper.y1);
      const dx = x - qx;
      const dy = y - qy;
      const d = Math.hypot(dx, dy);
      if (d < circleR && d > 1e-9) contact("bumper", x - (dx / d) * circleR, y - (dy / d) * circleR, dx / d, dy / d, circleR - d, kBumper, 0.4, 0, 0);
    } else if (ell) {
      const hit = ellipseBoxContact(ell, bumper);
      if (hit) hitWith("bumper", hit, kBumper, 0.4, 0, 0);
    } else {
      for (const hit of outlineBoxContacts(outline, at, bumper)) hitWith("bumper", hit, kBumper, 0.4, 0, 0);
    }

    // bars
    const barSpeed = motorFreeRad * motorSpeedFrac;
    for (const b of bars) {
      // closest point on the piece to the bar's center, and the normal from the bar into the piece
      let found: EllipseContact | null;
      if (circleR !== null) {
        const dx = x - b.x;
        const dy = y - b.y;
        const d = Math.hypot(dx, dy);
        const depth = circleR + b.r - d;
        found = depth <= 0 || d < 1e-9 ? null : { depth, nx: dx / d, ny: dy / d, px: x - (dx / d) * circleR, py: y - (dy / d) * circleR };
      } else found = ell ? ellipseCircleContact(ell, b.x, b.y, b.r) : outlineCircleContact(outline, at, b.x, b.y, b.r);
      if (!found) continue;
      const { px: qx, py: qy, nx, ny, depth } = found;
      const omega = (b.spin * barSpeed) / b.ratio;
      // bar surface velocity at the point facing the piece: omega x (r * n)
      const sx = -omega * b.r * ny;
      const sy = omega * b.r * nx;
      const before = contacts.length;
      const Ft = contact(b.id, qx, qy, nx, ny, depth, b.k, b.mu, sx, sy);
      if (contacts.length > before) {
        const c = contacts[contacts.length - 1]!;
        const push = Math.hypot(c.fx, c.fy);
        peakBarForce = Math.max(peakBarForce, push);
        peakForceByBar[b.id] = Math.max(peakForceByBar[b.id] ?? 0, push);
        lastBarTouched = b.id;
        if (firstBarTouchT === null) firstBarTouchT = t;
      }
      // the friction force on the piece pushes back on the bar's surface; reflect it through the gearing
      stepLoad += Math.abs(Ft * b.r) / b.ratio;
    }

    // roller motor: quasi-static on its torque-speed line (speed drops as load rises)
    loadTorque += (stepLoad - loadTorque) * Math.min(1, dt / 0.01);
    const stallAtOutput = motor.stallTorqueNm * Math.max(cfg.rollerOutput, 1e-6);
    motorSpeedFrac = Math.max(0, 1 - loadTorque / stallAtOutput);
    peakLoad = Math.max(peakLoad, loadTorque / motor.stallTorqueNm);
    if (cfg.rollerOutput > 0) minSpeed = Math.min(minSpeed, motorSpeedFrac);

    // integrate (semi-implicit Euler)
    vx += (fx / m) * dt;
    vy += (fy / m) * dt;
    w += (torque / I) * dt;
    x += vx * dt;
    y += vy * dt;
    angle += w * dt;

    if (t >= nextFrame) {
      frames.push({ t, xIn: x / INCH_TO_M, yIn: y / INCH_TO_M, angleRad: angle, rollerRpmFraction: motorSpeedFrac, contacts });
      nextFrame += frameEvery;
    }

    // outcome checks
    if (x < -rp * 0.2 && y > bumper.y0 + restHalfHeight * 0.5) {
      outcome = { kind: "in", timeS: t };
      break;
    }
    if (x < bumper.x1 + halfWidth + 0.02 && y < bumper.y1 && firstBarTouchT === null && t > 0.2 && Math.abs(vx) < 0.05) {
      outcome = { kind: "missed", timeS: t };
      break;
    }
    if (y > 1.5 || x > startXIn * INCH_TO_M + 0.6) {
      outcome = { kind: "thrown", timeS: t };
      break;
    }
    // moving half an inch toward the robot counts as progress
    if (x < lastProgressX - 0.0127) {
      lastProgressX = x;
      lastProgressT = t;
    }
    if (firstBarTouchT !== null && t - Math.max(lastProgressT, firstBarTouchT) > 0.75) {
      outcome = { kind: "stuck", timeS: t, nearBarId: lastBarTouched };
      break;
    }
  }

  frames.push({ t: (frames[frames.length - 1]?.t ?? -frameEvery) + frameEvery, xIn: x / INCH_TO_M, yIn: y / INCH_TO_M, angleRad: angle, rollerRpmFraction: motorSpeedFrac, contacts: [] });
  return {
    frames,
    outcome: outcome ?? { kind: "timeout", timeS: maxT },
    peakMotorLoadFraction: peakLoad,
    minRollerSpeedFraction: minSpeed,
    peakBarForceN: peakBarForce,
    peakForceByBarN: peakForceByBar,
    startXIn,
  };
}

// ---------------------------------------------------------------------------------------------
// Fitting the starting layout to a piece

export type RollerFit =
  | { ok: true; bars: IntakeBar[]; pieceStartXIn: number; tried: number }
  | { ok: false; reason: string; tried: number };

/** Changes from the first guess, the ones that most often work first: [squeeze choice, grab angle, wheel size, reach, extra height] */
const FIT_TRIES: [number, number, number, number, number][] = [];
for (const sq of [0, 1]) for (const angle of [55, 68, 45]) for (const wheel of [0, 3]) for (const reach of [13, 16]) for (const up of [0, 2]) FIT_TRIES.push([sq, angle, wheel, reach, up]);
FIT_TRIES.sort((a, b) => changes(a) - changes(b));
function changes([sq, angle, wheel, reach, up]: [number, number, number, number, number]): number {
  return (sq ? 3 : 0) + (angle === 55 ? 0 : 2.5) + (wheel ? 1 : 0) + (reach === 13 ? 0 : 1.1) + (up ? 1.2 : 0);
}

/**
 * Rebuilds the five starting rollers around the piece (heights and gaps follow its size) and tries them in the simulator
 * until one brings it in. Bumper, speed, motor and surfaces stay the user's. `squeezeIn` is how far rollers like to press in.
 */
export function fitRollers(cfg: IntakeLabConfig, squeezeIn: number, maxTries = 24): RollerFit {
  const piece = labPiece(cfg);
  const h = piece.halfHeightIn * 2;
  const w = piece.halfWidthIn * 2;
  if (piece.sizeIn < 0.5)
    return {
      ok: false,
      tried: 0,
      reason: `Seen from the side it is only ${piece.sizeIn.toFixed(2)} in ${h < w ? "tall" : "thick"}. Rollers cannot get under or around something that thin, so no layout of rollers picks it up from the floor. Try another way for it to lie, or a suction cup or hook.`,
    };
  const top = cfg.bumper.topIn;
  const round2 = (v: number) => Math.round(v * 100) / 100;
  let tried = 0;
  for (const [sqChoice, angle, wheel, reach, up] of FIT_TRIES) {
    if (tried >= maxTries) break;
    const sq = sqChoice ? Math.min(1.2, h / 4) : Math.min(squeezeIn, h / 3);
    const R = wheel ? wheel / 2 : 1;
    const front = Math.max(R + 1.2, h / 2 + (h / 2 + R - sq) * Math.sin((angle * Math.PI) / 180));
    const bar = (id: string, xIn: number, yIn: number, passes: IntakeBar["passes"], wheelOdIn = 0): IntakeBar => ({
      id,
      xIn,
      yIn: round2(yIn),
      tubeOdIn: 2,
      tubeSurface: "poly-grip",
      wheelOdIn,
      wheelSurface: "star-flex-45a",
      ratio: 2,
      passes,
    });
    const bars = [
      bar("B1", reach, front, "under", wheel),
      bar("B2", 6.5, 1.6, "over"),
      bar("B3", 7.5, top + h + R - sq + up - 0.5, "under", wheel),
      bar("B4", cfg.bumper.depthIn - 0.2, top + 1.2, "over"),
      bar("B5", -1, top + h + R - sq + up + 1.2, "under", wheel),
    ];
    const pieceStartXIn = Math.ceil(Math.max(22, reach + R + w / 2 + 3));
    tried++;
    if (simulateIntake({ ...cfg, bars, pieceStartXIn }).outcome.kind === "in") return { ok: true, bars, pieceStartXIn, tried };
  }
  return {
    ok: false,
    tried,
    reason: `We tried ${tried} roller layouts for this piece (${w.toFixed(1)} in long and ${h.toFixed(1)} in tall as it lies) and none pulled it over the bumper. Try another way for it to lie, or move the rollers yourself.`,
  };
}
