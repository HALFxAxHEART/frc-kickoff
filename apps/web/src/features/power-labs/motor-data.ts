/** Weights from the team knowledge base chapter 20 section 1.2; 2027 notes from chapter 08 section 1.2 (FIRST's preview). */
export const MOTOR_EXTRA: Record<string, { weightLb?: string; preview?: string }> = {
  "kraken-x60": { weightLb: "1.20" },
  "kraken-x60-foc": { weightLb: "1.20" },
  "kraken-x44": { weightLb: "0.75" },
  "kraken-x44-foc": { weightLb: "0.75" },
  minion: { weightLb: "0.65" },
  "neo-2": { weightLb: "0.80" },
  neo: { weightLb: "0.94" },
  "neo-vortex": { weightLb: "0.99" },
  "neo-550": { weightLb: "0.31" },
  "falcon-500": { weightLb: "1.1 to 1.25" },
  "775pro": { weightLb: "0.80" },
  cim: { weightLb: "2.80" },
  "mini-cim": { weightLb: "2.16", preview: "leaves the named list; 20 A breaker only" },
  bag: { weightLb: "0.71", preview: "leaves the named list; 20 A breaker only" },
};

/** Worked examples from chapter 08 section 4, chapter 20 section 7 and chapter 05 section 7. */
export const JOB_PICKS: [string, string, string, string][] = [
  ["Swerve drive", "Kraken X60", "CTRE's example limits are 120 A stator and 70 A supply; wheels slip at about 90 A in the chapter's example.", "08 §4.6"],
  ["Elevator", "Two Kraken X60 class", "The second motor buys acceleration. Keep holding current under about 15 A per motor, or add constant-force springs.", "08 §4.2, 20 §3.5"],
  ["Arm or pivot", "One Kraken X60, 60:1 to 100:1", "Counterbalance with a gas spring if it holds over 15 to 20 A. Check the gearbox survives a hard stop.", "08 §4.3"],
  ["Flywheel shooter", "Kraken X60, FOC helps spin-up", "Run the loaded wheel at about 60 to 85 % of free speed so it can recover.", "08 §4.4, 20 §2.2"],
  ["Intake roller", "Kraken X44, about 2:1", "Limit to 30 to 40 A stator; intakes stall often. Some teams have overheated an X44 and swapped to an X60.", "08 §4.5, 20 §3.2"],
  ["Turret", "One Kraken X44, about 50:1", "What 2056 ran in 2026. The motor is rarely the limit.", "05 §7"],
  ["Climber winch", "Kraken X60, about 25:1, plus a ratchet", "Brake mode only lets it sink. Current-limit it.", "08 §4.7"],
  ["Small light roller", "NEO 550", "Limit to 20 to 30 A. At the default 80 A it burns out in about 2 s when stalled.", "08 §2.6"],
  ["Slow latch or deploy", "Window or snow-blower gearmotor", "Cheap brushed motor behind a 20 A breaker.", "08 §2.4"],
];
