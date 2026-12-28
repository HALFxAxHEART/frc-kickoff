/** Runs the test sweeps off the main thread so the page stays responsive. */
import { simulateSlapdown, simulateStraightener, type BallLie, type SlapdownConfig, type StraightenerConfig } from "@frckickoff/shared";

export type SweepJob =
  | { kind: "slap"; cfg: SlapdownConfig; speeds: number[]; lies: BallLie[] }
  | { kind: "straight"; cfg: StraightenerConfig; angles: number[]; offsets: number[] };

export interface SweepCell {
  outcome: string;
  /** seconds to pick up, or degrees from the goal */
  value: number | null;
}

export interface SweepProgress {
  index: number;
  cell: SweepCell;
}

self.onmessage = (event: MessageEvent<SweepJob>) => {
  const job = event.data;
  let index = 0;
  const report = (cell: SweepCell) => self.postMessage({ index: index++, cell } satisfies SweepProgress);
  if (job.kind === "slap") {
    for (const lie of job.lies) {
      for (const speed of job.speeds) {
        const r = simulateSlapdown({ ...job.cfg, driveFtPerSec: speed }, lie, { frames: false });
        report({ outcome: r.outcome.kind, value: r.pickupTimeS });
      }
    }
  } else {
    for (const angle of job.angles) {
      for (const offset of job.offsets) {
        const r = simulateStraightener(job.cfg, angle, offset, { frames: false });
        report({ outcome: r.outcome, value: r.outcome === "through" ? r.errorDeg : null });
      }
    }
  }
};
