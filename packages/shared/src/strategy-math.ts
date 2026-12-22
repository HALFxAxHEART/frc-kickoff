import type { BonusRankingPoint, GameBreakdown, RobotLimit, ScoringAction } from "./games/types";
import type { AutoRun, CanDeviceData, PathPoint, RobotAbility } from "./strategy";

// ---------------------------------------------------------------------------------------------
// Field map: path length and travel time
// ---------------------------------------------------------------------------------------------

export function pathLengthIn(points: PathPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/**
 * Seconds to drive `distanceIn` in a straight line, starting and ending at rest, with the same
 * acceleration and braking rate. Reaches top speed only if the distance is long enough
 * (needs at least v²/a inches); otherwise it speeds up and then brakes without cruising.
 */
export function moveSeconds(distanceIn: number, topSpeedFps: number, accelFps2: number): number {
  if (distanceIn <= 0) return 0;
  if (topSpeedFps <= 0 || accelFps2 <= 0) return Number.POSITIVE_INFINITY;
  const d = distanceIn / 12; // feet
  const rampDistance = (topSpeedFps * topSpeedFps) / accelFps2; // accelerate + brake, feet
  if (d >= rampDistance) return d / topSpeedFps + topSpeedFps / accelFps2;
  return 2 * Math.sqrt(d / accelFps2);
}

export interface PathStats {
  lengthIn: number;
  seconds: number;
  /** Seconds spent at full speed (0 if it never gets there). */
  cruised: boolean;
}

/** `stopAtPoints`: come to a stop at every tapped point. Otherwise the whole path is driven as one smooth move. */
export function pathStats(points: PathPoint[], topSpeedFps: number, accelFps2: number, stopAtPoints: boolean): PathStats {
  const lengthIn = pathLengthIn(points);
  if (points.length < 2) return { lengthIn: 0, seconds: 0, cruised: false };
  let seconds = 0;
  if (stopAtPoints) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (a && b) seconds += moveSeconds(Math.hypot(b.x - a.x, b.y - a.y), topSpeedFps, accelFps2);
    }
  } else {
    seconds = moveSeconds(lengthIn, topSpeedFps, accelFps2);
  }
  const cruised = lengthIn / 12 >= (topSpeedFps * topSpeedFps) / accelFps2;
  return { lengthIn, seconds, cruised };
}

// ---------------------------------------------------------------------------------------------
// Autos log
// ---------------------------------------------------------------------------------------------

export interface Reliability {
  runs: number;
  passes: number;
  /** null when there are no runs yet */
  pct: number | null;
  /** The last 5 runs only, so a fixed bug shows up. */
  recentPct: number | null;
}

export function autoReliability(runs: AutoRun[]): Reliability {
  const sorted = [...runs].sort((a, b) => a.date.localeCompare(b.date));
  const passes = sorted.filter((r) => r.result === "pass").length;
  const recent = sorted.slice(-5);
  const recentPasses = recent.filter((r) => r.result === "pass").length;
  return {
    runs: sorted.length,
    passes,
    pct: sorted.length ? (passes / sorted.length) * 100 : null,
    recentPct: recent.length ? (recentPasses / recent.length) * 100 : null,
  };
}

// ---------------------------------------------------------------------------------------------
// CAN / PDH map
// ---------------------------------------------------------------------------------------------

export const CAN_ID_MAX = 62;
/** REV PDH: channels 0–19 high current (breaker up to 40 A), 20–23 low current (breaker up to 20 A). */
export const PDH_CHANNELS = 24;
export const PDH_HIGH_CHANNEL_MAX = 19;
export const PDH_HIGH_BREAKER_MAX_A = 40;
export const PDH_LOW_BREAKER_MAX_A = 20;

export type MapWarningLevel = "error" | "warn";
export interface MapWarning {
  level: MapWarningLevel;
  /** Indexes into the device list the warning is about. */
  devices: number[];
  message: string;
}

const norm = (s: string): string => s.trim().toLowerCase();

