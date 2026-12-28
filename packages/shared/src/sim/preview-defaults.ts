/** Starting layouts for the slap-down and straightener labs, from a concept CAD layout (inches). */
import type { EllipsoidBall } from "./ball";
import type { SlapdownConfig } from "./slapdown-intake";
import type { StraightenerConfig, WheelPair } from "./straightener";

/**
 * The CAD layout: F/T/M are the front, top and middle rollers, P the roller on the pivot, K the kicker bar.
 */
/** The built-in long practice piece. Stiffness, grip and carpet friction are estimates. */
export const FOOTBALL: EllipsoidBall & { name: string } = {
  name: "Football (practice piece)",
  halfLengthIn: 11.42 / 2,
  halfWidthIn: 7.52 / 2,
  weightLb: 1,
  stiffnessNPerM: 20000,
  gripMu: 0.9,
  carpetMu: 0.7,
};

export function defaultSlapdown(ball: EllipsoidBall): SlapdownConfig {
  const roller = (id: string, label: string, x: number, y: number, r: number, spin: "under" | "over", ratio = 1) => ({
    id,
    label,
    x,
    y,
    r,
    surface: "poly-silicone" as const,
    ratio,
    spin,
  });
  return {
    ball,
    rollers: [
      roller("F", "Front roller", 11.1, 7.6, 0.7, "under"),
      roller("T", "Top roller", 7.8, 12.4, 0.7, "under"),
      roller("M", "Middle roller", 2.4, 14.7, 0.7, "under"),
      roller("P", "Pivot roller", -1.8, 14.9, 1.25, "under", 1.5),
      roller("K", "Kicker bar", 4.95, 2.7, 0.7, "over"),
    ],
    arm: {
      pivot: { x: -1.8, y: 14.9 },
      motorId: "kraken-x44",
      ratio: 36,
      efficiency: 0.8,
      currentLimitA: 30,
      holdCurrentA: 10,
      massLb: 8,
      deployDeg: 0,
      stowDeg: 150,
    },
    rollerMotorId: "kraken-x60",
    rollerOutput: 0.5,
    bumper: { depthIn: 3.75, bottomIn: 1.85, topIn: 6.35 },
    ramp: { x0: -10, x1: 3.7, y0: 6.72, y1: 6.92 },
    driveFtPerSec: 5,
  };
}

export type StraightenerPreset = "cad" | "two" | "three";

export const STRAIGHTENER_PRESETS: { id: StraightenerPreset; label: string }[] = [
  { id: "cad", label: "Current CAD (3 pairs)" },
  { id: "two", label: "Two wheels (1 pair)" },
  { id: "three", label: "Three pairs, all squeezing" },
];

const pair = (x: number, y: number): WheelPair => ({ left: { x, y: -y }, right: { x, y } });

export function straightenerPairs(preset: StraightenerPreset): WheelPair[] {
  if (preset === "two") return [pair(3.6, 4.75)];
  if (preset === "three") return [pair(0.8, 4.75), pair(4.2, 4.75), pair(7.6, 4.75)];
  return [pair(0.3, 6.9), pair(3.6, 4.75), pair(7.6, 4.75)];
}

export function defaultStraightener(ball: EllipsoidBall, preset: StraightenerPreset = "cad"): StraightenerConfig {
  return {
    ball,
    pairs: straightenerPairs(preset),
    wheelDiaIn: 3,
    surface: "compliant-wheel",
    leftSpeedFtPerSec: 8,
    rightSpeedFtPerSec: 8,
    leftDir: "in",
    rightDir: "in",
    laneWidthIn: 16.2,
    funnelDeg: 30,
    feedFtPerSec: 4,
    feedReachIn: 2,
    feedMu: 0.6,
    goal: "nose",
  };
}
