/**
 * 2D side view of a single-pivot "slap-down" intake and one game piece.
 *
 * Same frame as the Intake Lab (robot frame, inches: x forward of the frame perimeter, y up from the carpet).
 * The carpet slides toward the robot at the drive speed and the piece starts at rest ON the carpet, so this is the
 * robot driving into a piece that is sitting still. Rollers ride on an arm that turns about one pivot; the arm sits on a
 * hard stop and the motor holds it there, so the piece can push it up.
 */
import { depthShares, pieceInertiaPerMass, pieceMassKg, stableDt } from "./ball";
import { contactPush, seriesStiffness, type Body } from "./contact";
import type { Box, EllipseContact } from "./ellipse";
import { lieOf, type GamePiece } from "./game-pieces";
import { freeSpeedRadPerSec, getMotor, motorTorqueNm } from "./motors";
import { outlineBoxContacts, outlineCircleContact, outlineExtent, outlineRadius, outlineSegmentContacts, scaleOutline, type Placed } from "./outline";
import { getSurface, type RollerSurfaceId } from "./roller-intake";
import { DEG_TO_RAD, INCH_TO_M, LB_TO_KG } from "./units";

const G = 9.81;

export interface SlapRoller {
  id: string;
  label: string;
  /** centre with the arm DOWN (arm angle 0), inches */
  x: number;
  y: number;
  r: number;
  surface: RollerSurfaceId;
  /** motor turns per roller turn */
  ratio: number;
  /** "under": the piece passes under it. "over": the piece rides over it. */
  spin: "under" | "over";
}

export interface SlapArm {
  pivot: { x: number; y: number };
  motorId: string;
  /** motor turns per arm turn */
  ratio: number;
  efficiency: number;
  currentLimitA: number;
  /** current the motor uses to hold the arm down while picking up */
  holdCurrentA: number;
  /** everything that turns about the pivot */
  massLb: number;
  /** arm angle when down (0 = exactly as drawn; + lifts) and when folded up, degrees */
  deployDeg: number;
  stowDeg: number;
}

export interface SlapdownConfig {
  piece: GamePiece;
  rollers: SlapRoller[];
  arm: SlapArm;
  rollerMotorId: string;
  /** 0..1 */
  rollerOutput: number;
  bumper: { depthIn: number; bottomIn: number; topIn: number };
  /** the fixed ramp and floor plate behind the intake that the piece ends up on */
  ramp: Box;
  /** the frame rails and modules, for the clearance check and drawings. Left out = FRAME_BOX. */
  frame?: Box;
  driveFtPerSec: number;
}

/** Arm-rotated position of a point drawn at arm angle 0. */
export function rotateAbout(pivot: { x: number; y: number }, p: { x: number; y: number }, deg: number): { x: number; y: number } {
  const c = Math.cos(deg * DEG_TO_RAD);
  const s = Math.sin(deg * DEG_TO_RAD);
  const dx = p.x - pivot.x;
  const dy = p.y - pivot.y;
  return { x: pivot.x + dx * c - dy * s, y: pivot.y + dx * s + dy * c };
}

/** Arm mass as equal point masses at the rollers that move (a roller on the pivot itself does not count). */
function armMassPoints(cfg: SlapdownConfig): { m: number; x: number; y: number }[] {
  const moving = cfg.rollers.filter((r) => Math.hypot(r.x - cfg.arm.pivot.x, r.y - cfg.arm.pivot.y) > 0.5);
  const m = (cfg.arm.massLb * LB_TO_KG) / Math.max(moving.length, 1);
  return moving.map((r) => ({ m, x: (r.x - cfg.arm.pivot.x) * INCH_TO_M, y: (r.y - cfg.arm.pivot.y) * INCH_TO_M }));
}

/** Gravity torque on the arm (N·m, + lifts) and its inertia about the pivot (kg·m²) at an arm angle. */
export function armGravity(cfg: SlapdownConfig, deg: number): { torqueNm: number; inertia: number } {
  return gravityOf(armMassPoints(cfg), deg);
}