export function canMapWarnings(devices: CanDeviceData[]): MapWarning[] {
  const out: MapWarning[] = [];
  const name = (d: CanDeviceData): string => d.device.trim() || "(unnamed device)";

  const byId = new Map<number, number[]>();
  devices.forEach((d, i) => {
    if (d.canId === null) return;
    if (d.canId < 0 || d.canId > CAN_ID_MAX || !Number.isInteger(d.canId)) {
      out.push({ level: "error", devices: [i], message: `${name(d)}: CAN ID ${d.canId} is not allowed. IDs run from 0 to ${CAN_ID_MAX}.` });
    }
    byId.set(d.canId, [...(byId.get(d.canId) ?? []), i]);
  });
  for (const [id, idx] of byId) {
    if (idx.length < 2) continue;
    const list = idx.map((i) => devices[i]).filter((d): d is CanDeviceData => d !== undefined);
    const sameType = new Set(list.map((d) => norm(d.type))).size < list.length;
    out.push({
      level: sameType ? "error" : "warn",
      devices: idx,
      message: sameType
        ? `CAN ID ${id} is used by ${list.map(name).join(" and ")}, and two of them are the same type. They will fight on the bus.`
        : `CAN ID ${id} is used by ${list.map(name).join(" and ")}. Different device types can share an ID, but it is easy to mix up. Give each its own number if you can.`,
    });
  }

  const byChannel = new Map<number, number[]>();
  devices.forEach((d, i) => {
    if (d.pdhChannel === null) return;
    if (!Number.isInteger(d.pdhChannel) || d.pdhChannel < 0 || d.pdhChannel >= PDH_CHANNELS) {
      out.push({ level: "error", devices: [i], message: `${name(d)}: PDH channel ${d.pdhChannel} does not exist. Channels run from 0 to ${PDH_CHANNELS - 1}.` });
      return;
    }
    byChannel.set(d.pdhChannel, [...(byChannel.get(d.pdhChannel) ?? []), i]);
    const high = d.pdhChannel <= PDH_HIGH_CHANNEL_MAX;
    const max = high ? PDH_HIGH_BREAKER_MAX_A : PDH_LOW_BREAKER_MAX_A;
    if (d.breaker !== null && d.breaker > max) {
      out.push({
        level: "error",
        devices: [i],
        message: `${name(d)}: a ${d.breaker} A breaker is too big for PDH channel ${d.pdhChannel}. ${high ? "High-current" : "Low-current"} channels take up to ${max} A.`,
      });
    }
  });
  for (const [ch, idx] of byChannel) {
    if (idx.length < 2) continue;
    const list = idx.map((i) => devices[i]).filter((d): d is CanDeviceData => d !== undefined);
    const rated = list.map((d) => d.breaker).filter((b): b is number => b !== null);
    const load = rated.length ? ` Their breakers add up to ${rated.reduce((a, b) => a + b, 0)} A on one channel.` : "";
    out.push({ level: "warn", devices: idx, message: `PDH channel ${ch} feeds ${list.map(name).join(" and ")}.${load} One wire per channel terminal: check that it is really split.` });
  }

  const missing = devices.filter((d) => d.device.trim() && d.canId === null && !/pdh|pdp|power/i.test(d.type) && /motor|controller|talon|spark|kraken|neo|falcon|cancoder|pigeon|candle|can/i.test(d.type));
  for (const d of missing) out.push({ level: "warn", devices: [devices.indexOf(d)], message: `${name(d)} has no CAN ID yet.` });
  return out;
}

