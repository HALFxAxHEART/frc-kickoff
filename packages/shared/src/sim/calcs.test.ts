import { describe, expect, test } from "bun:test";
import { simulateDrivetrain, wheelSpeedMPerSec, currentForPushForce, GRAVITY } from "./drivetrain";
import { flyPiece, scoringWindow, rimSpeedMPerSec, rpmForRimSpeed, type TrajectoryInput } from "./trajectory";
import { cylinderResult, tankResult, circleArea, ATMOSPHERE_PSI } from "./pneumatics";
import { centerDistanceForLength, driveResult, loopLength, nearestLoops, pitchDiameter } from "./belts";
import { powerResult, sagVolts, type PowerRow } from "./power";
import { weightResult } from "./weight";
import { getMotor, freeSpeedRadPerSec } from "./motors";

describe("drivetrain", () => {
  test("wheel speed from rpm, ratio, diameter", () => {
    // 6000 rpm = 100 rev/s, /5 ratio = 20 rev/s of a 0.1 m wheel: 20 * pi * 0.1 = 6.2832 m/s
    expect(wheelSpeedMPerSec(6000, 5, 0.1)).toBeCloseTo(6.2832, 3);
  });

  const free = {
    motorId: "neo", numMotors: 4, gearRatio: 8, wheelDiameterM: 0.1, robotMassKg: 50, voltage: 12,
    efficiency: 1, currentLimitA: 1000, frictionCoeff: 100, drivenWeightFraction: 1, distanceM: 3,
  };

  test("with no limits it follows the exponential v = vmax (1 - e^(-t/T))", () => {
    const r = simulateDrivetrain(free);
    const m = getMotor("neo");
    const R = 12 / m.stallCurrentA;
    const Kt = m.stallTorqueNm / m.stallCurrentA;
    const Kv = freeSpeedRadPerSec(m) / (12 - R * m.freeCurrentA);
    const wheelR = 0.05;
    const vmax = ((Kv * 12) / 8) * wheelR;
    const Fstall = (4 * Kt * (12 / R) * 8) / wheelR;
    const T = (50 * vmax) / Fstall;
    expect(r.freeSpeedMPerSec).toBeCloseTo(vmax, 6);
    // distance x(t) = vmax (t - T (1 - e^(-t/T))); solve time for 3 m by bisection
    const x = (t: number) => vmax * (t - T * (1 - Math.exp(-t / T)));
    let lo = 0;
    let hi = 10;
    for (let i = 0; i < 100; i++) {
      const mid = (lo + hi) / 2;
      if (x(mid) < 3) lo = mid;
      else hi = mid;
    }
    expect(r.timeToDistanceS).not.toBeNull();
    expect(r.timeToDistanceS as number).toBeCloseTo(lo, 2);
    expect(r.launchLimit).toBe("motor");
    expect(r.launchAccelMPerSec2).toBeCloseTo(Fstall / 50, 3);
  });

  test("traction limit is mu*m*g and caps launch acceleration at mu*g", () => {
    const r = simulateDrivetrain({ ...free, frictionCoeff: 0.5, currentLimitA: 1000 });
    expect(r.tractionLimitForceN).toBeCloseTo(0.5 * 50 * GRAVITY, 6);
    expect(r.launchLimit).toBe("traction");
    expect(r.launchAccelMPerSec2).toBeCloseTo(0.5 * GRAVITY, 6);
    expect(r.tractionLimitedTimeS).toBeGreaterThan(0);
  });

  test("current limit: force = N * Kt * limit * ratio * eff / r", () => {
    const m = getMotor("neo");
    const Kt = m.stallTorqueNm / m.stallCurrentA;
    const r = simulateDrivetrain({ ...free, currentLimitA: 40, efficiency: 0.9 });
    expect(r.currentLimitedForceN).toBeCloseTo((4 * Kt * 40 * 8 * 0.9) / 0.05, 6);
    expect(r.launchLimit).toBe("current");
    expect(r.launchCurrentPerMotorA).toBeCloseTo(40, 6);
  });

  test("push current: 100 N at the floor, 0.05 m wheel radius, ratio 10, 4 motors, eff 1 -> 5 Nm total / (4*10) = 0.125 Nm per motor", () => {
    const m = getMotor("neo");
    const Kt = m.stallTorqueNm / m.stallCurrentA;
    expect(currentForPushForce("neo", 4, 10, 0.1, 1, 100)).toBeCloseTo(0.125 / Kt, 6);
  });
});