/** The same with the masses already worked out, for the inner loop. */
function gravityOf(points: ReturnType<typeof armMassPoints>, deg: number): { torqueNm: number; inertia: number } {
  const c = Math.cos(deg * DEG_TO_RAD);
  const s = Math.sin(deg * DEG_TO_RAD);
  let torqueNm = 0;
  let inertia = 0.01;
  for (const p of points) {
    torqueNm += -p.m * G * (p.x * c - p.y * s);
    inertia += p.m * (p.x * p.x + p.y * p.y);
  }
  return { torqueNm, inertia };
}

export interface DeployFrame {
  t: number;
  armDeg: number;
}

export interface DeployResult {
  reached: boolean;
  timeS: number;
  /** arm speed when it hits the stop, degrees per second */
  impactDegPerSec: number;
  /** speed of the furthest roller when it hits, ft/s */
  impactTipFtPerSec: number;
  peakCurrentA: number;
  frames: DeployFrame[];
}

/** Motor drives the arm from one end to the other at full power, with the current limit. */
export function simulateDeploy(cfg: SlapdownConfig, direction: "deploy" | "stow" = "deploy"): DeployResult {
  const motor = getMotor(cfg.arm.motorId);
  const kt = motor.stallTorqueNm / motor.stallCurrentA;
  const from = direction === "deploy" ? cfg.arm.stowDeg : cfg.arm.deployDeg;
  const to = direction === "deploy" ? cfg.arm.deployDeg : cfg.arm.stowDeg;
  const dir = Math.sign(to - from) || 1;
  const cap = kt * cfg.arm.currentLimitA;
  let deg = from;
  let w = 0; // rad/s, + toward the target
  let peakA = 0;
  const frames: DeployFrame[] = [];
  let nextFrame = 0;
  const dt = 2e-4;
  const tipIn = Math.max(...cfg.rollers.map((r) => Math.hypot(r.x - cfg.arm.pivot.x, r.y - cfg.arm.pivot.y)));
  for (let t = 0; t <= 4; t += dt) {
    const { torqueNm, inertia } = armGravity(cfg, deg);
    const motorTorque = Math.max(-cap, Math.min(cap, motorTorqueNm(motor, w * cfg.arm.ratio)));
    peakA = Math.max(peakA, Math.abs(motorTorque) / kt);
    const net = motorTorque * cfg.arm.ratio * cfg.arm.efficiency + torqueNm * dir;
    w = Math.max(0, w + (net / inertia) * dt);
    deg += (dir * w * dt) / DEG_TO_RAD;
    if (t >= nextFrame) {
      frames.push({ t, armDeg: deg });
      nextFrame += 1 / 120;
    }
    if ((to - deg) * dir <= 0) {
      frames.push({ t, armDeg: to });
      return { reached: true, timeS: t, impactDegPerSec: w / DEG_TO_RAD, impactTipFtPerSec: (w * tipIn) / 12, peakCurrentA: peakA, frames };
    }
  }
  return { reached: false, timeS: 4, impactDegPerSec: 0, impactTipFtPerSec: 0, peakCurrentA: peakA, frames };
}

export interface Clearance {
  /** inches; negative = it hits */
  gapIn: number;
  rollerId: string;
  armDeg: number;
}

export interface SlapdownGeometry {
  bumper: Clearance;
  frame: Clearance;
  /** furthest reach in front of the bumper with the arm down, inches */
  reachPastBumperIn: number;
  stowedTopIn: number;
  stowedFrontIn: number;
}

/** The frame rails and swerve modules behind the bumper. */
export const FRAME_BOX: Box = { x0: -12, x1: 0, y0: 1, y1: 6.45 };

