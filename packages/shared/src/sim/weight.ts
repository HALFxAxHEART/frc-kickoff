export type WeightRow = {
  id: string;
  name: string;
  weightLb: number;
  /** Position in inches from the centre of the frame footprint: x forward, y left, z up from the floor. */
  xIn: number;
  yIn: number;
  zIn: number;
};

export interface WeightInput {
  rows: WeightRow[];
  limitLb: number;
  /** Contact patch spread: front-to-back distance between the outer wheel contact points (in). */
  wheelbaseIn: number;
  /** Side-to-side distance between the outer wheel contact points (in). */
  trackIn: number;
  frictionCoeff: number;
}

export type TipDirection = "forward" | "backward" | "left" | "right";

export interface WeightResult {
  totalLb: number;
  remainingLb: number;
  overLimit: boolean;
  cgXIn: number;
  cgYIn: number;
  cgZIn: number;
  /** Tilt angle in degrees at which the robot starts to tip over each edge. */
  tipAngleDeg: Record<TipDirection, number>;
  worst: { direction: TipDirection; angleDeg: number };
  /** Acceleration that tips the robot over its worst edge, in g. */
  tipAccelG: number;
  /** Slides before it tips if the friction coefficient is lower than the tip acceleration. */
  slidesBeforeTipping: boolean;
}

export function weightResult(input: WeightInput): WeightResult {
  const total = input.rows.reduce((s, r) => s + Math.max(0, r.weightLb), 0);
  let sx = 0;
  let sy = 0;
  let sz = 0;
  for (const r of input.rows) {
    const w = Math.max(0, r.weightLb);
    sx += w * r.xIn;
    sy += w * r.yIn;
    sz += w * r.zIn;
  }
  const cgX = total > 0 ? sx / total : 0;
  const cgY = total > 0 ? sy / total : 0;
  const cgZ = total > 0 ? sz / total : 0;
  const h = Math.max(cgZ, 1e-6);
  const halfL = input.wheelbaseIn / 2;
  const halfW = input.trackIn / 2;
  const deg = (run: number) => (Math.atan2(run, h) * 180) / Math.PI;
  const tip: Record<TipDirection, number> = {
    forward: deg(halfL - cgX),
    backward: deg(halfL + cgX),
    left: deg(halfW - cgY),
    right: deg(halfW + cgY),
  };
  const order: TipDirection[] = ["forward", "backward", "left", "right"];
  const worstDir = order.reduce((a, b) => (tip[b] < tip[a] ? b : a));
  const tipAccelG = Math.tan((tip[worstDir] * Math.PI) / 180);
  return {
    totalLb: total,
    remainingLb: input.limitLb - total,
    overLimit: total > input.limitLb,
    cgXIn: cgX,
    cgYIn: cgY,
    cgZIn: cgZ,
    tipAngleDeg: tip,
    worst: { direction: worstDir, angleDeg: tip[worstDir] },
    tipAccelG,
    slidesBeforeTipping: input.frictionCoeff < tipAccelG,
  };
}
