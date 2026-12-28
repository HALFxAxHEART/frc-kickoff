import { z } from "zod";
import {
  barContact,
  DEFAULT_FRAME_HEIGHT_IN,
  GAME_PIECE_PRESETS,
  ROLLER_SURFACES,
  type GamePieceSpec,
  type ArmAnalysis,
  type IntakeArmDrive,
  type IntakeBar,
  type IntakeLabConfig,
  type IntakeLinkage,
  type PieceOrientation,
  type RollerSurfaceSpec,
} from "@frckickoff/shared";

/** Everything the Intake Lab remembers between visits (saved in this browser only). */
export interface LabState {
  pieces: GamePieceSpec[];
  pieceId: string;
  pieceStartXIn: number;
  bars: IntakeBar[];
  driveSpeedFtPerSec: number;
  rollerMotorId: string;
  rollerOutput: number;
  bumper: { depthIn: number; bottomIn: number; topIn: number };
  surfaces: RollerSurfaceSpec[];
  linkage: IntakeLinkage;
  armDrive: IntakeArmDrive;
  /** how a tube-shaped piece lies on the carpet for the pickup test */
  orientation: PieceOrientation;
  /** underside of the frame above the carpet. Bars and joints are STORED as drawn at the default height: see liftedLab. */
  frameHeightIn: number;
  /** false = the bumpers keep their own height when the frame is raised */
  bumpersMove: boolean;
  /** the built-in football has been offered to this save (so deleting it sticks) */
  footballAdded: boolean;
}

const bar = (id: string, xIn: number, yIn: number, passes: IntakeBar["passes"]): IntakeBar => ({
  id,
  xIn,
  yIn,
  tubeOdIn: 2,
  tubeSurface: "poly-grip",
  wheelOdIn: 0,
  wheelSurface: "flex-wheel",
  ratio: 2,
  passes,
});

/** A layout that pulls a 2025 coral in at 2-15 ft/s (checked in the simulator), all 2 in polycarb tubes with grip tape. */
export const DEFAULT_BARS: IntakeBar[] = [
  bar("B1", 13, 5, "under"),
  bar("B2", 6.5, 1.6, "over"),
  bar("B3", 7.5, 11, "under"),
  bar("B4", 3.3, 7.2, "over"),
  bar("B5", -1, 11.5, "under"),
];

/** A buildable 4-bar for the default bars (found by searching layouts in the simulator): links 4-10 in,
 *  stows inside the frame, clears the bumper and the fixed roller B5, folds up when hit, stays 40+ degrees from toggle. */
export function defaultLinkage(): IntakeLinkage {
  return { a: { x: -6.8, y: 11.5 }, b: { x: -9.8, y: 14.5 }, c: { x: 3.1, y: 14.5 }, d: { x: -1.7, y: 18.7 }, stowedDriverDeg: 141.5, barsFixed: ["B5"] };
}

export function defaultArmDrive(): IntakeArmDrive {
  return { motorId: "kraken-x60", numMotors: 1, ratio: 45, statorLimitA: 60, efficiency: 0.85, plateMassLb: 5, barMassLb: 0.8, linkMassLb: 1 };
}

export function defaultLabState(): LabState {
  return {
    pieces: GAME_PIECE_PRESETS.map((p) => ({ ...p })),
    pieceId: "coral-2025",
    pieceStartXIn: 22,
    bars: DEFAULT_BARS.map((b) => ({ ...b })),
    driveSpeedFtPerSec: 8,
    rollerMotorId: "kraken-x60",
    rollerOutput: 0.8,
    bumper: { depthIn: 3.5, bottomIn: 1, topIn: 6 },
    surfaces: ROLLER_SURFACES.map((s) => ({ ...s })),
    linkage: defaultLinkage(),
    armDrive: defaultArmDrive(),
    orientation: "sideways",
    frameHeightIn: DEFAULT_FRAME_HEIGHT_IN,
    bumpersMove: false,
    footballAdded: true,
  };
}

export const MIN_FRAME_HEIGHT_IN = 0.25;
export const MAX_FRAME_HEIGHT_IN = 10;

