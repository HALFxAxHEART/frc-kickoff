import { describe, expect, test } from "bun:test";
import { GAME_2026_REBUILT } from "./games/2026";
import { emptyRobot, type CanDeviceData, type RobotAbility } from "./strategy";
import {
  autoReliability,
  canMapCsv,
  canMapJava,
  canMapWarnings,
  checkLimit,
  javaConstantName,
  moveSeconds,
  pathLengthIn,
  pathStats,
  rankingPointsEarned,
  rectPerimeterIn,
  simulateAlliance,
  teleopPieces,
} from "./strategy-math";

const near = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe("path travel time", () => {
  test("3-4-5 path is 5 in per unit", () => {
    near(pathLengthIn([{ x: 0, y: 0 }, { x: 30, y: 40 }]), 50);
  });
  test("long move: cruise + ramp. 20 ft at 10 ft/s, 10 ft/s^2 -> 20/10 + 10/10 = 3 s", () => {
    near(moveSeconds(240, 10, 10), 3);
  });
  test("short move never reaches top speed: 5 ft at a=10 -> 2*sqrt(0.5) s", () => {
    near(moveSeconds(60, 20, 10), 2 * Math.sqrt(0.5));
  });
  test("exactly at the ramp distance both formulas agree (v^2/a = 10 ft)", () => {
    near(moveSeconds(120, 10, 10), 2);
  });
  test("stopping at every point is slower than one smooth move", () => {
    const pts = [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 240, y: 0 }];
    const smooth = pathStats(pts, 10, 10, false).seconds;
    const stops = pathStats(pts, 10, 10, true).seconds;
    near(smooth, 3);
    near(stops, 4);
  });
  test("no speed means it never arrives", () => {
    expect(moveSeconds(10, 0, 5)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("autos reliability", () => {
  test("3 passes of 4 is 75%, last-5 looks at the newest", () => {
    const r = autoReliability([
      { date: "2027-02-01", result: "fail", note: "" },
      { date: "2027-02-02", result: "pass", note: "" },
      { date: "2027-02-03", result: "pass", note: "" },
      { date: "2027-02-04", result: "pass", note: "" },
    ]);
    near(r.pct ?? -1, 75);
    near(r.recentPct ?? -1, 75);
    const long = autoReliability(Array.from({ length: 7 }, (_, i) => ({ date: `2027-02-0${i + 1}`, result: i < 2 ? ("fail" as const) : ("pass" as const), note: "" })));
    near(long.recentPct ?? -1, 100);
    near(long.pct ?? -1, (5 / 7) * 100);
  });
  test("no runs: null", () => {
    expect(autoReliability([]).pct).toBeNull();
  });
});

const dev = (over: Partial<CanDeviceData>): CanDeviceData => ({ kind: "canDevice", device: "x", type: "Kraken X60", canId: null, pdhChannel: null, breaker: null, subsystem: "Drive", ...over });

describe("CAN map", () => {
  test("same ID, same type is an error; different type is a warning", () => {
    const w = canMapWarnings([dev({ device: "A", canId: 5 }), dev({ device: "B", canId: 5 }), dev({ device: "C", type: "CANcoder", canId: 9 }), dev({ device: "D", type: "SPARK MAX", canId: 9 })]);
    expect(w.filter((x) => x.level === "error")).toHaveLength(1);
    expect(w.filter((x) => x.level === "warn" && x.message.includes("CAN ID 9"))).toHaveLength(1);
  });
  test("breaker bigger than the channel allows", () => {
    expect(canMapWarnings([dev({ device: "A", canId: 1, pdhChannel: 3, breaker: 40 })])).toHaveLength(0);
    expect(canMapWarnings([dev({ device: "A", canId: 1, pdhChannel: 3, breaker: 50 })])).toHaveLength(1);
    expect(canMapWarnings([dev({ device: "A", canId: 1, pdhChannel: 21, breaker: 30 })])).toHaveLength(1);
    expect(canMapWarnings([dev({ device: "A", canId: 1, pdhChannel: 21, breaker: 20 })])).toHaveLength(0);
  });
  test("two devices on one channel add up their breakers", () => {
    const w = canMapWarnings([dev({ device: "A", canId: 1, pdhChannel: 2, breaker: 40 }), dev({ device: "B", canId: 2, pdhChannel: 2, breaker: 30 })]);
    expect(w).toHaveLength(1);
    expect(w[0]?.message).toContain("70 A");
  });
  test("a named motor with no CAN ID yet gets a nudge", () => {
    expect(canMapWarnings([dev({ device: "A" })]).map((w) => w.message)).toEqual(["A has no CAN ID yet."]);
  });
  test("ID out of range", () => {
    expect(canMapWarnings([dev({ canId: 63 })]).some((x) => x.level === "error")).toBe(true);
    expect(canMapWarnings([dev({ canId: 62 })])).toHaveLength(0);
  });
  test("CSV quotes commas and defuses formulas", () => {
    const csv = canMapCsv([dev({ device: '=HYPERLINK("x")', subsystem: "Intake, front", canId: 12 })]);
    expect(csv.split("\r\n")[1]).toBe(`"'=HYPERLINK(""x"")",Kraken X60,12,,,"Intake, front"`);
  });
  test("Java constants", () => {
    expect(javaConstantName("Front Left Drive")).toBe("FRONT_LEFT_DRIVE");
    expect(javaConstantName("2nd stage")).toBe("_2ND_STAGE");
    const java = canMapJava([dev({ device: "Front Left", subsystem: "swerve drive", canId: 40, pdhChannel: 1 }), dev({ device: "Front Left", subsystem: "swerve drive", canId: 41 })]);
    expect(java).toContain("public static final class SwerveDrive {");
    expect(java).toContain("FRONT_LEFT_CAN_ID = 40;");
    expect(java).toContain("FRONT_LEFT_PDH_CHANNEL = 1;");
    expect(java).toContain("FRONT_LEFT_CAN_ID_2 = 41;");
  });
});

describe("match simulator (2026 REBUILT)", () => {
  const game = GAME_2026_REBUILT;
  const robot = (over: Partial<RobotAbility>): RobotAbility => ({ ...emptyRobot("R"), reliabilityPct: 100, ...over });

  test("cycle time to pieces uses the active-HUB window: 90 s / 6 s = 15", () => {
    const fuel = game.scoringActions.find((a) => a.id === "fuel-hub");
    if (!fuel) throw new Error("no fuel action");
    expect(teleopPieces(game, fuel, "cycle", 6)).toBe(15);
    expect(teleopPieces(game, fuel, "pieces", 40)).toBe(40);
  });

  test("one robot: 8 auto + 40 teleop fuel, auto L1, teleop L3 = 8 + 15 + 40 + 30 = 93", () => {
    const r = simulateAlliance(game, [robot({ cycles: { "fuel-hub": { auto: 8, teleopMode: "pieces", teleop: 40 } }, autoActions: ["tower-l1"], endgame: "tower-l3" })], "event");
    near(r.autoPoints, 23);
    near(r.teleopPoints, 70);
    near(r.total, 93);
  });

  test("reliability scales expected points: 50% of 93 = 46.5", () => {
    const r = simulateAlliance(game, [robot({ reliabilityPct: 50, cycles: { "fuel-hub": { auto: 8, teleopMode: "pieces", teleop: 40 } }, autoActions: ["tower-l1"], endgame: "tower-l3" })], "event");
    near(r.total, 46.5);
  });

  test("only 2 robots count for the auto climb (15 pts each)", () => {
    const three = [0, 1, 2].map(() => robot({ autoActions: ["tower-l1"] }));
    near(simulateAlliance(game, three, "event").autoPoints, 30);
  });

  test("the lowest-reliability robot is the one dropped from the auto cap", () => {
    const rs = [robot({ reliabilityPct: 100, autoActions: ["tower-l1"] }), robot({ reliabilityPct: 80, autoActions: ["tower-l1"] }), robot({ reliabilityPct: 10, autoActions: ["tower-l1"] })];
    near(simulateAlliance(game, rs, "event").autoPoints, 15 * 1.8);
  });

  test("bonus RPs: 3 robots x 40 fuel = 120 fuel -> Energized (100) met, Supercharged (360) not; tower points 3 x L2 20 = 60 >= 50", () => {
    const rs = [0, 1, 2].map(() => robot({ cycles: { "fuel-hub": { auto: 0, teleopMode: "pieces", teleop: 40 } }, endgame: "tower-l2" }));
    const r = simulateAlliance(game, rs, "event");
    const by = Object.fromEntries(r.bonus.map((b) => [b.id, b]));
    near(by.energized?.value ?? -1, 120);
    expect(by.energized?.met).toBe(true);
    expect(by.supercharged?.met).toBe(false);
    near(by.supercharged?.margin ?? 0, -240);
    near(by.traversal?.value ?? -1, 60);
    expect(by.traversal?.met).toBe(true);
    // Of the two met: energized is 20% over (120/100), traversal 20% over (60/50): a tie goes to the first listed.
    expect(r.closest?.id).toBe("energized");
    expect(r.nearestMiss?.id).toBe("supercharged");
  });

  test("thinnest margin is the one closest to being missed: 130 fuel is 30% over, 60 tower points 20% over", () => {
    const rs = [robot({ cycles: { "fuel-hub": { auto: 0, teleopMode: "pieces", teleop: 130 } } }), ...[0, 1, 2].map(() => robot({ endgame: "tower-l2" }))];
    const r = simulateAlliance(game, rs, "event");
    expect(r.closest?.id).toBe("traversal");
  });

  test("nothing met: no 'closest', nearest miss is the highest ratio", () => {
    const rs = [robot({ cycles: { "fuel-hub": { auto: 0, teleopMode: "pieces", teleop: 90 } }, endgame: "tower-l1" })];
    const r = simulateAlliance(game, rs, "event");
    expect(r.closest).toBeNull();
    expect(r.nearestMiss?.id).toBe("energized"); // 90/100 beats 10/50 and 90/360
  });

  test("champs levels use their own thresholds (dcmp energized 240)", () => {
    const rs = [robot({ cycles: { "fuel-hub": { auto: 0, teleopMode: "pieces", teleop: 120 } } })];
    expect(simulateAlliance(game, rs, "event").bonus.find((b) => b.id === "energized")?.met).toBe(true);
    expect(simulateAlliance(game, rs, "dcmp").bonus.find((b) => b.id === "energized")?.met).toBe(false);
  });

  test("ranking points: win 3 + bonuses; tie 1", () => {
    const a = simulateAlliance(game, [robot({ cycles: { "fuel-hub": { auto: 0, teleopMode: "pieces", teleop: 100 } } })], "event");
    expect(rankingPointsEarned(game, a, 50)).toEqual({ win: 3, bonus: 1, total: 4 });
    expect(rankingPointsEarned(game, a, 100).win).toBe(1);
    expect(rankingPointsEarned(game, a, 150).win).toBe(0);
  });
});

describe("robot limits (2026 manual)", () => {
  const limits = GAME_2026_REBUILT.robotLimits ?? [];
  const get = (id: string) => {
    const l = limits.find((x) => x.id === id);
    if (!l) throw new Error(`no limit ${id}`);
    return l;
  };
  test("30 x 30 frame is 120 in around: over R104's 110 in", () => {
    const p = rectPerimeterIn(30, 25);
    near(p, 110);
    expect(checkLimit(get("perimeter"), p).status).toBe("pass");
    expect(checkLimit(get("perimeter"), rectPerimeterIn(30, 30)).status).toBe("over");
  });
  test("weight exactly at the limit passes, 0.1 over fails", () => {
    expect(checkLimit(get("weight"), 115).status).toBe("pass");
    const over = checkLimit(get("weight"), 115.1);
    expect(over.status).toBe("over");
    near(over.margin ?? 0, -0.1, 1e-9);
  });
  test("bumper zone: bottom must be at or under 2.5 in, top at or over 5.75 in", () => {
    expect(checkLimit(get("bumperZoneLow"), 2.5).status).toBe("pass");
    expect(checkLimit(get("bumperZoneLow"), 3).status).toBe("over");
    expect(checkLimit(get("bumperZoneHigh"), 5.75).status).toBe("pass");
    expect(checkLimit(get("bumperZoneHigh"), 5).status).toBe("over");
  });
  test("empty box", () => {
    expect(checkLimit(get("height"), null).status).toBe("empty");
  });
});
