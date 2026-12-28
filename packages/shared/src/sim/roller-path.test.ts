import { describe, expect, test } from "bun:test";
import { loopLength, pitchDiameter } from "./belts";
import { findPiece, GAME_PIECES, pieceLies } from "./game-pieces";
import {
  analyzeRollerPath,
  beltFor,
  buildLanes,
  laneNeed,
  PATH_EXAMPLES,
  PATH_PIECES,
  fitPathLayout,
  pathGame,
  pathLibraryPiece,
  pathPieceFrom,
  DEFAULT_ROBOT,
  pathDrawingSpec,
  placeRollers,
  poseAt,
  surfaceSpeed,
  tightestBend,
  type PathDesign,
  type PathRoller,
} from "./roller-path-layout";

const ball = PATH_PIECES.find((p) => p.id === "ball7")!;
const roller = (id: string, x: number, y: number, motorId: string | null = "m1"): PathRoller => ({ id, x, y, r: 1, motorId });

/** A straight flat lane at y = 10 going +x, forking at x = 0. 7 in ball: a 1 in roller sits 3.5 + 1 - 0.5 = 4 in off centre. */
function straight(rollers: PathRoller[], extra: Partial<PathDesign> = {}): PathDesign {
  return {
    piece: { ...ball, squeezeIn: 0.5 },
    trunk: [{ x: -10, y: 10 }, { x: 0, y: 10 }],
    shooter: [{ x: 10, y: 10 }],
    amp: [{ x: 10, y: 10 }],
    backUpIn: 0,
    rollers,
    motors: [{ id: "m1", name: "Feed", motor: "kraken-x44", ratio: 5 }],
    mode: "both",
    rollerDiaIn: 2,
    robot: { ...DEFAULT_ROBOT, maxHeightIn: 60, frameHeightIn: 60 },
    slip: 0.2,
    belt: { kind: "htd5", teeth: 18, insidePlates: false },
    ...extra,
  };
}

describe("spin direction", () => {
  test("above a piece moving right turns counter-clockwise, below clockwise, on both exits; spitting reverses", () => {
    const a = analyzeRollerPath(straight([roller("r1", -5, 14), roller("r2", -5, 6)]));
    const [top, bottom] = a.rows;
    expect([top!.shooter, top!.amp, top!.spit]).toEqual([1, 1, -1]);
    expect([bottom!.shooter, bottom!.amp, bottom!.spit]).toEqual([-1, -1, 1]);
    // same motor, opposite directions: a gear pair or back-side wrap, not a plain belt
    expect(a.belts).toHaveLength(1);
    expect(a.belts[0]!.method).toBe("back of belt");
    expect(a.problems.some((p) => p.text.includes("R1 and R2 turn opposite ways"))).toBe(true);
  });

  test("reversal conflict message and the fix", () => {
    // r4 sits on the right of the shooter lane (below) but left of an amp lane that dives under it
    const shared = straight([roller("r3", -5, 14), roller("r4", 6, 6)], { amp: [{ x: 4, y: 7 }, { x: 8, y: 1 }, { x: 10, y: -8 }], robot: { ...DEFAULT_ROBOT, maxHeightIn: 60, frameHeightIn: 60, bumperBottomIn: -40, bumperTopIn: -39, railBottomIn: -40 } });
    const a = analyzeRollerPath(shared);
    const r4 = a.rows[1]!;
    expect(r4.shooter).toBe(-1);
    expect(r4.amp).toBe(1);
    expect(r4.reverses).toBe(true);
    // r3 stays counter-clockwise on both, so one motor cannot do it
    expect(a.problems.find((p) => p.severity === "error" && p.text.includes("share motor"))?.text).toContain("R4 must turn the other way");
    const own = analyzeRollerPath({ ...shared, motors: [...shared.motors, { id: "m2", name: "Divert", motor: "kraken-x44", ratio: 5 }], rollers: [shared.rollers[0]!, { ...shared.rollers[1]!, motorId: "m2" }] });
    expect(own.problems.some((p) => p.text.includes("share motor"))).toBe(false);
    expect(own.problems.some((p) => p.text.includes('"Divert" has to run the other way'))).toBe(true);
  });
});