function circleBoxGap(x: number, y: number, r: number, box: Box): number {
  const dx = Math.max(box.x0 - x, 0, x - box.x1);
  const dy = Math.max(box.y0 - y, 0, y - box.y1);
  if (dx > 0 || dy > 0) return Math.hypot(dx, dy) - r;
  return -Math.min(x - box.x0, box.x1 - x, y - box.y0, box.y1 - y) - r;
}

/** Underside of the frame and modules above the carpet as the layouts are drawn. */
export const DEFAULT_FRAME_HEIGHT_IN = FRAME_BOX.y0;

/**
 * The robot raised (or lowered) by `liftIn`: everything bolted to it moves up together. Bumpers only move when asked,
 * because the rules fix the height zone they have to cover.
 */
export function liftSlapdown(cfg: SlapdownConfig, liftIn: number, bumpersMove: boolean): SlapdownConfig {
  const box = (b: Box): Box => ({ x0: b.x0, x1: b.x1, y0: b.y0 + liftIn, y1: b.y1 + liftIn });
  return {
    ...cfg,
    rollers: cfg.rollers.map((r) => ({ ...r, y: r.y + liftIn })),
    arm: { ...cfg.arm, pivot: { x: cfg.arm.pivot.x, y: cfg.arm.pivot.y + liftIn } },
    ramp: box(cfg.ramp),
    frame: box(cfg.frame ?? FRAME_BOX),
    bumper: bumpersMove ? { depthIn: cfg.bumper.depthIn, bottomIn: cfg.bumper.bottomIn + liftIn, topIn: cfg.bumper.topIn + liftIn } : cfg.bumper,
  };
}

/** Sweeps the arm between its two ends and finds the closest approach of any roller to the bumper and frame. */
export function slapdownGeometry(cfg: SlapdownConfig): SlapdownGeometry {
  const bumperBox: Box = { x0: 0, x1: cfg.bumper.depthIn, y0: cfg.bumper.bottomIn, y1: cfg.bumper.topIn };
  const none: Clearance = { gapIn: Infinity, rollerId: "", armDeg: 0 };
  let bumper = none;
  let frame = none;
  const steps = 300;
  for (let i = 0; i <= steps; i++) {
    const deg = cfg.arm.deployDeg + ((cfg.arm.stowDeg - cfg.arm.deployDeg) * i) / steps;
    for (const r of cfg.rollers) {
      const p = rotateAbout(cfg.arm.pivot, r, deg);
      const b = circleBoxGap(p.x, p.y, r.r, bumperBox);
      const f = circleBoxGap(p.x, p.y, r.r, cfg.frame ?? FRAME_BOX);
      if (b < bumper.gapIn) bumper = { gapIn: b, rollerId: r.id, armDeg: deg };
      if (f < frame.gapIn) frame = { gapIn: f, rollerId: r.id, armDeg: deg };
    }
  }
  const down = cfg.rollers.map((r) => ({ ...rotateAbout(cfg.arm.pivot, r, cfg.arm.deployDeg), r: r.r }));
  const up = cfg.rollers.map((r) => ({ ...rotateAbout(cfg.arm.pivot, r, cfg.arm.stowDeg), r: r.r }));
  return {
    bumper,
    frame,
    reachPastBumperIn: Math.max(...down.map((p) => p.x + p.r)) - cfg.bumper.depthIn,
    stowedTopIn: Math.max(...up.map((p) => p.y + p.r)),
    stowedFrontIn: Math.max(...up.map((p) => p.x + p.r)),
  };
}

export interface SlapContact {
  with: string;
  xIn: number;
  yIn: number;
  /** force on the piece, newtons */
  fx: number;
  fy: number;
}

export interface SlapFrame {
  t: number;
  xIn: number;
  yIn: number;
  angleRad: number;
  armDeg: number;
  /** piece motion energy + height + squish, joules */
  energyJ: number;
  contacts: SlapContact[];
}

export type SlapOutcome = { kind: "got"; timeS: number } | { kind: "stuck"; timeS: number } | { kind: "pushed"; timeS: number };

