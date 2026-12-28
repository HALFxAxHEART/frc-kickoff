/** Runs the forgiveness map and the range search off the main thread so the page stays responsive. */
import { flightMapCell, scoringRanges, type FlightInput, type FlightResultKind } from "@frckickoff/shared";

export interface MapJob {
  input: FlightInput;
  angles: number[];
  speeds: number[];
  spinFollows: boolean;
}

export interface RangeJob {
  range: FlightInput;
}

export interface MapRow {
  row: number;
  cells: FlightResultKind[];
}

export interface RangeDone {
  ranges: [number, number][];
}

self.onmessage = (event: MessageEvent<MapJob | RangeJob>) => {
  const job = event.data;
  if ("range" in job) {
    self.postMessage({ ranges: scoringRanges(job.range) } satisfies RangeDone);
    return;
  }
  job.speeds.forEach((speed, row) => {
    const cells = job.angles.map((angle) => flightMapCell(job.input, angle, speed, job.spinFollows));
    self.postMessage({ row, cells } satisfies MapRow);
  });
};
