import { z } from "zod";
import { defaultStraightener, type StraightenerConfig, type WheelPair } from "@frckickoff/shared";
import { ballSchema, FOOTBALL_SIZE, labBall } from "./labBall";
import { NO_TUNE, surfaceSchema, tunedBall, tuneSchema } from "./slapState";

const num = (min: number, max: number) => z.number().min(min).max(max);
const spot = z.object({ x: num(-12, 25), y: num(-14, 14) });
const dir = z.enum(["in", "out"]);

export const straightSchema = z.object({
  pairs: z.array(z.object({ left: spot, right: spot })).min(1).max(5),
  wheelDiaIn: num(1, 8),
  surface: surfaceSchema,
  leftSpeedFtPerSec: num(0, 60),
  rightSpeedFtPerSec: num(0, 60),
  leftDir: dir,
  rightDir: dir,
  laneWidthIn: num(8, 26),
  funnelDeg: num(0, 60),
  feedFtPerSec: num(0, 20),
  feedReachIn: num(-6, 20),
  feedMu: num(0, 2),
  goal: z.enum(["nose", "side"]),
  mirrored: z.boolean(),
  entryAngleDeg: num(0, 180),
  entryOffsetIn: num(-6, 6),
  tune: tuneSchema,
  ball: ballSchema.default(FOOTBALL_SIZE),
});
export type StraightState = z.infer<typeof straightSchema>;

export function defaultStraightState(): StraightState {
  const d = defaultStraightener(labBall(FOOTBALL_SIZE));
  return {
    pairs: d.pairs,
    wheelDiaIn: d.wheelDiaIn,
    surface: d.surface,
    leftSpeedFtPerSec: d.leftSpeedFtPerSec,
    rightSpeedFtPerSec: d.rightSpeedFtPerSec,
    leftDir: d.leftDir,
    rightDir: d.rightDir,
    laneWidthIn: d.laneWidthIn,
    funnelDeg: d.funnelDeg,
    feedFtPerSec: d.feedFtPerSec,
    feedReachIn: d.feedReachIn,
    feedMu: d.feedMu,
    goal: d.goal,
    mirrored: true,
    entryAngleDeg: 30,
    entryOffsetIn: 1,
    tune: NO_TUNE,
    ball: FOOTBALL_SIZE,
  };
}

export function straightConfig(state: StraightState): StraightenerConfig {
  const { mirrored: _mirrored, entryAngleDeg: _angle, entryOffsetIn: _offset, tune, ball, ...rest } = state;
  return { ...rest, ball: tunedBall(labBall(ball), tune) };
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Squeeze on the ball, side to side, at the tightest wheel pair (inches; negative = a clear gap). */
export function compressionIn(pairs: WheelPair[], wheelDia: number, halfWidth: number): number {
  return round2(Math.max(...pairs.map((p) => 2 * halfWidth - (p.right.y - p.left.y - wheelDia))));
}

/** Moves the squeezing pairs (all pairs if none squeeze) so each squeezes by `comp`. A wide entrance pair stays wide. */
export function withCompression(pairs: WheelPair[], wheelDia: number, halfWidth: number, comp: number): WheelPair[] {
  const squeezes = (p: WheelPair) => p.right.y - p.left.y - wheelDia < 2 * halfWidth;
  const any = pairs.some(squeezes);
  return pairs.map((p) => {
    if (any && !squeezes(p)) return p;
    const half = round2((2 * halfWidth - comp + wheelDia) / 2);
    const middle = (p.right.y + p.left.y) / 2;
    return { left: { x: p.left.x, y: round2(middle - half) }, right: { x: p.right.x, y: round2(middle + half) } };
  });
}

/** Average distance between neighbouring pairs, front to back. */
export function pairSpacingIn(pairs: WheelPair[]): number {
  if (pairs.length < 2) return 0;
  const xs = pairs.map((p) => p.right.x);
  return round2((Math.max(...xs) - Math.min(...xs)) / (pairs.length - 1));
}

export function withSpacing(pairs: WheelPair[], spacing: number): WheelPair[] {
  const first = Math.min(...pairs.map((p) => p.right.x));
  return pairs.map((p, i) => ({ left: { ...p.left, x: round2(first + i * spacing) }, right: { ...p.right, x: round2(first + i * spacing) } }));
}
