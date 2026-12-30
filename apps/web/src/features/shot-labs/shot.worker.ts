/** Solves a shot map off the main thread, one row at a time, so the page stays responsive. */
import { solveShotMap, type ShotMapInput, type ShotRow } from "@frckickoff/shared";

export interface ShotJob {
  input: ShotMapInput;
  distancesIn: number[];
}

export interface ShotJobRow {
  index: number;
  row: ShotRow;
}

self.onmessage = (event: MessageEvent<ShotJob>) => {
  solveShotMap(event.data.input, event.data.distancesIn, (row, index) => self.postMessage({ index, row } satisfies ShotJobRow));
};