/** Spreadsheets run text starting with = + - @ as a formula, so those get a leading apostrophe. */
function csvCell(value: string | number | null): string {
  if (value === null) return "";
  let s = String(value);
  if (/^[=+\-@\t\r]/.test(s) && typeof value === "string") s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function canMapCsv(devices: CanDeviceData[]): string {
  const rows = [["Device", "Type", "CAN ID", "PDH channel", "Breaker (A)", "Subsystem"]];
  for (const d of devices) rows.push([d.device, d.type, d.canId === null ? "" : String(d.canId), d.pdhChannel === null ? "" : String(d.pdhChannel), d.breaker === null ? "" : String(d.breaker), d.subsystem]);
  return rows.map((r) => r.map((c) => csvCell(c)).join(",")).join("\r\n") + "\r\n";
}

const JAVA_KEYWORDS = new Set(["abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default", "do", "double", "else", "enum", "extends", "final", "finally", "float", "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native", "new", "package", "private", "protected", "public", "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "void", "volatile", "while"]);

export function javaConstantName(text: string): string {
  let s = text.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  if (!s) s = "DEVICE";
  if (/^[0-9]/.test(s)) s = `_${s}`;
  return s;
}

export function javaClassName(text: string): string {
  const parts = text.trim().split(/[^A-Za-z0-9]+/).filter(Boolean);
  let s = parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
  if (!s) s = "Misc";
  if (/^[0-9]/.test(s)) s = `_${s}`;
  if (JAVA_KEYWORDS.has(s.toLowerCase())) s = `${s}_`;
  return s;
}

/** A `RobotMap.java` with one nested class per subsystem. Devices with no CAN ID / channel are skipped for that constant. */
export function canMapJava(devices: CanDeviceData[], packageName = "frc.robot"): string {
  const groups = new Map<string, CanDeviceData[]>();
  for (const d of devices) {
    const cls = javaClassName(d.subsystem || "Misc");
    groups.set(cls, [...(groups.get(cls) ?? []), d]);
  }
  const lines: string[] = [
    `package ${/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(packageName) ? packageName : "frc.robot"};`,
    "",
    "/** CAN IDs and PDH channels. Generated from the 5090 Kickoff site (/can-map). Edit the map there, not here. */",
    "public final class RobotMap {",
    "  private RobotMap() {}",
  ];
  for (const [cls, list] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    lines.push("", `  public static final class ${cls} {`, `    private ${cls}() {}`);
    const used = new Set<string>();
    const unique = (base: string): string => {
      let n = base;
      let k = 2;
      while (used.has(n)) n = `${base}_${k++}`;
      used.add(n);
      return n;
    };
    for (const d of list) {
      const base = javaConstantName(d.device);
      if (d.canId !== null && Number.isInteger(d.canId)) lines.push(`    public static final int ${unique(`${base}_CAN_ID`)} = ${d.canId};`);
      if (d.pdhChannel !== null && Number.isInteger(d.pdhChannel)) lines.push(`    public static final int ${unique(`${base}_PDH_CHANNEL`)} = ${d.pdhChannel};`);
    }
    lines.push("  }");
  }
  lines.push("}", "");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------------
// Match score simulator
// ---------------------------------------------------------------------------------------------

export interface ActionTotals {
  autoCount: number;
  teleopCount: number;
  autoPoints: number;
  teleopPoints: number;
}

export interface BonusRpResult {
  id: string;
  label: string;
  value: number;
  threshold: number;
  /** value - threshold: below 0 means the alliance is expected to miss it. */
  margin: number;
  met: boolean;
  measure: BonusRankingPoint["measure"];
}

export interface AllianceResult {
  autoPoints: number;
  teleopPoints: number;
  total: number;
  actions: Record<string, ActionTotals>;
  bonus: BonusRpResult[];
  /** Of the bonus RPs expected to be met, the one with the thinnest margin (relative to its threshold): the first to slip on a bad match. */
  closest: BonusRpResult | null;
  /** Of the bonus RPs expected to be missed, the one nearest to being met. */
  nearestMiss: BonusRpResult | null;
}

export function autoSeconds(game: GameBreakdown): number {
  return game.phases.find((p) => p.id === "auto")?.durationSeconds ?? 0;
}

export function teleopSeconds(game: GameBreakdown): number {
  return Math.max(0, game.matchDurationSeconds - autoSeconds(game));
}

/** Pieces a robot scores in teleop for one action: either typed in directly, or worked out from a cycle time. */
export function teleopPieces(game: GameBreakdown, action: ScoringAction, mode: "pieces" | "cycle", value: number): number {
  if (!(value > 0)) return 0;
  if (mode === "pieces") return value;
  const window = action.activeSecondsTeleop ?? teleopSeconds(game);
  return Math.floor(window / value);
}

const clampPct = (n: number): number => Math.min(100, Math.max(0, n)) / 100;

/** Average match: every robot does exactly what is typed, scaled by its reliability. No dice rolled. */
export function simulateAlliance(game: GameBreakdown, robots: RobotAbility[], eventLevel: string): AllianceResult {
  const actions: Record<string, ActionTotals> = {};
  const row = (id: string): ActionTotals => (actions[id] ??= { autoCount: 0, teleopCount: 0, autoPoints: 0, teleopPoints: 0 });

  for (const action of game.scoringActions) {
    if (action.cycleable) {
      for (const robot of robots) {
        const r = clampPct(robot.reliabilityPct);
        const ability = robot.cycles[action.id];
        if (!ability) continue;
        const auto = Math.max(0, ability.auto) * r;
        const teleop = teleopPieces(game, action, ability.teleopMode, ability.teleop) * r;
        const t = row(action.id);
        t.autoCount += auto;
        t.teleopCount += teleop;
        t.autoPoints += auto * (action.pointsAuto ?? 0);
        t.teleopPoints += teleop * (action.pointsTeleop ?? 0);
      }
      continue;
    }
    // One-time tasks: auto (limited to maxRobotsAuto robots) and end game.
    const autoChances = robots.filter((rb) => rb.autoActions.includes(action.id)).map((rb) => clampPct(rb.reliabilityPct)).sort((a, b) => b - a);
    const counted = action.maxRobotsAuto !== undefined ? autoChances.slice(0, action.maxRobotsAuto) : autoChances;
    const autoCount = counted.reduce((a, b) => a + b, 0);
    const endCount = robots.filter((rb) => rb.endgame === action.id).reduce((a, rb) => a + clampPct(rb.reliabilityPct), 0);
    if (autoCount > 0 || endCount > 0) {
      const t = row(action.id);
      t.autoCount += autoCount;
      t.teleopCount += endCount;
      t.autoPoints += autoCount * (action.pointsAuto ?? 0);
      t.teleopPoints += endCount * (action.pointsTeleop ?? 0);
    }
  }

  let autoPoints = 0;
  let teleopPoints = 0;
  for (const t of Object.values(actions)) {
    autoPoints += t.autoPoints;
    teleopPoints += t.teleopPoints;
  }

  const bonus: BonusRpResult[] = [];
  for (const rp of game.bonusRankingPoints ?? []) {
    const threshold = rp.thresholds[eventLevel];
    if (threshold === undefined) continue;
    let value = 0;
    for (const id of rp.actionIds) {
      const t = actions[id];
      if (!t) continue;
      value += rp.measure === "count" ? t.autoCount + t.teleopCount : t.autoPoints + t.teleopPoints;
    }
    bonus.push({ id: rp.id, label: rp.label, value, threshold, margin: value - threshold, met: value >= threshold, measure: rp.measure });
  }
  let closest: BonusRpResult | null = null;
  let nearestMiss: BonusRpResult | null = null;
  for (const b of bonus) {
    if (b.met) {
      if (closest === null || b.value / b.threshold < closest.value / closest.threshold) closest = b;
    } else if (nearestMiss === null || b.value / b.threshold > nearestMiss.value / nearestMiss.threshold) {
      nearestMiss = b;
    }
  }

  return { autoPoints, teleopPoints, total: autoPoints + teleopPoints, actions, bonus, closest, nearestMiss };
}

export interface RankingPointsResult {
  win: number;
  bonus: number;
  total: number;
}

/** Win = 3, tie = 1 (from the game's ranking point rules), plus one for every bonus RP expected to be met. */
export function rankingPointsEarned(game: GameBreakdown, mine: AllianceResult, opponentTotal: number): RankingPointsResult {
  const winPts = game.rankingPoints.find((r) => r.id === "win")?.points ?? 0;
  const tiePts = game.rankingPoints.find((r) => r.id === "tie")?.points ?? 0;
  const EPS = 1e-9;
  const win = mine.total > opponentTotal + EPS ? winPts : Math.abs(mine.total - opponentTotal) <= EPS ? tiePts : 0;
  const bonus = mine.bonus.filter((b) => b.met).reduce((sum) => sum + 1, 0);
  return { win, bonus, total: win + bonus };
}

// ---------------------------------------------------------------------------------------------
// Robot rules checker
// ---------------------------------------------------------------------------------------------

export type LimitStatus = "pass" | "over" | "empty";
export interface LimitResult {
  limit: RobotLimit;
  value: number | null;
  status: LimitStatus;
  /** Room left (max limits) or shortfall surplus (min limits), same unit. Negative = failing by that much. */
  margin: number | null;
}

export function checkLimit(limit: RobotLimit, value: number | null): LimitResult {
  if (value === null || !Number.isFinite(value)) return { limit, value: null, status: "empty", margin: null };
  const margin = limit.type === "max" ? limit.limit - value : value - limit.limit;
  return { limit, value, status: margin >= 0 ? "pass" : "over", margin };
}

export function rectPerimeterIn(lengthIn: number, widthIn: number): number {
  return 2 * (lengthIn + widthIn);
}