describe("hold check", () => {
  test("a 7 in ball and 1 in rollers 0.5 in in: each roller holds 2*sqrt(4.5^2 - 4^2) = 4.12 in", () => {
    const d = straight([roller("r1", -8, 14), roller("r2", 2, 14)], { amp: [] });
    const a = analyzeRollerPath(d);
    // ball centre positions: s = x + 10. r1 holds s 0..4.06, r2 holds s 9.94..14.06, check runs to 20 - 3.5 = 16.5
    const gaps = a.branches[0]!.gaps;
    expect(gaps).toHaveLength(2);
    expect(gaps[0]!.fromS).toBeCloseTo(4.25, 1);
    expect(gaps[0]!.toS).toBeCloseTo(10, 1);
    expect(gaps[1]!.fromS).toBeCloseTo(14.25, 1);
    expect(gaps[1]!.toS).toBeCloseTo(16.5, 1);
    expect(a.branches[0]!.longestSpacingIn).toBeCloseTo(10, 0);
    expect(a.problems.some((p) => p.text.includes("can stall"))).toBe(true);
  });
});

describe("bends", () => {
  test("chord sagitta: L 12, T 2, R 10 gives d = 8, lane = sqrt(9^2 + 6^2) - 7 = 3.817", () => {
    const n = laneNeed(12, 2, 10)!;
    expect(n.sagittaIn).toBeCloseTo(2, 9);
    expect(n.innerRadiusIn).toBeCloseTo(7, 9);
    expect(n.widthIn).toBeCloseTo(Math.sqrt(117) - 7, 9);
    expect(laneNeed(12, 2, Infinity)!.widthIn).toBe(2);
    expect(laneNeed(12, 2, 6)).toBeNull();
  });

  test("tightest bend of points on a circle is that circle's radius", () => {
    const pts = [0, 15, 30, 45, 60, 75, 90].map((deg) => ({ x: 10 * Math.sin((deg * Math.PI) / 180), y: 20 - 10 * Math.cos((deg * Math.PI) / 180) }));
    const lanes = buildLanes(straight([], { trunk: pts.slice(0, 4), shooter: pts.slice(4), amp: [] }));
    expect(tightestBend(lanes.shooter).radiusIn).toBeGreaterThan(9);
    expect(tightestBend(lanes.shooter).radiusIn).toBeLessThan(10.6);
  });

  test("the curve passes through every drawn point and both exits share the trunk", () => {
    for (const ex of PATH_EXAMPLES) {
      const d = ex.design();
      const lanes = buildLanes(d);
      for (const [path, pts] of [[lanes.shooter, [...d.trunk, ...d.shooter]], [lanes.amp, [...d.trunk, ...d.amp]]] as const) {
        if (!path) continue;
        for (const p of pts) expect(Math.min(...path.pts.map((q) => Math.hypot(q.x - p.x, q.y - p.y)))).toBeLessThan(0.25);
      }
    }
  });
});

describe("speed and belts", () => {
  test("surface speed: 7758 rpm / 5 on a 2 in roller less 20% slip", () => {
    const v = surfaceSpeed({ id: "m", name: "m", motor: "kraken-x44", ratio: 5 }, 2, 0.2);
    expect(v).toBeCloseTo((7758 / 5 / 60) * Math.PI * 2 * 0.8, 6);
  });

  test("travel time is distance over speed on a held straight lane", () => {
    const rollers = [-10, -6, -2, 2, 6, 10].map((x, i) => roller(`r${i + 1}`, x, 14));
    const a = analyzeRollerPath(straight(rollers, { amp: [] }));
    expect(a.branches[0]!.timeS).toBeCloseTo(20 / surfaceSpeed({ id: "m", name: "m", motor: "kraken-x44", ratio: 5 }, 2, 0.2), 3);
  });

  test("backing up adds the reverse distance and a pause", () => {
    const rollers = [-10, -6, -2, 2, 6, 10].map((x, i) => roller(`r${i + 1}`, x, 14));
    const plain = analyzeRollerPath(straight(rollers));
    const back = analyzeRollerPath(straight(rollers, { backUpIn: 4 }));
    const v = surfaceSpeed({ id: "m", name: "m", motor: "kraken-x44", ratio: 5 }, 2, 0.2);
    // forward 10 to the fork, back 4, then 10 + 4 again out: 8 in more, plus two 0.15 s turnarounds
    expect(back.branches[1]!.timeS - plain.branches[1]!.timeS).toBeCloseTo(8 / v + 0.3, 2);
    expect(back.rows.find((r) => r.id === "r3")!.backUp).toBe(-1);
  });

  test("belt length matches belts.ts: 18T HTD both ends at 4 in centres", () => {
    const pd = pitchDiameter(18, 5);
    const b = beltFor("htd5", 18, 4);
    expect(b.pitchLengthIn * 25.4).toBeCloseTo(loopLength(101.6, pd, pd), 6);
    // 2 * 101.6 + 18 * 5 = 293.2 mm = 58.64 teeth, so 59 teeth at (295 - 90) / 2 = 102.5 mm
    expect(b.loopCount).toBe(59);
    expect(b.centreChangeIn).toBeCloseTo(102.5 / 25.4 - 4, 6);
  });
});

