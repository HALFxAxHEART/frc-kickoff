import { describe, expect, test } from "bun:test";
import { closestOnEllipse, ellipseBoxContact, ellipseCircleContact, ellipseSupport, shellInertiaPerMass } from "./ellipse";
import type { EllipsoidBall } from "./ball";
import { defaultSlapdown, defaultStraightener } from "./preview-defaults";
import { armGravity, rotateAbout, simulateDeploy, simulateSlapdown, slapdownGeometry } from "./slapdown-intake";
import { angleErrorDeg, isMirrored, simulateStraightener, sweepGrid } from "./straightener";
import { analyzeIntake, pieceShapeIn, simulateIntake, type GamePieceSpec, type IntakeLabConfig } from "./roller-intake";

const ball: EllipsoidBall = { halfLengthIn: 5.7, halfWidthIn: 3.75, weightLb: 1, stiffnessNPerM: 20000, gripMu: 0.9, carpetMu: 0.7 };
const close = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(tol);

describe("ellipse geometry", () => {
  test("closest point on the axes", () => {
    const end = closestOnEllipse(5, 3, 9, 0);
    close(end.x, 5);
    close(end.y, 0);
    const top = closestOnEllipse(5, 3, 0, -7);
    close(top.x, 0);
    close(top.y, -3);
  });

  test("a point pushed out along the normal comes back to where it started", () => {
    for (const [a, b] of [[5, 3], [3, 5], [4, 4]] as const) {
      for (const t of [0.2, 0.9, 1.4, 2.5, 4, 5.6]) {
        const p = { x: a * Math.cos(t), y: b * Math.sin(t) };
        const n = { x: p.x / (a * a), y: p.y / (b * b) };
        const len = Math.hypot(n.x, n.y);
        for (const d of [2, 0.5, -0.3]) {
          const q = closestOnEllipse(a, b, p.x + (d * n.x) / len, p.y + (d * n.y) / len);
          close(q.x, p.x, 1e-5);
          close(q.y, p.y, 1e-5);
        }
      }
    }
  });

  test("circle contact: depth and normal with the ellipse turned a quarter turn", () => {
    // long axis (5) now points up, so the top is at y = 5
    const hit = ellipseCircleContact({ cx: 0, cy: 0, angle: Math.PI / 2, a: 5, b: 3 }, 0, 5.5, 1)!;
    close(hit.depth, 0.5);
    close(hit.px, 0);
    close(hit.py, 5);
    close(hit.nx, 0);
    close(hit.ny, -1);
    expect(ellipseCircleContact({ cx: 0, cy: 0, angle: 0, a: 5, b: 3 }, 0, 5.5, 1)).toBeNull();
  });

  test("support point of a tilted ellipse matches the closed form", () => {
    // 45 degrees, lowest point height = -sqrt(a^2 sin^2 + b^2 cos^2)
    const p = ellipseSupport({ cx: 0, cy: 0, angle: Math.PI / 4, a: 5, b: 3 }, 0, -1);
    close(p.y, -Math.sqrt((25 + 9) / 2));
  });

  test("box contact on a face and on a corner", () => {
    const e = { cx: 0, cy: 2.5, angle: 0, a: 5, b: 3 };
    const face = ellipseBoxContact(e, { x0: -10, x1: 10, y0: -4, y1: 0 })!;
    close(face.depth, 0.5);
    close(face.ny, 1);
    const corner = ellipseBoxContact({ cx: 7, cy: 5, angle: 0, a: 4, b: 4 }, { x0: 0, x1: 5, y0: 0, y1: 3 })!;
    // circle of radius 4 about (7,5), corner (5,3) is sqrt(8) away
    close(corner.depth, 4 - Math.sqrt(8));
    close(corner.nx, Math.SQRT1_2);
    close(corner.ny, Math.SQRT1_2);
  });

  test("hollow shell inertia: a sphere gives 2/3 r^2, a long ball tumbles harder than it spins", () => {
    const s = shellInertiaPerMass(2, 2);
    close(s.long, (2 / 3) * 4, 1e-3);
    close(s.across, (2 / 3) * 4, 1e-3);
    const b = shellInertiaPerMass(5.7, 3.75);
    expect(b.across).toBeGreaterThan(b.long);
  });
});

