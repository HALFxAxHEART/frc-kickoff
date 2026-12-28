/** Searches for a slap-down layout that suits the piece, off the main thread. */
import { fitSlapdown, liftSlapdown, type SlapdownConfig } from "@frckickoff/shared";

export interface FitJob {
  kind: "fit";
  /** as drawn at the default frame height */
  cfg: SlapdownConfig;
  lie: string;
  liftIn: number;
  bumpersMove: boolean;
}

export interface FitResult {
  cfg: SlapdownConfig;
  picked: boolean;
}

self.onmessage = (event: MessageEvent<FitJob>) => {
  const { cfg, lie, liftIn, bumpersMove } = event.data;
  self.postMessage(fitSlapdown(cfg, lie, (drawn) => liftSlapdown(drawn, liftIn, bumpersMove)) satisfies FitResult);
};
