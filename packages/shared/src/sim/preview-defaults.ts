/** Starting layouts for the slap-down and straightener labs, from a concept CAD layout (inches), and fitting them to a piece. */
import { DEFAULT_PIECE, lieOf, type GamePiece } from "./game-pieces";
import { outlineExtent } from "./outline";
import { rotateAbout, simulateSlapdown, slapdownGeometry, type SlapdownConfig } from "./slapdown-intake";
import { straightShape, type StraightenerConfig, type WheelPair } from "./straightener";

/**
 * The CAD layout: F/T/M are the front, top and middle rollers, P the roller on the pivot, K the kicker bar.
 */
export function defaultSlapdown(piece: GamePiece = DEFAULT_PIECE): SlapdownConfig {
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
    piece,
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

export function defaultStraightener(piece: GamePiece = DEFAULT_PIECE, preset: StraightenerPreset = "cad"): StraightenerConfig {
  return {
    piece,
    lie: straightShape(piece, "").id,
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

// ---------------------------------------------------------------- does the layout suit the piece?

const inches = (v: number) => `${v.toFixed(v < 1 ? 2 : 1)} in`;
const tooTight = (squeeze: number, normal: number) => squeeze > Math.max(2 * normal, normal + 1.2);

/** A plain reason why the slap-down layout does not suit this piece, or null when it looks reasonable. */
export function slapMisfit(cfg: SlapdownConfig, lie: string): string | null {
  const e = outlineExtent(lieOf(cfg.piece, lie).side, 0);
  const tall = e.down + e.up;
  const down = cfg.rollers.filter((r) => r.spin === "under").map((r) => ({ ...rotateAbout(cfg.arm.pivot, r, cfg.arm.deployDeg), r: r.r }));
  const front = down.sort((a, b) => b.x - a.x)[0];
  if (!front) return null;
  const squeeze = tall - (front.y - front.r);
  if (squeeze < 0.05) return `This piece is ${inches(tall)} tall here and the front roller sits ${inches(Math.max(0, -squeeze))} above it, so it never gets a grip.`;
  if (tooTight(squeeze, cfg.piece.squeezeIn)) return `The front roller is ${inches(squeeze)} down into this ${inches(tall)} piece (about ${inches(cfg.piece.squeezeIn)} is normal), so it rams it.`;
  return null;
}

export function straightMisfit(cfg: StraightenerConfig): string | null {
  const shape = straightShape(cfg.piece, cfg.lie);
  const e = outlineExtent(shape.outline, 0);
  const long = e.left + e.right;
  const across = e.down + e.up;
  if (cfg.laneWidthIn < across + 0.25) return `The lane is ${inches(cfg.laneWidthIn)} wide and this piece is at least ${inches(across)}, so it does not fit.`;
  const squeeze = Math.max(...cfg.pairs.map((p) => across - (p.right.y - p.left.y - cfg.wheelDiaIn)));
  if (squeeze < 0) return `The wheels are ${inches(-squeeze)} further apart than this piece is wide, so they never touch it when it is centred.`;
  if (tooTight(squeeze, cfg.piece.squeezeIn)) return `The wheels squeeze this piece by ${inches(squeeze)} (about ${inches(cfg.piece.squeezeIn)} is normal), so they will jam it.`;
  if (shape.period !== 0 && cfg.laneWidthIn < long - 0.01) return `The piece is ${inches(long)} long and the lane only ${inches(cfg.laneWidthIn)}, so it cannot turn all the way round in it.`;
  return null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The starting straightener rescaled to the piece: lane, wheel gaps and spacing. */
export function fitStraightener(cfg: StraightenerConfig): Pick<StraightenerConfig, "pairs" | "laneWidthIn" | "wheelDiaIn" | "feedReachIn"> {
  const shape = straightShape(cfg.piece, cfg.lie);
  const e = outlineExtent(shape.outline, 0);
  const long = e.left + e.right;
  const across = e.down + e.up;
  const wheelDiaIn = 3;
  const squeeze = clamp(cfg.piece.squeezeIn, 0.05, 2);
  const scale = clamp(long / DEFAULT_PIECE.lengthIn, 0.6, 2.2);
  const tight = (across - squeeze + wheelDiaIn) / 2;
  const wide = (across + Math.max(1, (long - across) * 0.85) + wheelDiaIn) / 2;
  const xs = [0.3, 3.6, 7.6].map((x) => round2(Math.max(0.3, x * scale)));
  // wheels in one row must not overlap each other
  for (let i = 1; i < xs.length; i++) xs[i] = Math.max(xs[i]!, round2(xs[i - 1]! + wheelDiaIn + 0.1));
  return {
    wheelDiaIn,
    feedReachIn: round2(2 * scale),
    laneWidthIn: round2(clamp(long + 4.8, 8, 45)),
    pairs: [pair(xs[0]!, round2(wide)), pair(xs[1]!, round2(tight)), pair(xs[2]!, round2(tight))],
  };
}

/**
 * The starting slap-down moved to suit the piece: every roller and the pivot go up or down so the front roller presses
 * `squeezeIn` into it. Then a few nearby layouts are tried (more or less squeeze, kicker height, front roller further
 * out) and the first one that picks the piece up without hitting the bumper wins. `picked` false = none did; you get
 * the plain height change. `onRobot` turns a drawn layout into the one to test (frame height).
 */
export function fitSlapdown(base: SlapdownConfig, lie: string, onRobot: (drawn: SlapdownConfig) => SlapdownConfig = (c) => c): { cfg: SlapdownConfig; picked: boolean } {
  const e = outlineExtent(lieOf(base.piece, lie).side, 0);
  const tall = e.down + e.up;
  const start = defaultSlapdown(base.piece);
  const front = start.rollers[0]!;
  const squeeze = Math.min(base.piece.squeezeIn, tall * 0.4);
  const dy = tall - squeeze - (front.y - front.r);

  const layout = (extra: number, kickerY: number | null, frontOut: number): SlapdownConfig => {
    const up = dy + extra;
    const rollers = start.rollers.map((r) => {
      if (r.spin === "over") return { ...r, y: round2(clamp(kickerY ?? r.y, r.r + 0.1, 30)) };
      return { ...r, x: round2(r.x + (r.id === "F" ? frontOut : 0)), y: round2(clamp(r.y + up, r.r + 0.25, 45)) };
    });
    const pivot = { x: start.arm.pivot.x, y: round2(clamp(start.arm.pivot.y + up, 2, 45)) };
    return { ...base, rollers, arm: { ...base.arm, pivot, deployDeg: start.arm.deployDeg, stowDeg: start.arm.stowDeg } };
  };

  const kicker = start.rollers.find((r) => r.spin === "over")!;
  const kickers = [null, round2((kicker.y * tall) / DEFAULT_PIECE.widthIn), 1, 4];
  for (const frontOut of [0, 3, 6]) {
    for (const kickerY of kickers) {
      for (const extra of [0, -0.5, 0.5, -1.25]) {
        const cfg = layout(extra, kickerY, frontOut);
        const robot = onRobot(cfg);
        if (slapdownGeometry(robot).bumper.gapIn < 0) continue;
        // a quick coarse run screens the layout, the normal one confirms it
        if (simulateSlapdown(robot, lie, { frames: false, maxTimeS: 2.2, baseDt: 7e-5 }).outcome.kind !== "got") continue;
        if (simulateSlapdown(robot, lie, { frames: false }).outcome.kind === "got") return { cfg, picked: true };
      }
    }
  }
  return { cfg: layout(0, null, 0), picked: false };
}
