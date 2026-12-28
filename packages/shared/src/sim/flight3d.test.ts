import { describe, expect, test } from "bun:test";
import {
  FLIGHT_GAMES,
  FLIGHT_GOALS,
  errorShots,
  isFlat,
  openingFrame,
  scoringRanges,
  GAME_PIECES,
  boundingRadiusIn,
  findPiece,
  fitGoalToPiece,
  flightPiece,
  goalPasses,
  pieceLies,
  squeezedIn,
  surfaceAreaIn2,
  upgradeFlightPiece,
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
  type OldFlightPiece,
} from "./index";

const IN = 0.0254;
const FT = 0.3048;
const old = (shape: OldFlightPiece["shape"], diaIn: number, massLb: number, extra: Partial<OldFlightPiece> = {}): OldFlightPiece => ({ shape, diaIn, massLb, lengthIn: diaIn, thickIn: 1, holeIn: 0, ...extra });
/** The pieces the flight tab stored before the shared list, exactly as they were. */
const OLD: Record<string, OldFlightPiece> = {
  powercell: old("ball", 7, 0.31),
  cargo: old("ball", 9.5, 0.59),
  fuel: old("ball", 5.91, 0.47),
  basket: old("ball", 9.4, 1.37),
  football: old("football", 7.52, 1, { lengthIn: 11.42 }),
  amfootball: old("football", 6.64, 0.9, { lengthIn: 11 }),
  disc: old("disc", 11, 0.4, { thickIn: 1.25 }),
  ring: old("ring", 14, 0.52, { thickIn: 2, holeIn: 10 }),
};
const oldPiece = (id: string): FlightPiece => flightPiece(upgradeFlightPiece(id, OLD[id]!));
const cell = oldPiece("powercell");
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
      const input = base({ piece: oldPiece(id), launch: { ...launch, axisRpm: 900, sideRpm: 500 } });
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
    const football = oldPiece("football");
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
    const football = oldPiece("football");
    // thin shell: I_axial = 2/3 m b^2 = 0.002758, I_across = m (a^2 + b^2) / 3 = 0.004558
    // at 10 m/s the moment slope is 60 Pa * 0.028655 m^2 * 0.29007 m * 0.33 = 0.16456, so Sg = 1 at 19.86 rad/s
    expect(spiralStability(football, 10 / FT, (19.86 * 60) / (2 * Math.PI), flightCoefs())).toBeCloseTo(1, 2);
    const spin = (axisRpm: number) => flyShot(base({ piece: football, launch: { ...launch, speedFps: 35, axisRpm } }));
    expect(spin(600).attitude).toBe("steady");
    expect(spin(50).attitude).toBe("tumbles");
    const disc = oldPiece("disc");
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

describe("old settings", () => {
  // numbers taken from the engine before the shared piece list: height and side offset at the goal (in), time (s), find-the-shot speed (ft/s)
  const before: [string, "spiral" | "endover" | "sideways", number, number, number, number][] = [
    ["powercell", "spiral", 31.193, 5.745, 0.5648, 32.881],
    ["cargo", "spiral", 30.796, 5.561, 0.5606, 32.863],
    ["fuel", "spiral", 24.147, 2.722, 0.5027, 32.872],
    ["basket", "spiral", 23.266, 2.365, 0.4963, 32.913],
    ["football", "spiral", 16.405, 0, 0.4671, 33.846],
    ["football", "endover", 18.676, 0, 0.4857, 33.733],
    ["football", "sideways", 20.889, 0, 0.5062, 33.656],
    ["amfootball", "spiral", 16.527, 0, 0.4658, 33.791],
    ["disc", "spiral", 34.337, 0, 0.524, 30.566],
  ];
  test("balls, footballs and the disc fly exactly as before", () => {
    for (const [id, thr, up, left, time, speed] of before) {
      const input = base({ piece: oldPiece(id), launch: { ...launch, sideRpm: 500, axisRpm: 900, footballThrow: thr } });
      const r = flyShot(input);
      expect(r.hit!.up).toBeCloseTo(up, 3);
      expect(r.hit!.left).toBeCloseTo(left, 3);
      expect(r.timeS).toBeCloseTo(time, 4);
      expect(findShot(input, "speed", false).shots[0]!.speedFps).toBeCloseTo(speed, 3);
    }
  });

  test("the 14 in ring is no longer counted through the 13 in inner goal", () => {
    const input = base({ piece: oldPiece("ring"), launch: { ...launch, axisRpm: 900 } });
    expect(flyShot(input).hit!.up).toBeCloseTo(25.591, 3);
    const found = findShot(input, "speed", false);
    expect(found.outerOnly).toBe(true);
    expect(found.shots[0]!.result).toBe("outer");
  });

  test("own old piece keeps its numbers", () => {
    const p = upgradeFlightPiece("own", old("football", 8, 1.2, { lengthIn: 55, holeIn: 4 }));
    expect([p.id, p.kind, p.widthIn, p.lengthIn, p.holeIn, p.weightLb]).toEqual(["own", "football", 8, 40, 0, 1.2]);
  });
});