describe("pieces", () => {
  test("outline distance", () => {
    const lanes = buildLanes(straight([], { amp: [] }));
    const box = { ...PATH_PIECES.find((p) => p.id === "coral")! };
    expect(poseAt(lanes.shooter, 10, box).sd({ x: 0, y: 14 })).toBeCloseTo(4 - 4.5 / 2, 6);
    const ring = PATH_PIECES.find((p) => p.id === "ring")!;
    expect(poseAt(lanes.shooter, 10, ring).sd({ x: 3, y: 13 })).toBeCloseTo(2, 6);
  });
});

describe("shared game pieces", () => {
  test("the practice pieces keep their sizes and squeeze, and match the shared list", () => {
    for (const [old, id, lie] of [["ring", "note-2024", "flat"], ["football-nose", "football", "nose"], ["ball6", "fuel-2026", "ball"]] as const) {
      const was = PATH_PIECES.find((p) => p.id === old)!;
      const now = pathPieceFrom(pathLibraryPiece(findPiece(id)!), lie);
      expect([now.shape, now.lengthIn, now.thickIn, now.squeezeIn]).toEqual([was.shape, was.lengthIn, was.thickIn, was.squeezeIn]);
    }
  });

  test("a saved piece from before the list still names a game piece", () => {
    const { game: _game, lie: _lie, ...old } = PATH_PIECES.find((p) => p.id === "coral")!;
    expect([pathGame(old).game.id, pathGame(old).lie]).toEqual(["coral-2025", "end"]);
    expect(pathGame({ ...old, id: "own", thickIn: 6, lengthIn: 6, shape: "round" }).game.kind).toBe("ball");
  });

  test("every piece, every way it lies: fits the layout or says why not", () => {
    const report: string[] = [];
    for (const p of GAME_PIECES) {
      for (const lie of pieceLies(p)) {
        const d = { ...PATH_EXAMPLES[0]!.design(), piece: pathPieceFrom(pathLibraryPiece(p), lie.id) };
        const fit = fitPathLayout(d);
        if (fit.ok) {
          const a = analyzeRollerPath(fit.design);
          expect(a.problems.filter((x) => x.severity === "error")).toEqual([]);
          expect(a.branches.every((b) => Number.isFinite(b.timeS) && Number.isFinite(b.lengthIn))).toBe(true);
          expect(fit.design.rollers.every((r) => Number.isFinite(r.x) && Number.isFinite(r.y))).toBe(true);
        } else expect(fit.reason.length).toBeGreaterThan(20);
        report.push(`${p.id}/${lie.id}: ${fit.ok ? fit.notes.join("; ") || "current path" : "NO FIT"}`);
      }
    }
    console.log(report.join("\n"));
    expect(report.filter((r) => r.includes("NO FIT")).map((r) => r.split(":")[0])).toEqual(["hatch-2019/edge"]);
  }, 60000);

  test("a cone keeps its taper", () => {
    const cone = pathPieceFrom(findPiece("cone-2023")!, "tip");
    expect(cone.outline!.length).toBeGreaterThan(8);
    const lanes = buildLanes(straight([], { amp: [] }));
    const pose = poseAt(lanes.shooter, 10, cone);
    // 4 in above the lane centre is inside at the wide back end, outside at the tip
    expect(pose.sd({ x: -5, y: 13 })).toBeLessThan(0);
    expect(pose.sd({ x: 5, y: 13 })).toBeGreaterThan(0);
  });
});

describe("starting layouts", () => {
  for (const ex of PATH_EXAMPLES) {
    test(`${ex.label} passes its own checks`, () => {
      const d = ex.design();
      const a = analyzeRollerPath(d);
      expect(a.problems.filter((p) => p.severity === "error").map((p) => p.text)).toEqual([]);
      expect(d.rollers.length).toBeGreaterThan(4);
      expect(d.rollers.every((r) => r.motorId)).toBe(true);
      const spec = pathDrawingSpec(d, a);
      expect(spec.table!.rows).toHaveLength(d.rollers.length);
    });
  }

  test("placing again gives the same rollers", () => {
    const d = PATH_EXAMPLES[0]!.design();
    expect(placeRollers(d).map((r) => [r.x, r.y])).toEqual(d.rollers.map((r) => [r.x, r.y]));
  });
});
