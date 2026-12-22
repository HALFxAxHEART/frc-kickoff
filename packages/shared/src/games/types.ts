/** A single segment of the match clock — auto, a teleop "shift", endgame, etc. */
export interface MatchPhase {
  id: string;
  label: string;
  durationSeconds: number;
  notes?: string;
}

/** A repeatable or one-time way to score, tagged to the mechanism types that produce it. */
export interface ScoringAction {
  id: string;
  label: string;
  description: string;
  pointsAuto?: number;
  pointsTeleop?: number;
  /** True for cycle-able actions (score a game piece repeatedly). False for one-time actions (climb). */
  cycleable: boolean;
  /** Mechanism library ids this action needs — drives the Mechanism Library's "relevant this year" tags. */
  mechanismTags: string[];
  /**
   * Match simulator: seconds of the match in which this action actually scores (e.g. FUEL only counts while
   * the alliance's HUB is active). Used to turn a cycle time into a number of pieces. Omit = whole period.
   */
  activeSecondsAuto?: number;
  activeSecondsTeleop?: number;
  /** Match simulator: at most this many robots on an alliance can score this action in auto. */
  maxRobotsAuto?: number;
}

/** A bonus ranking point the match simulator can check: a measured total on the alliance reaching a threshold. */
export interface BonusRankingPoint {
  /** Matches a RankingPointRule id. */
  id: string;
  label: string;
  /** What is added up: a count of pieces from these actions, or the points those actions earned. */
  measure: "count" | "points";
  actionIds: string[];
  /** Threshold per event level (ids come from GameBreakdown.eventLevels). */
  thresholds: Record<string, number>;
}

export interface EventLevel {
  id: string;
  label: string;
}

/** One limit the Robot Rules Checker tests. The manual rule number is always shown with the result. */
export interface RobotLimit {
  id: "perimeter" | "height" | "extension" | "weight" | "weightWithBumpers" | "bumperExtension" | "bumperZoneLow" | "bumperZoneHigh";
  label: string;
  /** "max": value must be at or under the limit. "min": at or over. */
  type: "max" | "min";
  limit: number;
  unit: "in" | "lb";
  rule: string;
  /** Page of the manual PDF where the rule text is. */
  page: number;
  /** One plain sentence about what is measured. */
  help: string;
}

/** A rectangle on the field drawing, in inches from the top-left corner of the welded perimeter. */
export interface FieldElement {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  tone: "hub" | "bump" | "trench" | "other";
  /** Where the number comes from, e.g. "FE-2026 sheet 3". */
  source: string;
}

export interface FieldMap {
  /** Inside the welded perimeter, along the long side. */
  lengthIn: number;
  widthIn: number;
  elements: FieldElement[];
  /** Plain list of what the drawing leaves out, shown under the map. */
  leftOut: string[];
  sourceNote: string;
}

export interface RankingPointRule {
  id: string;
  label: string;
  description: string;
  points: number;
}

export interface FieldZone {
  id: string;
  label: string;
  description: string;
}

export interface GameBreakdown {
  year: number;
  gameName: string;
  theme: string;
  summary: string;
  matchDurationSeconds: number;
  phases: MatchPhase[];
  fieldZones: FieldZone[];
  scoringActions: ScoringAction[];
  rankingPoints: RankingPointRule[];
  notableRules: string[];
  /** Bonus RPs the match simulator can check. Empty until the manual is out. */
  bonusRankingPoints?: BonusRankingPoint[];
  eventLevels?: EventLevel[];
  robotLimits?: RobotLimit[];
  fieldMap?: FieldMap;
  /** Where this data came from and how confident to be in it — always show this to Michel. */
  sourceNote: string;
}
