/** The saved game piece, and reading setups saved when the labs only knew long balls. */
import { z } from "zod";
import { DEFAULT_PIECE, OWN_PIECE_ID, type GamePiece } from "@frckickoff/shared";

/** The old `ball` and `tune` fields. null in `tune` = use the estimate. */
const oldBall = z.object({ lengthIn: z.number().min(3).max(20), widthIn: z.number().min(3).max(16), weightLb: z.number().min(0.05).max(10) });
const oldTune = z.object({
  gripMu: z.number().min(0.05).max(3).nullable(),
  carpetMu: z.number().min(0).max(3).nullable(),
  stiffnessNPerM: z.number().min(500).max(200000).nullable(),
});

/** The piece an old setup was testing, with exactly its numbers (old round balls kept the football's grip estimates). */
export function pieceFromBall(ball: z.infer<typeof oldBall>, tune: z.infer<typeof oldTune>): GamePiece {
  const { lengthIn, widthIn, weightLb } = ball;
  const untouched = tune.gripMu === null && tune.carpetMu === null && tune.stiffnessNPerM === null;
  if (untouched && lengthIn === DEFAULT_PIECE.lengthIn && widthIn === DEFAULT_PIECE.widthIn && weightLb === DEFAULT_PIECE.weightLb) return DEFAULT_PIECE;
  const round = Math.abs(lengthIn - widthIn) < 0.005;
  return {
    ...DEFAULT_PIECE,
    id: OWN_PIECE_ID,
    name: round ? `Round ball, ${lengthIn} in` : "My own long ball",
    kind: round ? "ball" : "football",
    lengthIn,
    widthIn,
    heightIn: widthIn,
    weightLb,
    weightKnown: true,
    gripMu: tune.gripMu ?? DEFAULT_PIECE.gripMu,
    carpetMu: tune.carpetMu ?? DEFAULT_PIECE.carpetMu,
    stiffnessNPerM: tune.stiffnessNPerM ?? DEFAULT_PIECE.stiffnessNPerM,
    note: "From an older saved setup.",
  };
}

/** A lab schema that also accepts the old shape: `ball` and `tune` become `piece`, and `lie` is filled in. */
export function withOldPieces<T>(schema: z.ZodType<T>, oldLie: (lie: unknown) => string): z.ZodType<T> {
  return z.preprocess((raw) => {
    if (typeof raw !== "object" || raw === null || "piece" in raw) return raw;
    const old = z
      .looseObject({ ball: oldBall.default({ lengthIn: DEFAULT_PIECE.lengthIn, widthIn: DEFAULT_PIECE.widthIn, weightLb: DEFAULT_PIECE.weightLb }), tune: oldTune, lie: z.unknown().optional() })
      .safeParse(raw);
    // not an old setup either: let the real schema reject it
    if (!old.success) return raw;
    return { ...old.data, piece: pieceFromBall(old.data.ball, old.data.tune), lie: oldLie(old.data.lie) };
  }, schema);
}
