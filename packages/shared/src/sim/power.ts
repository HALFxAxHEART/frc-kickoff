import { getMotor } from "./motors";

export type PowerRow = {
  id: string;
  name: string;
  motorId: string;
  count: number;
  /** Current limit per motor in amps (stator). */
  limitA: number;
  /** How hard the motor works while it runs, as a percent of its limit. */
  loadPct: number;
  /** Share of the match (0-100) the mechanism is running. */
  dutyPct: number;
  /** Include in the worst-case "everything at once" peak. */
  atPeak: boolean;
};

export interface PowerInput {
  rows: PowerRow[];
  /** Always-on draw from roboRIO, radio, sensors, etc. in amps. */
  idleA: number;
  /** Battery open-circuit voltage when charged. */
  batteryOpenVolts: number;
  /** Battery internal resistance plus wiring and breaker resistance, in ohms. */
  circuitOhms: number;
  brownoutVolts: number;
  matchSeconds: number;
  batteryAh: number;
}

export type PowerStatus = "ok" | "caution" | "brownout";

export interface PowerRowResult {
  id: string;
  /** Worst-case current when running (A). */
  runningA: number;
  averageA: number;
  /** Over the stall current of the motor: the limit can never be reached. */
  limitAboveStall: boolean;
}

export interface PowerResult {
  rows: PowerRowResult[];
  averageA: number;
  peakA: number;
  voltsAtAverage: number;
  voltsAtPeak: number;
  status: PowerStatus;
  /** Amp-hours drawn over the match at the average current. */
  matchAh: number;
  matchPctOfBattery: number;
  /** Watt-hours: average amps x average battery voltage x time. */
  matchWh: number;
  /** Highest total current before the battery drops to the brownout voltage. */
  brownoutCurrentA: number;
}

export function sagVolts(openVolts: number, ohms: number, amps: number): number {
  return openVolts - amps * ohms;
}

export function powerResult(input: PowerInput): PowerResult {
  let avg = input.idleA;
  let peak = input.idleA;
  const rows: PowerRowResult[] = input.rows.map((r) => {
    const motor = getMotor(r.motorId);
    const running = r.count * r.limitA * (r.loadPct / 100);
    const average = running * (r.dutyPct / 100);
    avg += average;
    if (r.atPeak) peak += running;
    return { id: r.id, runningA: running, averageA: average, limitAboveStall: r.limitA > motor.stallCurrentA };
  });
  const vAvg = sagVolts(input.batteryOpenVolts, input.circuitOhms, avg);
  const vPeak = sagVolts(input.batteryOpenVolts, input.circuitOhms, peak);
  const caution = input.brownoutVolts + 1;
  const status: PowerStatus = vPeak <= input.brownoutVolts ? "brownout" : vPeak <= caution ? "caution" : "ok";
  const hours = input.matchSeconds / 3600;
  const ah = avg * hours;
  return {
    rows,
    averageA: avg,
    peakA: peak,
    voltsAtAverage: vAvg,
    voltsAtPeak: vPeak,
    status,
    matchAh: ah,
    matchPctOfBattery: (ah / input.batteryAh) * 100,
    matchWh: avg * ((input.batteryOpenVolts + vAvg) / 2) * hours,
    brownoutCurrentA: (input.batteryOpenVolts - input.brownoutVolts) / input.circuitOhms,
  };
}