const surfaceId = z.enum([
  "poly-bare",
  "poly-grip",
  "poly-silicone",
  "compliant-wheel",
  "flex-wheel",
  "star-flex-30a",
  "star-flex-45a",
  "star-flex-60a",
  "stealth-wheel",
]);
const pt = z.object({ x: z.number(), y: z.number() });
const labSchema = z.object({
  pieces: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        diameterIn: z.number(),
        weightLb: z.number(),
        shape: z.enum(["tube", "ball", "ellipsoid"]),
        stiffnessNPerM: z.number(),
        carpetMu: z.number(),
        lengthIn: z.number().optional(),
      }),
    )
    .min(1),
  pieceId: z.string(),
  pieceStartXIn: z.number(),
  bars: z.array(
    z.object({
      id: z.string(),
      xIn: z.number(),
      yIn: z.number(),
      tubeOdIn: z.number(),
      tubeSurface: surfaceId,
      wheelOdIn: z.number(),
      wheelSurface: surfaceId,
      ratio: z.number(),
      passes: z.enum(["under", "over"]),
    }),
  ),
  driveSpeedFtPerSec: z.number(),
  rollerMotorId: z.string(),
  rollerOutput: z.number(),
  bumper: z.object({ depthIn: z.number(), bottomIn: z.number(), topIn: z.number() }),
  surfaces: z.array(
    z.object({
      id: surfaceId,
      label: z.string(),
      kind: z.enum(["tube", "wheel"]),
      mu: z.number(),
      stiffnessNPerM: z.number(),
      note: z.string(),
    }),
  ),
  // added later: older saved setups don't have these, so they get the defaults
  linkage: z
    .object({
      a: pt,
      b: pt,
      c: pt,
      d: pt,
      stowedDriverDeg: z.number(),
      barsFixed: z.array(z.string()).optional(),
      // older saves listed the bars ON the arm instead (converted in loadLabState)
      barsOnArm: z.array(z.string()).optional(),
    })
    .optional(),
  armDrive: z
    .object({
      motorId: z.string(),
      numMotors: z.number(),
      ratio: z.number(),
      statorLimitA: z.number(),
      efficiency: z.number(),
      plateMassLb: z.number(),
      barMassLb: z.number(),
      linkMassLb: z.number(),
    })
    .optional()
    .transform((v) => v ?? defaultArmDrive()),
  orientation: z.enum(["sideways", "end-on", "standing"]).optional().transform((v) => v ?? "sideways"),
  frameHeightIn: z.number().min(MIN_FRAME_HEIGHT_IN).max(MAX_FRAME_HEIGHT_IN).optional().transform((v) => v ?? DEFAULT_FRAME_HEIGHT_IN),
  bumpersMove: z.boolean().optional().transform((v) => v ?? false),
  footballAdded: z.boolean().optional().transform((v) => v ?? false),
});

const STORAGE_KEY = "intake-lab-v1";

export function loadLabState(): LabState {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) return defaultLabState();
  try {
    const parsed = labSchema.safeParse(JSON.parse(raw));
    if (parsed.success) {
      const raw = parsed.data;
      // Linkage: older saves listed the bars ON the arm, so bars added later were left behind. Now every bar rides the arm
      // unless it's fixed to the robot; a bar counts as fixed only if it wasn't on the arm AND sits inside the frame (x <= 0).
      const savedLinkage = raw.linkage;
      const { barsOnArm, barsFixed, ...joints } = savedLinkage ?? { ...defaultLinkage(), barsOnArm: undefined };
      const linkage: IntakeLinkage = savedLinkage
        ? {
            ...joints,
            barsFixed: barsFixed ?? raw.bars.filter((b) => !(barsOnArm ?? []).includes(b.id) && b.xIn <= 0).map((b) => b.id),
          }
        : defaultLinkage();
      const data: LabState = { ...raw, linkage };
      // surfaces added after this setup was saved (e.g. WCP Star Flex) get their default numbers
      const missing = ROLLER_SURFACES.filter((d) => !data.surfaces.some((s) => s.id === d.id)).map((d) => ({ ...d }));
      // coral saved before tubes had a length gets its real length back
      const pieces = data.pieces.map((p) => (p.id === "coral-2025" && p.lengthIn === undefined ? { ...p, lengthIn: 11.875 } : p));
      // saves from before the football was built in get it added once
      const football = GAME_PIECE_PRESETS.find((p) => p.id === FOOTBALL_ID);
      if (!data.footballAdded && football && !pieces.some((p) => p.id === FOOTBALL_ID)) pieces.push({ ...football });
      const pieceId = data.pieceId === OLD_FOOTBALL_ID ? FOOTBALL_ID : data.pieceId;
      return { ...data, pieces, pieceId, footballAdded: true, surfaces: [...data.surfaces, ...missing] };
    }
    console.warn("Intake Lab: saved setup didn't match the current format, starting fresh", parsed.error);
  } catch (err) {
    console.warn("Intake Lab: couldn't read saved setup, starting fresh", err);
  }
  return defaultLabState();
}

