import { describe, expect, test } from "bun:test";
import {
  FLIGHT_GOALS,
  FLIGHT_PIECES,
  ballLiftCoef,
  fitOpening,
  findShot,
  flightCoefs,
  flyShot,
  repeatShots,
  spiralStability,
  wheelLaunch,
  type FlightInput,
  type FlightLaunch,
  type FlightPiece,
} from "./flight3d-tools";

const IN = 0.0254;
const FT = 0.3048;
const cell = FLIGHT_PIECES.find((p) => p.id === "powercell")!;
const goal2020 = FLIGHT_GOALS[0]!.goal;
const launch: FlightLaunch = {
  speedFps: 40,
  angleDeg: 35,
  aimDeg: 0,
  releaseIn: 30,
  backRpm: 2000,
  sideRpm: 0,
  axisRpm: 0,
  footballThrow: "spiral",
  noseDeg: 0,
  rollDeg: 0,
  robotFwdFps: 0,
  robotLeftFps: 0,
};
const base = (change: Partial<FlightInput> = {}): FlightInput => ({ piece: cell, launch, goal: goal2020, place: { distanceIn: 180, offsetIn: 0 }, coefs: flightCoefs(), ...change });

describe("flight", () => {
  test("no air: matches the parabola", () => {
    const r = flyShot(base({ goal: { ...goal2020, inner: null } }), { drag: false });
    // x = 180 in: t = x / (v cos a), z = z0 + x tan a - g x^2 / (2 v^2 cos^2 a)
    const x = 180 * IN;
    const v = 40 * FT;
    const a = (35 * Math.PI) / 180;
    const t = x / (v * Math.cos(a));
    const z = 30 * IN + x * Math.tan(a) - (9.81 * x * x) / (2 * v * v * Math.cos(a) ** 2);
    expect(r.hit!.up).toBeCloseTo(z / IN - 98.25, 2);
    expect(r.timeS).toBeCloseTo(t, 5);
  });

  test("Magnus worked example: power cell at 12 m/s with lift 0.35 is 0.75 N", () => {
    const area = (Math.PI * 0.1778 ** 2) / 4;
    expect(0.5 * 1.2 * area * 0.35 * 144).toBeCloseTo(0.75, 2);
    // and the engine's lift curve gives 0.35 at spin ratio 0.8
    expect(ballLiftCoef(0.8, flightCoefs())).toBeCloseTo(0.35, 6);
  });

  test("terminal speed of the power cell is 14.1 m/s", () => {
    // dropped from very high with no launch speed; weight 0.142 kg as in the knowledge base table
    const heavy: FlightPiece = { ...cell, massLb: 0.142 / 0.453592 };
    const r = flyShot(base({ piece: heavy, launch: { ...launch, speedFps: 0, releaseIn: 8000, backRpm: 0 } }));
    expect(r.arrivalFps * FT).toBeCloseTo(14.1, 1);
  });

  test("mirrored sidespin gives a mirrored path", () => {
    const a = flyShot(base({ launch: { ...launch, sideRpm: 1500 } }));
    const b = flyShot(base({ launch: { ...launch, sideRpm: -1500 } }));
    expect(a.hit!.left).toBeGreaterThan(5);
    expect(a.hit!.left).toBeCloseTo(-b.hit!.left, 6);
    expect(a.hit!.up).toBeCloseTo(b.hit!.up, 6);
  });

  test("halving the time step moves the hit under 0.1 in", () => {
    for (const id of ["powercell", "football", "disc", "ring"]) {
      const input = base({ piece: FLIGHT_PIECES.find((p) => p.id === id)!, launch: { ...launch, axisRpm: 900, sideRpm: 500 } });
      const a = flyShot(input);
      const b = flyShot(input, { dt: 1 / 960 });
      expect(Math.abs(a.hit!.up - b.hit!.up)).toBeLessThan(0.1);
      expect(Math.abs(a.hit!.left - b.hit!.left)).toBeLessThan(0.1);
    }
  });

  test("through the inner centre is INNER, 10 in off centre is OUTER only", () => {
    const found = findShot(base(), "speed", false);
    const best = found.shots[0]!;
    expect(best.result).toBe("inner");
    const shot = { ...launch, speedFps: best.speedFps, aimDeg: best.aimDeg };
    expect(flyShot(base({ launch: shot })).result).toBe("inner");
    // 10 in sideways at the inner plane, 209.25 in away
    const off = flyShot(base({ launch: { ...shot, aimDeg: (Math.atan(10 / 209.25) * 180) / Math.PI } }));
    expect(off.result).toBe("outer");
    expect(off.innerHit!.left).toBeCloseTo(10, 0);
  });

  test("find the shot by angle, and honest when it cannot", () => {
    expect(findShot(base(), "angle", false).shots[0]!.result).toBe("inner");
    const weak = findShot(base({ launch: { ...launch, speedFps: 15 } }), "angle", false);
    expect(weak.shots).toHaveLength(0);
    expect(weak.why).toContain("Cannot reach");
  });

  test("hexagon fit near a flat and a corner", () => {
    const straight: [number, number, number] = [10, 0, 0];
    const fit = (left: number, up: number) => fitOpening(cell, [1, 0, 0], straight, goal2020, [0, left * IN, up * IN]);
    // flat: apothem 15 in, ball radius 3.5 in, so the centre may rise 11.5 in
    expect(fit(0, 11.4)).toBe("inside");
    expect(fit(0, 11.6)).toBe("rim");
    expect(fit(0, 18.6)).toBe("clear");
    // corner: at height 0 the limit is set by the slanted sides: y cos30 + 3.5 <= 15, y <= 13.279
    expect(fit(13.2, 0)).toBe("inside");
    expect(fit(13.4, 0)).toBe("rim");
  });

  test("a long ball needs more room side on than nose first", () => {
    const football = FLIGHT_PIECES.find((p) => p.id === "football")!;
    const v: [number, number, number] = [10, 0, 0];
    // 10 in above centre of a flat that is 15 in up: 3.76 in half width fits, 5.71 in half length does not
    const rel: [number, number, number] = [0, 0, 10 * IN];
    expect(fitOpening(football, [1, 0, 0], v, goal2020, rel)).toBe("inside"); // 10 + 3.76 < 15
    expect(fitOpening(football, [0, 0, 1], v, goal2020, rel)).toBe("rim"); // 10 + 5.71 > 15
  });

  test("seeded shots repeat", () => {
    const spread = { speedPct: 2, angleDeg: 1, aimDeg: 1, spinPct: 5 };
    const a = repeatShots(base(), spread, 7, 30, { inner: 3, outer: 2 });
    expect(repeatShots(base(), spread, 7, 30, { inner: 3, outer: 2 })).toEqual(a);
    expect(a.inner + a.outer + a.miss).toBe(30);
    expect(a.averagePoints).toBeCloseTo((3 * a.inner + 2 * a.outer) / 30, 9);
    expect(repeatShots(base(), spread, 8, 30, { inner: 3, outer: 2 })).not.toEqual(a);
  });

  test("spiral needs spin; disc tumbles without it", () => {
    const football = FLIGHT_PIECES.find((p) => p.id === "football")!;
    // thin shell: I_axial = 2/3 m b^2 = 0.002758, I_across = m (a^2 + b^2) / 3 = 0.004558
    // at 10 m/s the moment slope is 60 Pa * 0.028655 m^2 * 0.29007 m * 0.33 = 0.16456, so Sg = 1 at 19.86 rad/s
    expect(spiralStability(football, 10 / FT, (19.86 * 60) / (2 * Math.PI), flightCoefs())).toBeCloseTo(1, 2);
    const spin = (axisRpm: number) => flyShot(base({ piece: football, launch: { ...launch, speedFps: 35, axisRpm } }));
    expect(spin(600).attitude).toBe("steady");
    expect(spin(50).attitude).toBe("tumbles");
    const disc = FLIGHT_PIECES.find((p) => p.id === "disc")!;
    expect(flyShot(base({ piece: disc, launch: { ...launch, axisRpm: 50 } })).attitude).toBe("tumbles");
    expect(flyShot(base({ piece: disc, launch: { ...launch, axisRpm: 1500 } })).attitude).toBe("steady");
  });

  test("wheels: hood ball rolls on the hood, tilted wheels spiral", () => {
    const w = { mode: "hood" as const, motorRpm: 6000, motorRpm2: 6000, ratio: 1.5, wheelIn: 4, tiltDeg: 15, slip: 0 };
    // 4000 RPM on a 4 in wheel: 21.28 m/s surface, x 0.4 = 8.51 m/s = 27.93 ft/s; spin 2v/d
    const r = wheelLaunch(w, "ball", 7, "spiral");
    expect(r.speedFps).toBeCloseTo(27.93, 1);
    expect(r.backRpm).toBeCloseTo((((2 * 8.5116) / (7 * IN)) * 60) / (2 * Math.PI), 0);
    const t = wheelLaunch({ ...w, mode: "tilted" }, "football", 7.52, "spiral");
    // 21.28 sin15 * 0.85 / (3.76 in) = 49.02 rad/s = 468 RPM
    expect(t.axisRpm).toBeCloseTo(468, -1);
  });
});