describe("trajectory", () => {
  const base: TrajectoryInput = {
    launchSpeedMPerSec: 10, launchAngleDeg: 45, releaseHeightM: 0, targetDistanceM: 100 / GRAVITY,
    targetHeightM: 0, targetKind: "horizontal", openingM: 0.4, pieceDiameterM: 0.1, dragOn: false, dragCoeff: 0.47, pieceMassKg: 0.2,
  };

  test("level ground 45 degrees: range v^2/g, apex v^2/(4g), entry angle 45", () => {
    const r = flyPiece(base);
    expect(r.crossing?.x).toBeCloseTo(100 / GRAVITY, 1);
    expect(r.apexHeightM).toBeCloseTo(100 / (4 * GRAVITY), 2);
    expect(r.crossing?.entryAngleDeg).toBeCloseTo(45, 1);
    expect(r.scores).toBe(true);
    expect(r.flightTimeS).toBeCloseTo((2 * 10 * Math.sin(Math.PI / 4)) / GRAVITY, 2);
  });

  test("vertical target: height at distance matches y = y0 + x tan a - g x^2 / (2 v^2 cos^2 a)", () => {
    const x = 5;
    const input: TrajectoryInput = { ...base, targetKind: "vertical", targetDistanceM: x, releaseHeightM: 0.5, launchAngleDeg: 50, launchSpeedMPerSec: 9 };
    const a = (50 * Math.PI) / 180;
    const y = 0.5 + x * Math.tan(a) - (GRAVITY * x * x) / (2 * 81 * Math.cos(a) ** 2);
    const r = flyPiece({ ...input, targetHeightM: y });
    expect(r.crossing?.y).toBeCloseTo(y, 2);
    expect(r.missM as number).toBeCloseTo(0, 2);
    expect(r.scores).toBe(true);
  });

  test("drag shortens the range", () => {
    const off = flyPiece(base).crossing?.x as number;
    const on = flyPiece({ ...base, dragOn: true }).crossing?.x as number;
    expect(on).toBeLessThan(off - 0.3);
  });

  test("a throw that is far too short does not score", () => {
    expect(flyPiece({ ...base, launchSpeedMPerSec: 6 }).scores).toBe(false);
  });

  test("scoring window brackets the entered angle and speed", () => {
    const w = scoringWindow(base);
    expect(w.angleMinDeg).not.toBeNull();
    expect(w.angleMinDeg as number).toBeLessThan(45);
    expect(w.angleMaxDeg as number).toBeGreaterThan(45);
    expect(w.speedMinMPerSec as number).toBeLessThan(10);
    expect(w.speedMaxMPerSec as number).toBeGreaterThan(10);
  });

  test("rim speed and rpm round trip: 4 in wheel at 3000 rpm", () => {
    const d = 4 * 0.0254;
    expect(rimSpeedMPerSec(3000, d)).toBeCloseTo(((3000 * Math.PI) / 60) * d, 6);
    expect(rpmForRimSpeed(rimSpeedMPerSec(3000, d), d)).toBeCloseTo(3000, 6);
  });
});

