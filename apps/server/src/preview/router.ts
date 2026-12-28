import { router, publicProcedure } from "../trpc/trpc";
import { env, type PreviewPiece } from "../config/env";
import { closedError, requirePreview } from "./gate";

export const previewRouter = router({
  /** The one check: with the right code it returns the piece (from PREVIEW_PIECE), otherwise it throws. */
  access: publicProcedure.query(({ ctx }): PreviewPiece => {
    ctx.resHeaders.set("cache-control", "no-store");
    requirePreview(ctx);
    if (!env.PREVIEW_PIECE) throw closedError();
    return env.PREVIEW_PIECE;
  }),
});