describe("every game piece", () => {
  const spin = { ...launch, speedFps: 34, axisRpm: 1500 };
  const lies = GAME_PIECES.flatMap((g) => pieceLies(g).map((l) => ({ g, lie: l.id })));

  test("every piece and lie flies: finite numbers", () => {
    for (const { g, lie } of lies) {
      for (const footballThrow of g.kind === "football" ? (["spiral", "endover", "sideways"] as const) : (["spiral"] as const)) {
        const r = flyShot(base({ piece: flightPiece(g), launch: { ...spin, lie, footballThrow } }));
        const nums = [r.apexIn, r.timeS, r.arrivalDeg, r.arrivalFps, ...r.frames.flatMap((f) => [...f.p, ...f.axis, ...(f.body?.flat() ?? [])])];
        expect(nums.every(Number.isFinite)).toBe(true);
        expect(squeezedIn(g, lie, "tb")).toBeGreaterThan(0);
        expect(squeezedIn(g, lie, "lr")).toBeGreaterThan(0);
      }
    }
  });

  test("find the shot into the 2020 goal from 15 ft: a shot, or the right reason", () => {
    const report: string[] = [];
    for (const g of GAME_PIECES) {
      const pc = flightPiece(g);
      const passes = goalPasses(pc, goal2020);
      const found = findShot(base({ piece: pc, launch: { ...spin, footballThrow: "spiral" } }), "speed", false);
      report.push(`${g.id}: outer ${passes.outer}, inner ${passes.inner}, ${found.shots[0] ? `${found.shots[0].result} at ${found.shots[0].speedFps.toFixed(1)} ft/s` : found.why}`);
      if (passes.outer !== "yes") expect(found.why).toContain(passes.outer === "no" ? "too big" : "held just right");
      else if (found.shots[0]) expect(found.shots[0].result).toBe(passes.inner === "yes" ? "inner" : "outer");
      else {
        // only the very light inflated cube: drag stops it before 15 ft at any speed. Closer in it must work
        expect(g.id).toBe("cube-2023");
        expect(found.why).toContain("Cannot reach");
        const near = findShot(base({ piece: pc, launch: { ...spin, angleDeg: 45 }, place: { distanceIn: 84, offsetIn: 0 } }), "speed", false);
        expect(near.shots[0]?.result).toBe("outer");
        report.push(`${g.id} from 7 ft: ${near.shots[0]?.speedFps.toFixed(1)} ft/s`);
      }
    }
    console.log(report.join("\n"));
  });

  test("a goal fitted to the piece takes it, and a goal that already fits is left alone", () => {
    for (const g of GAME_PIECES) {
      const pc = flightPiece(g);
      for (const preset of FLIGHT_GOALS) {
        const fitted = fitGoalToPiece(pc, preset.goal);
        const after = goalPasses(pc, fitted);
        expect(after.outer).toBe("yes");
        expect(after.inner ?? "yes").toBe("yes");
        const before = goalPasses(pc, preset.goal);
        if (before.outer === "yes" && (before.inner ?? "yes") === "yes") expect(fitted).toBe(preset.goal);
      }
    }
  });

  test("goal warnings: hatch cannot enter the inner goal, a cone only base first", () => {
    const at = (id: string) => goalPasses(flightPiece(findPiece(id)!), goal2020);
    expect(at("hatch-2019")).toEqual({ outer: "yes", inner: "no" });
    expect(at("cone-2023")).toEqual({ outer: "yes", inner: "lined-up" });
    expect(at("coral-2025")).toEqual({ outer: "yes", inner: "yes" });
    expect(at("ball-2014")).toEqual({ outer: "yes", inner: "no" });
    expect(goalPasses(flightPiece(findPiece("ball-2014")!), { ...goal2020, widthIn: 20, inner: null }).outer).toBe("no");
  });

  test("tumbling shapes: size, surface, and drag on the mean area", () => {
    const coral = flightPiece(findPiece("coral-2025")!);
    expect(boundingRadiusIn(coral)).toBeCloseTo(Math.hypot(11.875 / 2, 2.25), 6);
    expect(surfaceAreaIn2(coral)).toBeCloseTo(2 * Math.PI * 2.25 ** 2 + Math.PI * 4.5 * 11.875, 6);
    // dropped from high up: terminal speed is sqrt(2 m g / (rho cd S/4))
    const r = flyShot(base({ piece: coral, launch: { ...launch, speedFps: 0, releaseIn: 8000, backRpm: 0 } }));
    const area = (surfaceAreaIn2(coral) / 4) * IN * IN;
    expect(r.arrivalFps * FT).toBeCloseTo(Math.sqrt((2 * 1.45 * 0.453592 * 9.81) / (1.2 * area)), 0);
  });

  test("a very light, very big piece thrown fast stays stable", () => {
    const own = { ...findPiece("cube-2023")!, lengthIn: 40, widthIn: 40, heightIn: 40, weightLb: 0.02 };
    const r = flyShot(base({ piece: flightPiece(own), launch: { ...launch, speedFps: 150 } }), { dt: 1 / 200 });
    expect(Number.isFinite(r.apexIn) && r.arrivalFps < 150 && r.apexIn < 600).toBe(true);
  });
});

