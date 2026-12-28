/** Runs the forgiveness map off the main thread so the page stays responsive. */
import { flightMapCell, type FlightInput, type FlightResultKind } from "@frckickoff/shared";

export interface MapJob {
  input: FlightInput;
  angles: number[];
  speeds: number[];
  spinFollows: boolean;
}

export interface MapRow {
  row: number;
  cells: FlightResultKind[];
}

self.onmessage = (event: MessageEvent<MapJob>) => {
  const job = event.data;
  job.speeds.forEach((speed, row) => {
    const cells = job.angles.map((angle) => flightMapCell(job.input, angle, speed, job.spinFollows));
    self.postMessage({ row, cells } satisfies MapRow);
  });
};
