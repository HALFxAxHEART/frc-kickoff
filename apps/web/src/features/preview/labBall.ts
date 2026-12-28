import { z } from "zod";
import { FOOTBALL, type EllipsoidBall } from "@frckickoff/shared";

/** The ball the slap-down and straightener labs test: a long (or round) hollow ball. */
export const ballSchema = z.object({
  lengthIn: z.number().min(3).max(20),
  widthIn: z.number().min(3).max(16),
  weightLb: z.number().min(0.05).max(10),
});
export type BallSize = z.infer<typeof ballSchema>;

export const FOOTBALL_SIZE: BallSize = { lengthIn: 11.42, widthIn: 7.52, weightLb: 1 };

export interface BallPreset {
  id: string;
  label: string;
  size: BallSize;
  /** null = the football's estimate */
  stiffnessNPerM: number | null;
}

/** Only shapes the engines really do: a ball that is round or longer than it is wide. No disks or tubes. */
export const BALL_PRESETS: BallPreset[] = [
  { id: "football", label: FOOTBALL.name, size: FOOTBALL_SIZE, stiffnessNPerM: null },
  { id: "power-cell", label: "Round foam ball, 7 in (2020 size)", size: { lengthIn: 7, widthIn: 7, weightLb: 0.31 }, stiffnessNPerM: 6000 },
  { id: "cargo", label: "Round ball, 9.5 in (2022 size)", size: { lengthIn: 9.5, widthIn: 9.5, weightLb: 0.6 }, stiffnessNPerM: 6000 },
];

export const isRound = (size: BallSize): boolean => Math.abs(size.lengthIn - size.widthIn) < 0.005;

/** Changes one number and keeps the ball at least as long as it is wide. */
export function resizeBall(size: BallSize, patch: Partial<BallSize>): BallSize {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const weightLb = clamp(patch.weightLb ?? size.weightLb, 0.05, 10);
  if (patch.lengthIn !== undefined) {
    const lengthIn = clamp(patch.lengthIn, 3, 20);
    return { lengthIn, widthIn: Math.min(size.widthIn, lengthIn), weightLb };
  }
  const widthIn = clamp(patch.widthIn ?? size.widthIn, 3, 16);
  return { widthIn, lengthIn: Math.max(size.lengthIn, widthIn), weightLb };
}

export const labBall = (size: BallSize): EllipsoidBall => ({
  halfLengthIn: size.lengthIn / 2,
  halfWidthIn: size.widthIn / 2,
  weightLb: size.weightLb,
  stiffnessNPerM: FOOTBALL.stiffnessNPerM,
  gripMu: FOOTBALL.gripMu,
  carpetMu: FOOTBALL.carpetMu,
});
