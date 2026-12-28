/** A hollow ball shaped like an ellipsoid of revolution (longer than it is wide). Sizes are inches and pounds. */
export interface EllipsoidBall {
  halfLengthIn: number;
  halfWidthIn: number;
  weightLb: number;
  /** ESTIMATE: how hard the ball itself is */
  stiffnessNPerM: number;
  /** ESTIMATE: how grippy the ball is; multiplies the roller or wheel's own friction number (1 = no change) */
  gripMu: number;
  /** ESTIMATE: friction of the ball sliding on carpet or a floor plate */
  carpetMu: number;
}
