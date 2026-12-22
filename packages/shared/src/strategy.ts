/**
 * Season-strategy pages (/field, /match-sim, /spec, /robot-rules, /prototypes, /design-review, /can-map,
 * /controls, /autos, /software, /updates). Everything saved lives in one table, `strategy_items`, as a typed
 * JSON blob per `kind` inside a named workspace (same idea as the Kickoff Weekend board).
 */

export type Priority = "must" | "should" | "could";
export type SpecStatus = "notStarted" | "prototyped" | "proven";
export type Subteam = "design" | "strategy" | "drive" | "software";
export type PrototypeVerdict = "untested" | "works" | "needsChange" | "deadEnd";
export type ControllerId = "driver" | "operator";
export type SoftwareStage = "manual" | "limits" | "tuned" | "automated" | "driverTested";

export const SUBTEAMS: { id: Subteam; label: string }[] = [
  { id: "design", label: "Design" },
  { id: "strategy", label: "Strategy" },
  { id: "drive", label: "Drive team" },
  { id: "software", label: "Software" },
];

export const SOFTWARE_STAGES: { id: SoftwareStage; label: string }[] = [
  { id: "manual", label: "Moves under manual control" },
  { id: "limits", label: "Limits set" },
  { id: "tuned", label: "Closed loop tuned" },
  { id: "automated", label: "Automated" },
  { id: "driverTested", label: "Tested with the driver" },
];

export interface SpecData {
  kind: "spec";
  requirement: string;
  priority: Priority;
  target: number | null;
  unit: string;
  test: string;
  status: SpecStatus;
  owner: string;
}

export interface CanDeviceData {
  kind: "canDevice";
  device: string;
  type: string;
  canId: number | null;
  pdhChannel: number | null;
  /** Breaker or fuse size in amps. */
  breaker: number | null;
  subsystem: string;
}

/** Buttons on an Xbox-style controller (what the FRC driver station sees). */
export const BUTTONS = [
  { id: "lt", label: "Left trigger" },
  { id: "rt", label: "Right trigger" },
  { id: "lb", label: "Left bumper" },
  { id: "rb", label: "Right bumper" },
  { id: "y", label: "Y" },
  { id: "x", label: "X" },
  { id: "b", label: "B" },
  { id: "a", label: "A" },
  { id: "dup", label: "D-pad up" },
  { id: "ddown", label: "D-pad down" },
  { id: "dleft", label: "D-pad left" },
  { id: "dright", label: "D-pad right" },
  { id: "ls", label: "Left stick" },
  { id: "rs", label: "Right stick" },
  { id: "lsb", label: "Left stick press" },
  { id: "rsb", label: "Right stick press" },
  { id: "back", label: "Back" },
  { id: "start", label: "Start" },
] as const;
export type ButtonId = (typeof BUTTONS)[number]["id"];

export interface BindingData {
  kind: "binding";
  controller: ControllerId;
  button: ButtonId;
  action: string;
}

export interface AutoRun {
  date: string;
  result: "pass" | "fail";
  note: string;
}

export interface AutoRoutineData {
  kind: "auto";
  name: string;
  steps: string;
  expectedPoints: number | null;
  runs: AutoRun[];
}

export interface SoftwareSubsystemData {
  kind: "softwareSub";
  subsystem: string;
  done: SoftwareStage[];
  owner: string;
  note: string;
}

export interface PrototypeData {
  kind: "prototype";
  mechanism: string;
  question: string;
  testNumbers: string;
  verdict: PrototypeVerdict;
  learned: string;
  /** Photo ids (files on the server's data volume). Added and removed by the upload endpoints, not by update. */
  photos: string[];
}

export interface ReviewData {
  kind: "review";
  subsystem: string;
  /** Checklist item ids that are ticked. */
  checked: string[];
  signoff: string;
  /** yyyy-mm-dd, empty until signed. */
  signoffDate: string;
}

export interface UpdateData {
  kind: "update";
  number: string;
  date: string;
  link: string;
  summary: string;
  affects: Subteam[];
  readBy: Subteam[];
}

export interface PathPoint {
  x: number;
  y: number;
}

export interface FieldPathData {
  kind: "fieldPath";
  name: string;
  /** Inches, from the top-left of the field map. */
  points: PathPoint[];
  topSpeedFps: number;
  accelFps2: number;
  stopAtPoints: boolean;
}

export interface CycleAbility {
  auto: number;
  teleopMode: "pieces" | "cycle";
  /** pieces per match, or seconds per cycle */
  teleop: number;
}

export interface RobotAbility {
  name: string;
  reliabilityPct: number;
  /** Keyed by scoring action id (cycleable actions). */
  cycles: Record<string, CycleAbility>;
  /** Non-cycleable action ids this robot does in auto. */
  autoActions: string[];
  /** Non-cycleable action id for the end of the match, or "" for none. */
  endgame: string;
}

export interface AllianceData {
  kind: "alliance";
  name: string;
  robots: RobotAbility[];
}

export type StrategyItemData =
  | SpecData
  | CanDeviceData
  | BindingData
  | AutoRoutineData
  | SoftwareSubsystemData
  | PrototypeData
  | ReviewData
  | UpdateData
  | FieldPathData
  | AllianceData;

export type StrategyKind = StrategyItemData["kind"];

export const PHOTO_LIMITS = {
  maxPerPrototype: 8,
  maxUploadBytes: 12 * 1024 * 1024,
  /** longest side after the server resizes */
  maxSidePx: 1600,
} as const;

export function emptyRobot(name: string): RobotAbility {
  return { name, reliabilityPct: 90, cycles: {}, autoActions: [], endgame: "" };
}