describe("pneumatics", () => {
  const cyl = { boreIn: 2, rodIn: 0.5, strokeIn: 6, workingPsi: 60, doubleActing: true, deadVolumeIn3: 0 };
  test("2 in bore at 60 psi pushes 60*pi = 188.5 lbf, retract on the rod-side area", () => {
    const r = cylinderResult(cyl);
    expect(r.extendForceLbf).toBeCloseTo(60 * Math.PI, 3);
    expect(r.retractForceLbf).toBeCloseTo(60 * (Math.PI / 4) * (4 - 0.25), 3);
  });
  test("air per cycle: (extend+retract volume) * (60+14.696)/14.696", () => {
    const r = cylinderResult(cyl);
    const vol = circleArea(2) * 6 + (circleArea(2) - circleArea(0.5)) * 6;
    expect(r.freeAirPerCycleIn3).toBeCloseTo((vol * (60 + ATMOSPHERE_PSI)) / ATMOSPHERE_PSI, 6);
  });
  test("single acting uses no air to retract and has no retract force", () => {
    const r = cylinderResult({ ...cyl, doubleActing: false });
    expect(r.retractForceLbf).toBe(0);
    expect(r.freeAirPerCycleIn3).toBeCloseTo(r.freeAirExtendIn3, 9);
  });
  test("tanks: usable air is the part above working pressure; compressor adds free air", () => {
    const air = 100; // in^3 of free air per cycle
    const t = tankResult({ numTanks: 2, tankLiters: 1, storagePsi: 120, workingPsi: 60, compressorLitersPerMin: 0, matchSeconds: 150 }, air);
    const tankIn3 = 2 * 61.0237;
    expect(t.usableFreeAirIn3).toBeCloseTo((tankIn3 * 60) / ATMOSPHERE_PSI, 6);
    expect(t.actuationsNoCompressor).toBe(Math.floor(t.usableFreeAirIn3 / 100));
    const c = tankResult({ numTanks: 2, tankLiters: 1, storagePsi: 120, workingPsi: 60, compressorLitersPerMin: 60, matchSeconds: 150 }, air);
    // 60 L/min for 150 s = 150 L = 9153.6 in^3 extra
    expect(c.compressorFreeAirIn3).toBeCloseTo(150 * 61.0237, 3);
    expect(c.actuationsWithCompressor).toBeGreaterThan(c.actuationsNoCompressor);
  });
});

describe("belts and chain", () => {
  test("pitch diameter: 20T HTD 5mm = 31.83 mm", () => {
    expect(pitchDiameter(20, 5)).toBeCloseTo(31.831, 3);
  });
  test("equal pulleys: 20T, 100-tooth 5 mm belt gives 200 mm centres", () => {
    const r = driveResult({ kind: "htd5", teethSmall: 20, teethLarge: 20, loopCount: 100 });
    expect(r.centerDistanceIn).toBeCloseTo(200 / 25.4, 6);
    expect(r.ratio).toBe(1);
    expect(r.smallWrapDeg).toBeCloseTo(180, 6);
    expect(r.teethInMesh).toBeCloseTo(10, 6);
  });
  test("equal sprockets: 20T #25 chain with 100 links gives 10 in", () => {
    const r = driveResult({ kind: "chain25", teethSmall: 20, teethLarge: 20, loopCount: 100 });
    expect(r.centerDistanceIn).toBeCloseTo(10, 6);
  });
  test("centre distance solver inverts the loop length", () => {
    const d1 = pitchDiameter(18, 5);
    const d2 = pitchDiameter(54, 5);
    const c = centerDistanceForLength(loopLength(150, d1, d2), d1, d2) as number;
    expect(c).toBeCloseTo(150, 6);
  });
  test("unequal chain sprockets agree with the standard chain formula", () => {
    // standard: C = p/4 [ (L - (N1+N2)/2) + sqrt((L - (N1+N2)/2)^2 - 8 ((N2-N1)/(2 pi))^2) ] with p = 0.25 in
    const L = 100;
    const N1 = 15;
    const N2 = 30;
    const k = L - (N1 + N2) / 2;
    const standard = (0.25 / 4) * (k + Math.sqrt(k * k - 8 * ((N2 - N1) / (2 * Math.PI)) ** 2));
    const r = driveResult({ kind: "chain25", teethSmall: N1, teethLarge: N2, loopCount: L });
    expect(r.centerDistanceIn as number).toBeCloseTo(standard, 1);
  });
  test("too-short belt cannot reach around the pulleys", () => {
    expect(driveResult({ kind: "htd5", teethSmall: 20, teethLarge: 60, loopCount: 40 }).centerDistanceIn).toBeNull();
  });
  test("nearest loops for a target: equal 20T HTD, 200 mm target is exactly the 100 tooth belt; chain counts are even", () => {
    const opts = nearestLoops({ kind: "htd5", teethSmall: 20, teethLarge: 20 }, 200 / 25.4);
    const hit = opts.find((o) => o.loopCount === 100);
    expect(hit).toBeDefined();
    expect(Math.abs(hit?.errorIn ?? 1)).toBeLessThan(1e-6);
    const chain = nearestLoops({ kind: "chain25", teethSmall: 15, teethLarge: 30 }, 9);
    expect(chain.length).toBeGreaterThan(1);
    expect(chain.every((o) => o.loopCount % 2 === 0)).toBe(true);
  });
});