describe("Intake Lab with a long ball", () => {
  const piece: GamePieceSpec = { id: "p", name: "practice ball", diameterIn: 7.5, lengthIn: 11.4, weightLb: 1, shape: "ellipsoid", stiffnessNPerM: 20000, carpetMu: 0.7 };

  test("side-on it is a circle, nose-first it is an ellipse", () => {
    expect(pieceShapeIn(piece, "sideways")).toEqual({ kind: "circle", r: 3.75 });
    expect(pieceShapeIn(piece, "end-on")).toEqual({ kind: "ellipse", hx: 5.7, hy: 3.75 });
    expect(pieceShapeIn(piece, "standing")).toEqual({ kind: "ellipse", hx: 3.75, hy: 5.7 });
  });

  test("runs in every orientation and finds a first touch", () => {
    const cfg: IntakeLabConfig = {
      piece,
      pieceStartXIn: 24,
      bars: [{ id: "B1", xIn: 12, yIn: 7, tubeOdIn: 2, tubeSurface: "poly-grip", wheelOdIn: 0, wheelSurface: "flex-wheel", ratio: 2, passes: "under" }],
      driveSpeedFtPerSec: 6,
      rollerMotorId: "kraken-x60",
      rollerOutput: 0.6,
      bumper: { depthIn: 3.5, bottomIn: 1, topIn: 6 },
    };
    for (const orientation of ["sideways", "end-on", "standing"] as const) {
      const a = analyzeIntake({ ...cfg, orientation });
      expect(a.bars[0]!.firstTouchAngleDeg).not.toBeNull();
      const sim = simulateIntake({ ...cfg, orientation });
      expect(sim.frames.every((f) => Number.isFinite(f.xIn) && Number.isFinite(f.yIn))).toBe(true);
    }
  });
});

describe("slap-down intake", () => {
  const cfg = defaultSlapdown(ball);

  test("arm geometry: rotation, gravity pulls a forward arm down, stowed height", () => {
    const p = rotateAbout({ x: 1, y: 1 }, { x: 3, y: 1 }, 90);
    close(p.x, 1);
    close(p.y, 3);
    expect(armGravity(cfg, 0).torqueNm).toBeLessThan(0);
    expect(armGravity(cfg, 150).torqueNm).toBeGreaterThan(0);
    const g = slapdownGeometry(cfg);
    // the kicker sits at x = 4.95 with r 0.7, 0.5 in ahead of a 3.75 in bumper
    close(g.bumper.gapIn, 0.5, 0.01);
    expect(g.stowedFrontIn).toBeLessThan(0);
  });

  test("deploys both ways, and cannot lift with a tiny current limit", () => {
    expect(simulateDeploy(cfg).reached).toBe(true);
    expect(simulateDeploy(cfg, "stow").reached).toBe(true);
    expect(simulateDeploy({ ...cfg, arm: { ...cfg.arm, currentLimitA: 1, massLb: 30 } }, "stow").reached).toBe(false);
  });

  test("with no motor and a still carpet, energy never grows", () => {
    const passive = { ...cfg, rollers: [], rollerOutput: 0, driveFtPerSec: 0 };
    const r = simulateSlapdown(passive, "nose", { maxTimeS: 1.5, start: { xIn: 14, yIn: 16, angleRad: 0.7, vxInPerSec: 0, vyInPerSec: 0 } });
    expect(r.frames.length).toBeGreaterThan(50);
    const first = r.frames[0]!.energyJ;
    let peakSoFar = first;
    for (const f of r.frames) {
      expect(f.energyJ).toBeLessThan(peakSoFar + 0.02 * first);
      peakSoFar = Math.min(peakSoFar, f.energyJ);
    }
    expect(r.frames.at(-1)!.energyJ).toBeLessThan(first * 0.7);
  });

  test("halving the time step barely changes the result", () => {
    for (const lie of ["side", "nose"] as const) {
      const a = simulateSlapdown(cfg, lie, { dt: 4e-5 });
      const b = simulateSlapdown(cfg, lie, { dt: 2e-5 });
      expect(a.outcome.kind).toBe(b.outcome.kind);
      close(a.outcome.timeS, b.outcome.timeS, 0.03);
      close(a.peakArmLiftDeg, b.peakArmLiftDeg, 2);
    }
  });

  test("the ball can push the arm up, and less so with more hold current", () => {
    const soft = simulateSlapdown(cfg, "nose").peakArmLiftDeg;
    const hard = simulateSlapdown({ ...cfg, arm: { ...cfg.arm, holdCurrentA: 40 } }, "nose").peakArmLiftDeg;
    expect(soft).toBeGreaterThan(5);
    expect(hard).toBeLessThan(soft);
  });
});

