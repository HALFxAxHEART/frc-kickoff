/**
 * Shooting while driving, by the "virtual target" method (team knowledge base, shooter chapter 6.5).
 * The piece keeps the shooter's velocity, so the robot aims at the goal moved backwards by velocity × flight time, and
 * repeats until the flight time matches the distance to that moved goal.
 *
 * Frame: field, inches. The robot centre is at (0, 0) when the shot is decided. Angles are degrees, counter-clockwise.
 */

export interface MovingShotInput {
  /** Robot centre to the goal, now. */
  distanceIn: number;
  /** Field direction from the robot centre to the goal. */
  bearingDeg: number;
  /** Which way the robot faces. */
  headingDeg: number;
  /** Shooter (turret) position from the robot centre: forward and left. */
  offsetForwardIn: number;
  offsetLeftIn: number;
  /** Field velocity of the robot centre, ft/s. */
  vxFps: number;
  vyFps: number;
  /** Turn rate, degrees per second, counter-clockwise. */
  omegaDps: number;
  /** Time from reading the pose to the piece leaving. */
  delayS: number;
  /** Linear drag constant for how much of the robot's velocity the piece keeps, 1/s. 0 = keeps all of it. */
  dragK: number;
}

/** Flight time and wheel RPM for a standing shot at this distance. */
export type StandingShot = (distanceIn: number) => { timeS: number; rpm: number };

export interface MovingPoint {
  x: number;
  y: number;
}

export interface MovingShotResult {
  shooterNow: MovingPoint;
  shooterAtRelease: MovingPoint;
  /** Shooter velocity, in/s (robot velocity plus the part from turning). */
  velocity: MovingPoint;
  goal: MovingPoint;
  virtualGoal: MovingPoint;
  converged: boolean;
  iterations: number;
  /** From the shooter at release to the real goal. */
  realDistanceIn: number;
  /** From the shooter at release to the virtual goal: look up RPM and hood here. */
  virtualDistanceIn: number;
  /** Angle from the real goal to the virtual goal, seen from the shooter. Positive = aim further left. */
  leadDeg: number;
  /** Field direction to point the shooter. */
  aimDeg: number;
  /** Aim relative to the robot's heading at release (the turret angle). */
  turretDeg: number;
  /** How fast the turret angle must change to stay on target. */
  turretRateDps: number;
  timeS: number;
  /** Flight time after the drag correction: the lead is velocity × this. */
  effectiveTimeS: number;
  rpm: number;
  rpmUncorrected: number;
  /** If fired as though standing still at the pose read before the delay: distance from the goal, and its two parts. */
  missIn: number;
  /** Positive = long. */
  missLongIn: number;
  /** Positive = left of the goal. */
  missLeftIn: number;
}

const RAD = Math.PI / 180;
const wrapDeg = (d: number): number => ((((d + 180) % 360) + 360) % 360) - 180;

/** Time a velocity would need to carry the piece as far as linear drag lets it go: (1 - e^(-kT)) / k. */
export function dragLeadTime(timeS: number, dragK: number): number {
  return dragK > 1e-9 ? (1 - Math.exp(-dragK * timeS)) / dragK : timeS;
}

const rotate = (p: MovingPoint, deg: number): MovingPoint => {
  const c = Math.cos(deg * RAD);
  const s = Math.sin(deg * RAD);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};

/** Shooter position and velocity `t` seconds after now, at constant field velocity and turn rate. */
function shooterAt(i: MovingShotInput, t: number): { pos: MovingPoint; vel: MovingPoint; headingDeg: number } {
  const headingDeg = i.headingDeg + i.omegaDps * t;
  const r = rotate({ x: i.offsetForwardIn, y: i.offsetLeftIn }, headingDeg);
  const vx = i.vxFps * 12;
  const vy = i.vyFps * 12;
  const w = i.omegaDps * RAD;
  return { pos: { x: vx * t + r.x, y: vy * t + r.y }, vel: { x: vx - w * r.y, y: vy + w * r.x }, headingDeg };
}