describe("battery budget", () => {
  const row = (over: Partial<PowerRow>): PowerRow => ({ id: "a", name: "Drive", motorId: "neo", count: 4, limitA: 40, loadPct: 100, dutyPct: 50, atPeak: true, ...over });
  const base = { idleA: 2, batteryOpenVolts: 12.6, circuitOhms: 0.02, brownoutVolts: 6.8, matchSeconds: 150, batteryAh: 18 };
  test("average and peak current", () => {
    const r = powerResult({ ...base, rows: [row({}), row({ id: "b", count: 2, limitA: 30, dutyPct: 10, atPeak: false })] });
    expect(r.averageA).toBeCloseTo(2 + 4 * 40 * 0.5 + 2 * 30 * 0.1, 6); // 88
    expect(r.peakA).toBeCloseTo(2 + 160, 6);
  });
  test("sag: 12.6 V - 162 A * 0.02 ohm = 9.36 V", () => {
    expect(sagVolts(12.6, 0.02, 162)).toBeCloseTo(9.36, 6);
    const r = powerResult({ ...base, rows: [row({})] });
    expect(r.voltsAtPeak).toBeCloseTo(12.6 - 162 * 0.02, 6);
    expect(r.status).toBe("ok");
  });
  test("brownout status when the peak sags below the threshold", () => {
    const r = powerResult({ ...base, rows: [row({ count: 8, limitA: 60 })] });
    expect(r.voltsAtPeak).toBeLessThan(6.8);
    expect(r.status).toBe("brownout");
  });
  test("energy: 100 A average over 150 s = 4.1667 Ah = 23.1% of 18 Ah", () => {
    const r = powerResult({ ...base, idleA: 100, rows: [] });
    expect(r.matchAh).toBeCloseTo(4.1667, 3);
    expect(r.matchPctOfBattery).toBeCloseTo(23.148, 2);
  });
  test("limit above stall is flagged", () => {
    const r = powerResult({ ...base, rows: [row({ motorId: "neo-550", limitA: 150 })] });
    expect(r.rows[0]?.limitAboveStall).toBe(true);
  });
});

describe("weight and centre of gravity", () => {
  const input = {
    rows: [
      { id: "1", name: "front", weightLb: 10, xIn: 10, yIn: 0, zIn: 5 },
      { id: "2", name: "back", weightLb: 10, xIn: -10, yIn: 0, zIn: 5 },
    ],
    limitLb: 120, wheelbaseIn: 20, trackIn: 20, frictionCoeff: 1,
  };
  test("totals and CG", () => {
    const r = weightResult(input);
    expect(r.totalLb).toBe(20);
    expect(r.remainingLb).toBe(100);
    expect(r.cgXIn).toBeCloseTo(0, 9);
    expect(r.cgZIn).toBeCloseTo(5, 9);
  });
  test("tip angle atan(10/5) = 63.43 deg and tip acceleration 2 g", () => {
    const r = weightResult(input);
    expect(r.tipAngleDeg.forward).toBeCloseTo(63.435, 2);
    expect(r.tipAccelG).toBeCloseTo(2, 6);
    expect(r.slidesBeforeTipping).toBe(true);
  });
  test("off-centre CG: weighted 3:1 toward the front", () => {
    const r = weightResult({ ...input, rows: [{ ...input.rows[0]!, weightLb: 30 }, input.rows[1]!] });
    expect(r.cgXIn).toBeCloseTo((30 * 10 - 10 * 10) / 40, 9);
    expect(r.worst.direction).toBe("forward");
  });
  test("over the limit", () => {
    expect(weightResult({ ...input, limitLb: 15 }).overLimit).toBe(true);
  });
});