export function saveLabState(state: LabState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

const FOOTBALL_ID = "football";
/** the id an earlier version used for the same ball */
const OLD_FOOTBALL_ID = "preview-ball";

export function activePiece(state: LabState): GamePieceSpec {
  return state.pieces.find((p) => p.id === state.pieceId) ?? state.pieces[0] ?? GAME_PIECE_PRESETS[0]!;
}

/** How far the robot is raised above the height the layout was drawn at. */
export const liftIn = (state: Pick<LabState, "frameHeightIn">): number => state.frameHeightIn - DEFAULT_FRAME_HEIGHT_IN;

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const raise = (p: { x: number; y: number }, by: number) => ({ x: p.x, y: round4(p.y + by) });

/**
 * The one place the frame height is applied: heights as they are on the real robot, for the simulator, the picture,
 * the number boxes and dragging. Edits are written back with the lift taken off again.
 */
export function liftedLab(state: LabState): LabState {
  const up = liftIn(state);
  if (up === 0) return state;
  const l = state.linkage;
  return {
    ...state,
    bars: state.bars.map((b) => ({ ...b, yIn: round4(b.yIn + up) })),
    linkage: { ...l, a: raise(l.a, up), b: raise(l.b, up), c: raise(l.c, up), d: raise(l.d, up) },
    bumper: state.bumpersMove ? { ...state.bumper, bottomIn: round4(state.bumper.bottomIn + up), topIn: round4(state.bumper.topIn + up) } : state.bumper,
  };
}

/** A change made in true heights, turned back into what is stored. */
export function storedBar(state: LabState, patch: Partial<IntakeBar>): Partial<IntakeBar> {
  return patch.yIn === undefined ? patch : { ...patch, yIn: round4(patch.yIn - liftIn(state)) };
}

export function storedLinkage(state: LabState, patch: Partial<IntakeLinkage>): Partial<IntakeLinkage> {
  const out = { ...patch };
  for (const key of ["a", "b", "c", "d"] as const) {
    const p = patch[key];
    if (p) out[key] = raise(p, -liftIn(state));
  }
  return out;
}

export function storedBumper(state: LabState, shown: LabState["bumper"]): LabState["bumper"] {
  const up = state.bumpersMove ? liftIn(state) : 0;
  return { depthIn: shown.depthIn, bottomIn: round4(shown.bottomIn - up), topIn: round4(shown.topIn - up) };
}

/** Highest point of the rollers, arm joints and bumper above the carpet, with the intake down and folded up. Plates are not modelled. */
export function intakeHeights(view: LabState, arm: ArmAnalysis): { downIn: number; foldedIn: number | null } {
  const top = (b: IntakeBar, y: number) => y + barContact(b, view.surfaces).radiusIn;
  const base = [view.bumper.topIn, view.frameHeightIn];
  const downIn = Math.max(...base, ...view.bars.map((b) => top(b, b.yIn)), view.linkage.c.y, view.linkage.d.y, view.linkage.a.y, view.linkage.b.y);
  const stowed = arm.feasible ? arm.samples[0]?.pose : undefined;
  if (!stowed?.feasible) return { downIn, foldedIn: null };
  const moved = view.bars.map((b) => top(b, stowed.bars.find((m) => m.id === b.id)?.y ?? b.yIn));
  return { downIn, foldedIn: Math.max(...base, ...moved, stowed.c.y, stowed.d.y, view.linkage.a.y, view.linkage.b.y) };
}

/** Pass the lifted state (see liftedLab). */
export function toConfig(state: LabState): IntakeLabConfig {
  return {
    piece: activePiece(state),
    pieceStartXIn: state.pieceStartXIn,
    bars: state.bars,
    driveSpeedFtPerSec: state.driveSpeedFtPerSec,
    rollerMotorId: state.rollerMotorId,
    rollerOutput: state.rollerOutput,
    bumper: state.bumper,
    surfaces: state.surfaces,
    orientation: state.orientation,
  };
}

/** Next unused bar name: B1, B2, ... */
export function nextBarId(bars: IntakeBar[]): string {
  for (let n = 1; ; n++) {
    const id = `B${n}`;
    if (!bars.some((b) => b.id === id)) return id;
  }
}

export const N_TO_LBF = 0.224809;
/** N/m -> lb per inch of squish */
export const NPM_TO_LB_PER_IN = 0.224809 * 0.0254;