const dist = (a: MovingPoint, b: MovingPoint) => Math.hypot(b.x - a.x, b.y - a.y);
const angle = (a: MovingPoint, b: MovingPoint) => Math.atan2(b.y - a.y, b.x - a.x) / RAD;

function aimFrom(i: MovingShotInput, shot: StandingShot, goal: MovingPoint, t: number) {
  const s = shooterAt(i, t);
  let virtual = goal;
  let converged = false;
  let iterations = 0;
  while (iterations < 30 && !converged) {
    iterations += 1;
    const te = dragLeadTime(shot(dist(s.pos, virtual)).timeS, i.dragK);
    const next = { x: goal.x - s.vel.x * te, y: goal.y - s.vel.y * te };
    converged = dist(virtual, next) < 0.01;
    virtual = next;
  }
  return { s, virtual, converged, iterations, aimDeg: angle(s.pos, virtual) };
}

export function solveMovingShot(i: MovingShotInput, shot: StandingShot): MovingShotResult {
  const goal = { x: i.distanceIn * Math.cos(i.bearingDeg * RAD), y: i.distanceIn * Math.sin(i.bearingDeg * RAD) };
  const now = shooterAt(i, 0);
  const sol = aimFrom(i, shot, goal, i.delayS);
  const release = sol.s;
  const virtualDistanceIn = dist(release.pos, sol.virtual);
  const look = shot(virtualDistanceIn);

  // turret rate: how the aim, relative to the robot, changes a moment before and after
  const h = 0.005;
  const turretAt = (t: number) => {
    const a = aimFrom(i, shot, goal, t);
    return wrapDeg(a.aimDeg - a.s.headingDeg);
  };
  const turretRateDps = wrapDeg(turretAt(i.delayS + h) - turretAt(i.delayS - h)) / (2 * h);

  // uncorrected: aimed and set up for where the robot was, then fired after the delay while still moving and turning
  const nowDistance = dist(now.pos, goal);
  const plain = shot(nowDistance);
  const aimed = rotate({ x: goal.x - now.pos.x, y: goal.y - now.pos.y }, i.omegaDps * i.delayS);
  const te = dragLeadTime(plain.timeS, i.dragK);
  const landing = { x: release.pos.x + aimed.x + release.vel.x * te, y: release.pos.y + aimed.y + release.vel.y * te };
  const realDistanceIn = dist(release.pos, goal);
  const ux = (goal.x - release.pos.x) / Math.max(1e-9, realDistanceIn);
  const uy = (goal.y - release.pos.y) / Math.max(1e-9, realDistanceIn);
  const ex = landing.x - goal.x;
  const ey = landing.y - goal.y;

  return {
    shooterNow: now.pos,
    shooterAtRelease: release.pos,
    velocity: release.vel,
    goal,
    virtualGoal: sol.virtual,
    converged: sol.converged,
    iterations: sol.iterations,
    realDistanceIn,
    virtualDistanceIn,
    leadDeg: wrapDeg(sol.aimDeg - angle(release.pos, goal)),
    aimDeg: wrapDeg(sol.aimDeg),
    turretDeg: wrapDeg(sol.aimDeg - release.headingDeg),
    turretRateDps,
    timeS: look.timeS,
    effectiveTimeS: dragLeadTime(look.timeS, i.dragK),
    rpm: look.rpm,
    rpmUncorrected: plain.rpm,
    missIn: Math.hypot(ex, ey),
    missLongIn: ex * ux + ey * uy,
    missLeftIn: -ex * uy + ey * ux,
  };
}

/** A straight line through two measured shots, for flight time and RPM typed by hand. */
export function twoPointShot(near: { distanceIn: number; timeS: number; rpm: number }, far: { distanceIn: number; timeS: number; rpm: number }): StandingShot {
  const span = far.distanceIn - near.distanceIn;
  return (d) => {
    const f = Math.abs(span) > 1e-6 ? (d - near.distanceIn) / span : 0;
    return { timeS: Math.max(0, near.timeS + (far.timeS - near.timeS) * f), rpm: Math.max(0, near.rpm + (far.rpm - near.rpm) * f) };
  };
}