describe("straightener", () => {
  const cfg = defaultStraightener(ball);

  test("angle from the goal", () => {
    close(angleErrorDeg(0, "nose"), 0);
    close(angleErrorDeg(Math.PI, "nose"), 0);
    close(angleErrorDeg(Math.PI / 2, "nose"), 90);
    close(angleErrorDeg(-Math.PI / 2, "side"), 0);
    close(angleErrorDeg((10 * Math.PI) / 180, "side"), 80);
  });

  test("mirrored layout and a centred nose-first ball: it stays centred and straight", () => {
    expect(isMirrored(cfg)).toBe(true);
    for (const preset of ["cad", "two", "three"] as const) {
      const r = simulateStraightener(defaultStraightener(ball, preset), 0, 0);
      expect(r.outcome).toBe("through");
      for (const f of r.frames) {
        close(f.yIn, 0, 1e-6);
        close(f.angleRad, 0, 1e-6);
      }
    }
  });

  test("a mirrored entry gives the mirrored result", () => {
    for (const [angle, offset] of [[30, 2], [70, -1], [10, 3.5]] as const) {
      const a = simulateStraightener(cfg, angle, offset);
      const b = simulateStraightener(cfg, -angle, -offset);
      expect(a.outcome).toBe(b.outcome);
      close(a.offsetIn, -b.offsetIn, 1e-3);
      close(a.angleDeg, -b.angleDeg, 1e-2);
    }
  });

  test("uneven wheel speeds break the symmetry and widen the sweep", () => {
    const uneven = { ...cfg, leftSpeedFtPerSec: 12 };
    expect(isMirrored(uneven)).toBe(false);
    expect(sweepGrid(uneven).angles.at(-1)).toBeGreaterThan(90);
    expect(Math.abs(simulateStraightener(uneven, 0, 0).angleDeg)).toBeGreaterThan(1);
  });

  test("with nothing powered, energy never grows", () => {
    const still = { ...cfg, leftSpeedFtPerSec: 0, rightSpeedFtPerSec: 0, feedFtPerSec: 0 };
    const r = simulateStraightener(still, 40, 2, { start: { xIn: -4, yIn: 2, angleDeg: 40, vxInPerSec: 60, vyInPerSec: 15 } });
    expect(r.frames.length).toBeGreaterThan(20);
    const first = r.frames[0]!.energyJ;
    let low = first;
    for (const f of r.frames) {
      expect(f.energyJ).toBeLessThan(low + 0.02 * first);
      low = Math.min(low, f.energyJ);
    }
  });

  test("halving the time step barely changes the result", () => {
    for (const [angle, offset] of [[0, 2], [30, 1], [60, -2]] as const) {
      const a = simulateStraightener(cfg, angle, offset, { dt: 5e-5 });
      const b = simulateStraightener(cfg, angle, offset, { dt: 2.5e-5 });
      expect(a.outcome).toBe(b.outcome);
      close(a.angleDeg, b.angleDeg, 3);
      close(a.offsetIn, b.offsetIn, 0.25);
    }
  });
});
