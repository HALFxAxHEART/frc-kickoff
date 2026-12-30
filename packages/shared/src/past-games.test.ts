import { describe, expect, test } from "bun:test";
import { PAST_CHARTS, GAME_FEATURES, PAST_GAMES, ARCH_PATTERNS, PAST_ROBOTS, filterPastRobots, matchPastGames, matchArchPatterns, pastRobotsForPattern, type GameFeatureId } from "./past-games";

const ticked = (...ids: GameFeatureId[]) => new Set<GameFeatureId>(ids);

describe("data", () => {
  test("one game per season 2019 to 2026, in order", () => {
    expect(PAST_GAMES.map((g) => g.year)).toEqual([2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  });

  test("P1 to P12, each once", () => {
    expect(ARCH_PATTERNS.map((p) => p.id)).toEqual(Array.from({ length: 12 }, (_, i) => `P${i + 1}` as (typeof ARCH_PATTERNS)[number]["id"]));
  });

  test("robot ids are unique and every robot has 3 or 4 reasons, advice and a source", () => {
    expect(new Set(PAST_ROBOTS.map((r) => r.id)).size).toBe(PAST_ROBOTS.length);
    for (const r of PAST_ROBOTS) {
      expect(r.why.length).toBeGreaterThanOrEqual(3);
      expect(r.why.length).toBeLessThanOrEqual(4);
      expect(r.copy.length).toBeGreaterThan(0);
      expect(r.skip.length).toBeGreaterThan(0);
      expect(r.source).not.toBe("");
      for (const link of r.links) expect(link.url.startsWith("https://")).toBe(true);
    }
  });

  test("feature ids are unique and charts run oldest to newest", () => {
    expect(new Set(GAME_FEATURES.map((f) => f.id)).size).toBe(GAME_FEATURES.length);
    for (const c of PAST_CHARTS) expect(c.points.map((p) => p.year)).toEqual([...c.points.map((p) => p.year)].sort((a, b) => a - b));
  });
});

describe("filterPastRobots", () => {
  test("combines filters", () => {
    const found = filterPastRobots({ year: 2026, pattern: "P2", mechanism: "climber" });
    expect(found.map((r) => r.team).sort((a, b) => a - b)).toEqual([1678, 6800]);
  });

  test("every word of the search must appear", () => {
    expect(filterPastRobots({ text: "254 turret 2022" }).map((r) => r.id)).toEqual(["254-2022"]);
    expect(filterPastRobots({ text: "zeppelin" })).toEqual([]);
  });

  test("empty filter keeps everything and patterns list their examples", () => {
    expect(filterPastRobots({})).toHaveLength(PAST_ROBOTS.length);
    expect(pastRobotsForPattern("P9").map((r) => r.team)).toEqual([2056]);
  });
});

describe("matching", () => {
  test("nothing ticked gives nothing", () => {
    expect(matchPastGames(ticked())).toEqual([]);
    expect(matchArchPatterns(ticked())).toEqual([]);
  });

  test("bulk balls shot into a goal is 2026 and a dumper", () => {
    const want = ticked("ball", "bulk", "shoot");
    expect(matchPastGames(want)[0]?.item.year).toBe(2026);
    expect(matchPastGames(want)[0]?.score).toBe(100);
    expect(matchArchPatterns(want)[0]?.item.id).toBe("P2");
  });

  test("score is the matched share of the ticked weight", () => {
    // ball 3 + levels 2 + balance 1 = 6. 2023 has levels and balance, not ball: 3 / 6.
    const found = matchPastGames(ticked("ball", "levels", "balance")).find((m) => m.item.year === 2023);
    expect(found?.score).toBe(50);
    expect(found?.matched.map((f) => f.id)).toEqual(["levels", "balance"]);
    expect(found?.missed.map((f) => f.id)).toEqual(["ball"]);
  });

  test("flat piece on a long field points to Crescendo and the under-bumper layout", () => {
    const want = ticked("flat", "single", "shoot", "long");
    expect(matchPastGames(want)[0]?.item.year).toBe(2024);
    expect(matchArchPatterns(want)[0]?.item.id).toBe("P5");
  });

  test("2021 is never a match", () => {
    expect(matchPastGames(new Set(GAME_FEATURES.map((f) => f.id))).some((m) => m.item.year === 2021)).toBe(false);
  });
});