export interface SlapdownResult {
  outcome: SlapOutcome;
  /** first roller touch to in the robot, seconds (only when got) */
  pickupTimeS: number | null;
  rollerPeaks: { id: string; forceN: number; squishIn: number }[];
  /** roller motor torque needed as a fraction of stall */
  peakMotorLoadFraction: number;
  /** how far the piece pushed the arm up, degrees */
  peakArmLiftDeg: number;
  frames: SlapFrame[];
}

export interface SlapStart {
  xIn: number;
  yIn: number;
  angleRad: number;
  vxInPerSec: number;
  vyInPerSec: number;
}

export interface SlapOptions {
  dt?: number;
  /** the longest step to use when it is stable (a coarser one screens layouts quickly) */
  baseDt?: number;
  maxTimeS?: number;
  /** override the normal "resting on the carpet in front of the intake" start */
  start?: SlapStart;
  /** false = keep no animation frames (sweeps) */
  frames?: boolean;
}

/** `lie` is one of pieceLies(cfg.piece)[].id; an unknown one means the first. */
export function simulateSlapdown(cfg: SlapdownConfig, lie: string, opts: SlapOptions = {}): SlapdownResult {
  const maxT = opts.maxTimeS ?? 4;
  const piece = cfg.piece;
  const view = lieOf(piece, lie).side;
  const outline = scaleOutline(view, INCH_TO_M);
  // how far it reaches from its centre as it sits on the carpet, inches
  const rest = view.kind === "ellipse" ? { left: view.a, right: view.a, down: view.b, up: view.b } : outlineExtent(view, 0);
  const m = pieceMassKg(piece);
  const I = m * pieceInertiaPerMass(piece, view, false);
  const vFloor = -cfg.driveFtPerSec * 0.3048;

  const motor = getMotor(cfg.rollerMotorId);
  const armMotor = getMotor(cfg.arm.motorId);
  const holdTorque = (armMotor.stallTorqueNm / armMotor.stallCurrentA) * cfg.arm.holdCurrentA * cfg.arm.ratio * cfg.arm.efficiency;
  const motorFree = freeSpeedRadPerSec(motor) * cfg.rollerOutput;

  const pivot = { x: cfg.arm.pivot.x * INCH_TO_M, y: cfg.arm.pivot.y * INCH_TO_M };
  const rollers = cfg.rollers.map((r) => {
    const surface = getSurface(r.surface);
    return {
      id: r.id,
      x: r.x * INCH_TO_M,
      y: r.y * INCH_TO_M,
      r: r.r * INCH_TO_M,
      k: seriesStiffness(surface.stiffnessNPerM, piece.stiffnessNPerM),
      mu: piece.gripMu * surface.mu,
      ratio: Math.max(r.ratio, 1e-6),
      spin: r.spin === "under" ? -1 : 1,
    };
  });
  const toM = (box: Box): Box => ({ x0: box.x0 * INCH_TO_M, x1: box.x1 * INCH_TO_M, y0: box.y0 * INCH_TO_M, y1: box.y1 * INCH_TO_M });
  const bumper = toM({ x0: 0, x1: cfg.bumper.depthIn, y0: cfg.bumper.bottomIn, y1: cfg.bumper.topIn });
  const ramp = toM(cfg.ramp);
  const kFloor = seriesStiffness(50000, piece.stiffnessNPerM);
  const kBumper = seriesStiffness(8000, piece.stiffnessNPerM);
  const kRamp = seriesStiffness(30000, piece.stiffnessNPerM);

  const dt = opts.dt ?? stableDt(opts.baseDt ?? 4e-5, m, Math.max(kFloor, kBumper, kRamp, ...rollers.map((r) => r.k)));
  const reachIn = Math.max(...cfg.rollers.map((r) => rotateAbout(cfg.arm.pivot, r, cfg.arm.deployDeg).x + r.r));
  const start: SlapStart = opts.start ?? {
    xIn: reachIn + rest.left + 1,
    yIn: rest.down,
    angleRad: 0,
    vxInPerSec: -cfg.driveFtPerSec * 12,
    vyInPerSec: 0,
  };
  const body: Body = {
    x: start.xIn * INCH_TO_M,
    y: start.yIn * INCH_TO_M,
    angle: start.angleRad,
    vx: start.vxInPerSec * INCH_TO_M,
    vy: start.vyInPerSec * INCH_TO_M,
    w: 0,
  };

  const armPoints = armMassPoints(cfg);
  // nothing further from the centre than this can touch the piece
  const radius = outlineRadius(outline);
  const near = (box: Box) => body.x + radius > box.x0 && body.x - radius < box.x1 && body.y + radius > box.y0 && body.y - radius < box.y1;
  const floorFrom = { x: -100, y: 0 };
  const floorTo = { x: 100, y: 0 };
  let armDeg = cfg.arm.deployDeg;
  let armW = 0; // rad/s, + lifts
  let speedFrac = 1;
  let loadTorque = 0;
  let peakLoad = 0;
  let peakLift = 0;
  const peaks = new Map(cfg.rollers.map((r) => [r.id, { id: r.id, forceN: 0, squishIn: 0 }]));
  const frames: SlapFrame[] = [];
  let nextFrame = 0;
  let firstTouch: number | null = null;
  let progressX = body.x;
  let progressT = 0;
  let closestX = body.x;
  let outcome: SlapOutcome | null = null;
  const keep = opts.frames !== false;

  for (let t = 0; t <= maxT; t += dt) {
    let fx = 0;
    let fy = -m * G;
    let torque = 0;
    let stepLoad = 0;
    let armTorque = 0;
    let springJ = 0;
    const wantFrame = keep && t >= nextFrame;
    const contacts: SlapContact[] = [];
    const at: Placed = { cx: body.x, cy: body.y, angle: body.angle };

    // `share` is this corner's part of a spring it holds together with another corner
    const apply = (who: string, hit: EllipseContact, k: number, mu: number, svx: number, svy: number, share = 1) => {
      springJ += 0.5 * k * share * hit.depth * hit.depth;
      const push = contactPush(body, m * share, hit.px, hit.py, hit.nx, hit.ny, hit.depth, k * share, mu, svx, svy);
      if (!push) return null;
      fx += push.fx;
      fy += push.fy;
      torque += push.torque;
      if (wantFrame) contacts.push({ with: who, xIn: hit.px / INCH_TO_M, yIn: hit.py / INCH_TO_M, fx: push.fx, fy: push.fy });
      return push;
    };

    if (body.y < radius) for (const [hit, share] of depthShares(outlineSegmentContacts(outline, at, floorFrom, floorTo, 0, 1))) apply("carpet", hit, kFloor, piece.carpetMu, vFloor, 0, share);
    if (near(bumper)) for (const [hit, share] of depthShares(outlineBoxContacts(outline, at, bumper))) apply("bumper", hit, kBumper, 0.4, 0, 0, share);
    if (near(ramp)) for (const [hit, share] of depthShares(outlineBoxContacts(outline, at, ramp))) apply("ramp", hit, kRamp, piece.carpetMu * 0.5, 0, 0, share);

    const c = Math.cos(armDeg * DEG_TO_RAD);
    const s = Math.sin(armDeg * DEG_TO_RAD);
    for (const r of rollers) {
      const rx = pivot.x + (r.x - pivot.x) * c - (r.y - pivot.y) * s;
      const ry = pivot.y + (r.x - pivot.x) * s + (r.y - pivot.y) * c;
      if ((rx - body.x) ** 2 + (ry - body.y) ** 2 >= (radius + r.r) ** 2) continue;
      const hit = outlineCircleContact(outline, at, rx, ry, r.r);
      if (!hit) continue;
      const omega = (r.spin * motorFree * speedFrac) / r.ratio;
      // surface speed = the arm swinging the point, plus the roller spinning under it
      const svx = -armW * (hit.py - pivot.y) - omega * r.r * hit.ny;
      const svy = armW * (hit.px - pivot.x) + omega * r.r * hit.nx;
      const push = apply(r.id, hit, r.k, r.mu, svx, svy);
      if (!push) continue;
      if (firstTouch === null) firstTouch = t;
      const peak = peaks.get(r.id)!;
      peak.forceN = Math.max(peak.forceN, Math.hypot(push.fx, push.fy));
      peak.squishIn = Math.max(peak.squishIn, hit.depth / INCH_TO_M);
      // the piece pushes back on the arm
      armTorque += (hit.px - pivot.x) * -push.fy - (hit.py - pivot.y) * -push.fx;
      const tangential = push.fx * -hit.ny + push.fy * hit.nx;
      stepLoad += Math.abs(tangential * r.r) / r.ratio;
    }

    loadTorque += (stepLoad - loadTorque) * Math.min(1, dt / 0.01);
    speedFrac = Math.max(0, 1 - loadTorque / (motor.stallTorqueNm * Math.max(cfg.rollerOutput, 1e-6)));
    peakLoad = Math.max(peakLoad, loadTorque / motor.stallTorqueNm);

    // arm: gravity, the motor holding it down, the piece, and the hard stop under it
    const g = gravityOf(armPoints, armDeg);
    const hold = -holdTorque - 0.3 * armW; // a little drag so it settles
    armW += ((armTorque + g.torqueNm + hold) / g.inertia) * dt;
    armDeg += (armW * dt) / DEG_TO_RAD;
    if (armDeg <= cfg.arm.deployDeg) {
      armDeg = cfg.arm.deployDeg;
      armW = Math.max(0, armW);
    } else if (armDeg >= cfg.arm.stowDeg) {
      armDeg = cfg.arm.stowDeg;
      armW = Math.min(0, armW);
    }
    peakLift = Math.max(peakLift, armDeg - cfg.arm.deployDeg);

    if (wantFrame) {
      const energyJ = 0.5 * m * (body.vx ** 2 + body.vy ** 2) + 0.5 * I * body.w ** 2 + m * G * body.y + springJ;
      frames.push({ t, xIn: body.x / INCH_TO_M, yIn: body.y / INCH_TO_M, angleRad: body.angle, armDeg, energyJ, contacts });
      nextFrame += 1 / 120;
    }

    body.vx += (fx / m) * dt;
    body.vy += (fy / m) * dt;
    body.w += (torque / I) * dt;
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.angle += body.w * dt;

    const xIn = body.x / INCH_TO_M;
    const yIn = body.y / INCH_TO_M;
    // over the bumper and back past the frame edge, resting at ramp height: the robot has it
    if (xIn < -0.5 && yIn - (view.kind === "ellipse" ? view.b : outlineExtent(view, body.angle).down) > cfg.ramp.y1 - 1) {
      outcome = { kind: "got", timeS: t };
      break;
    }
    closestX = Math.min(closestX, body.x);
    if (yIn > 45 || body.x > closestX + 5 * INCH_TO_M) {
      outcome = { kind: "pushed", timeS: t };
      break;
    }
    if (body.x < progressX - 0.0127) {
      progressX = body.x;
      progressT = t;
    }
    if (firstTouch !== null && t - Math.max(progressT, firstTouch) > 0.75) {
      outcome = { kind: "stuck", timeS: t };
      break;
    }
  }

  const end = outcome ?? { kind: "stuck" as const, timeS: maxT };
  return {
    outcome: end,
    pickupTimeS: end.kind === "got" ? end.timeS - (firstTouch ?? 0) : null,
    rollerPeaks: [...peaks.values()],
    peakMotorLoadFraction: peakLoad,
    peakArmLiftDeg: peakLift,
    frames,
  };
}