/** The starting shot of a goal preset, as the page sets it up. */
function startInput(id: string): FlightInput {
  const preset = FLIGHT_GOALS.find((g) => g.id === id)!;
  const { start } = preset;
  const g = findPiece(start.pieceId)!;
  const piece = flightPiece(g);
  return base({
    piece,
    goal: preset.goal,
    place: { distanceIn: start.distanceFt * 12, offsetIn: 0 },
    launch: {
      ...launch,
      speedFps: start.speedFps,
      angleDeg: start.angleDeg,
      releaseIn: start.releaseIn,
      backRpm: isFlat(piece.shape) ? 0 : start.spinRpm,
      axisRpm: isFlat(piece.shape) ? start.spinRpm : 0,
      lie: pieceLies(g)[0]!.id,
    },
  });
}
const scores = (r: string) => r === "inner" || r === "outer";

describe("games", () => {
  test("every game button has a goal, and every starting shot scores", () => {
    for (const game of FLIGHT_GAMES) expect(FLIGHT_GOALS.some((g) => g.game === game)).toBe(true);
    for (const g of FLIGHT_GOALS) {
      const r = flyShot(startInput(g.id), { frames: false });
      expect([g.id, scores(r.result)]).toEqual([g.id, true]);
      expect(goalPasses(startInput(g.id).piece, g.goal).outer).toBe("yes");
    }
  });

  test("find the shot works on a leaning opening and on every other kind", () => {
    for (const id of ["2024-speaker", "2026", "2025-net", "2016-high", "2017-low"]) {
      const input = startInput(id);
      const found = findShot(input, "speed", false);
      expect([id, found.why]).toEqual([id, null]);
      const best = found.shots[0]!;
      expect(scores(flyShot({ ...input, launch: { ...input.launch, speedFps: best.speedFps, aimDeg: best.aimDeg } }).result)).toBe(true);
    }
  });

  test("no air is the plain parabola, y = y0 + v sin(a) t - g t² / 2", () => {
    // the Desmos 2026 graph uses 16 ft/s² for g / 2; here g = 9.81 m/s², which is 16.09
    const half = 9.81 / FT / 2;
    expect(half).toBeCloseTo(16.09, 2);
    const input = { ...startInput("2026"), noAir: true };
    const a = (input.launch.angleDeg * Math.PI) / 180;
    const v = input.launch.speedFps;
    const r = flyShot(input);
    for (const f of r.frames) {
      expect(f.p[0] / 12).toBeCloseTo(v * Math.cos(a) * f.t, 6);
      expect(f.p[2] / 12).toBeCloseTo(input.launch.releaseIn / 12 + v * Math.sin(a) * f.t - half * f.t ** 2, 6);
    }
    expect(flyShot({ ...input, noAir: false }).apexIn).toBeLessThan(r.apexIn);
  });

  test("the hub opening is a hexagon facing up, flat side toward the shooter", () => {
    const hub = FLIGHT_GOALS.find((g) => g.id === "2026")!.goal;
    const fuel = flightPiece(findPiece("fuel-2026")!);
    const down: [number, number, number] = [0, 0, -5];
    const fit = (x: number, y: number) => fitOpening(fuel, [0, 0, 1], down, hub, [x * IN, y * IN, 0]);
    // flats 20.85 in from the middle front and back, corners 24.08 in to the sides; ball radius 2.955
    expect(fit(17.8, 0)).toBe("inside");
    expect(fit(18, 0)).toBe("rim");
    expect(fit(0, 20)).toBe("inside");
    expect(fit(0, 24)).toBe("rim");
    expect(fit(0, 28)).toBe("clear");
  });

  test("a round-topped window cuts the upper corners only", () => {
    const tower = FLIGHT_GOALS.find((g) => g.id === "2016-high")!.goal;
    const small = flightPiece(findPiece("fuel-2017")!);
    const fit = (left: number, up: number) => fitOpening(small, [1, 0, 0], [10, 0, 0], tower, [0, left * IN, up * IN]);
    expect(fit(5.4, -9.4)).toBe("inside");
    expect(fit(5.4, 9.4)).toBe("rim");
    expect(fit(0, 9.4)).toBe("inside");
  });

  test("the speaker leans 14 degrees from flat, facing down toward the field", () => {
    const n = openingFrame(FLIGHT_GOALS.find((g) => g.id === "2024-speaker")!.goal).normal;
    expect(n[2]).toBeCloseTo(Math.cos((14 * Math.PI) / 180), 6);
    expect(n[0]).toBeGreaterThan(0);
  });

  test("error shots: four of them, none when the errors are zero, a big one names the miss", () => {
    const input = startInput("2026");
    expect(errorShots(input, 0, 0, false)).toHaveLength(0);
    const e = errorShots(input, 1, 5, false);
    expect(e.map((x) => x.label)).toEqual(["+1°", "−1°", "+5 ft/s", "−5 ft/s"]);
    const slow = e[3]!;
    expect([slow.cause, scores(slow.result.result)]).toEqual(["Too slow by 5 ft/s", false]);
  });

  test("range at this angle: both ends score, just outside does not", () => {
    for (const id of ["2026", "2024-speaker", "2020"]) {
      const input = startInput(id);
      const ranges = scoringRanges(input);
      const at = (distanceIn: number) => scores(flyShot({ ...input, place: { distanceIn, offsetIn: 0 } }, { frames: false, dt: 1 / 200 }).result);
      const [lo, hi] = ranges.find(([a, b]) => a <= input.place.distanceIn && b >= input.place.distanceIn)!;
      expect([at(lo), at(hi), at(lo - 1), at(hi + 1)]).toEqual([true, true, false, false]);
    }
    expect(scoringRanges({ ...startInput("2026"), launch: { ...startInput("2026").launch, speedFps: 3 } })).toEqual([]);
  });
});
