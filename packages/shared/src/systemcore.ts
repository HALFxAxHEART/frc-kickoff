/**
 * Systemcore (2027 FRC control system): data and pure helpers for /systemcore.
 *
 * Source: FRC knowledge base chapter 25 (state on 2026-12-24). CAN load percentages for CTRE devices and the
 * 70 % / 90 % limits come from chapter 09 section 8.3. Keep the status of every statement when editing.
 */
import { z } from "zod";
import { CAN_ID_MAX } from "./strategy-math";

export const SC_CHECKED = "2026-12-24";
export const SC_KICKOFF = "Jan 9, 2027";

export type ScStatus = "confirmed" | "preview" | "unknown" | "unverified" | "advice";

export const SC_STATUS_LABEL: Record<ScStatus, string> = {
  confirmed: "Confirmed",
  preview: "FIRST preview",
  unknown: "Unknown",
  unverified: "Unverified",
  advice: "Advice",
};

export const SC_STATUS_MEANING: Record<ScStatus, string> = {
  confirmed: "Stated by FIRST, Limelight, WPILib or the vendor.",
  preview: "From FIRST's 2027 rule previews, which FIRST calls a rough draft.",
  unknown: "Not published yet. Wait for the game manual.",
  unverified: "A tester report or forum post that was not checked on a primary page.",
  advice: "Our suggestion or developer guidance, not a rule.",
};

export interface ScFact {
  status: ScStatus;
  text: string;
}

const fact = (status: ScStatus, text: string): ScFact => ({ status, text });

export const SC_LINKS = {
  wpilibRelease: "https://github.com/wpilibsuite/allwpilib/releases/tag/v2027.1-1.0-beta",
  osReleases: "https://github.com/LimelightVision/systemcore-os-public/releases/latest",
  dsReleases: "https://github.com/wpilibsuite/FirstDriverStation-Public/releases/latest",
  imaging: "https://docs.wpilib.org/en/latest/docs/zero-to-motion/imaging-your-systemcore.html",
  install: "https://docs.wpilib.org/en/latest/docs/zero-to-motion/wpilib-setup.html",
  importGuide: "https://docs.wpilib.org/en/latest/docs/software/vscode-overview/importing-last-years-robot-code.html",
  changelog: "https://docs.wpilib.org/en/latest/docs/yearly-overview/yearly-changelog.html",
  compatibility: "https://github.com/wpilibsuite/SystemcoreTesting#third-party-library-compatibility-by-wpilib-version",
  statusLights: "https://frcdocs.readthedocs.io/en/latest/docs/hardware/hardware-basics/status-lights-ref.html",
  canWiring: "https://frcdocs.readthedocs.io/en/latest/docs/hardware/hardware-basics/can-wiring-basics.html",
  step: "https://downloads.limelightvision.io/cad/SYSTEMCORE_SIMPLIFIED_STEP.step",
  preview1: "https://www.firstinspires.org/community-blog/2026-event-robot-rule-preview-for-2027-season-part-1",
  preview2: "https://www.firstinspires.org/community-blog/2026-event-robot-rule-preview-for-2027-season-part-2",
} as const;

// ---------------------------------------------------------------- Overview

export const SC_WHAT: ScFact[] = [
  fact("confirmed", "Systemcore is the FRC main robot controller from 2027. It was designed by Limelight Vision, runs WPILib, and replaces the roboRIO."),
  fact("confirmed", "Inside: a Raspberry Pi Compute Module 5 (runs Linux and your code) plus a small RP2350 chip that handles the real-time I/O, the display and the built-in IMU."),
  fact("confirmed", "It is the only legal main robot controller at official 2027 FRC events."),
];

export interface ScSpecRow {
  item: string;
  rio: string;
  core: string;
}

export const SC_SPECS: ScSpecRow[] = [
  { item: "Legal as main controller in 2027", rio: "No", core: "Yes, the only one" },
  { item: "Processor", rio: "2 cores, about 866 MHz (unverified), plus FPGA", core: "4 cores at 2.4 GHz plus RP2350" },
  { item: "RAM", rio: "512 MB", core: "4 GB (2 GB version later)" },
  { item: "Storage", rio: "Removable microSD", core: "16 GB built in, USB boot as a fallback" },
  { item: "Setup", rio: "roboRIO Imaging Tool, Windows only", core: "Web page at robot.local, any OS" },
  { item: "CAN", rio: "1 bus, classic 1 Mbps", core: "5 buses, classic by default, FD opt-in per bus" },
  { item: "Digital / PWM / analog", rio: "10 DIO, 10 PWM, 4 analog (5 V), 4 relay, MXP", core: "6 Smart I/O, 3.3 V, each configurable. No relay, no MXP" },
  { item: "Servo power", rio: "6 V on PWM pins", core: "None" },
  { item: "I²C", rio: "1 onboard plus MXP", core: "2, Qwiic pin order" },
  { item: "SPI", rio: "Yes", core: "No" },
  { item: "USB host ports", rio: "2 × USB 2.0", core: "4 × USB 3.0 (2 A total)" },
  { item: "Ethernet", rio: "10/100", core: "Gigabit" },
  { item: "Wi-Fi", rio: "None", core: "2.4/5 GHz access point for setup and practice" },
  { item: "IMU", rio: "Accelerometer", core: "Gyro and accelerometer with fused yaw" },
  { item: "Display", rio: "LEDs only", core: "OLED screen plus 3 LEDs" },
  { item: "Vision on the controller", rio: "Not practical", core: "Built-in Limelight pipelines, up to 4 USB cameras" },
  { item: "Input voltage", rio: "7 to 16 V", core: "5 to 26 V" },
  { item: "Brownout default", rio: "6.75 V", core: "6.75 V, recovers above 7.5 V" },
  { item: "Power connector", rio: "Weidmuller push-in", core: "Molex Micro-Fit+ (cable in the box)" },
  { item: "Signal connectors", rio: "0.1 in headers, Weidmuller CAN", core: "Keyed, latching Molex SL" },
  { item: "Driver Station", rio: "NI Driver Station (Windows)", core: "FIRST Driver Station (Windows, macOS, Linux)" },
  { item: "Price", rio: "$399 (AndyMark, 2026-11-23)", core: "$550 (4 GB), $450 (2 GB, later)" },
];

/** Five lines for a Java, AdvantageKit, CTRE swerve team coming from a roboRIO 2. */
export const SC_FOR_US: ScFact[] = [
  fact("confirmed", "Code must be re-imported: new package names, Java 25, mode methods are now Start/End, and the field origin moved to the centre."),
  fact("confirmed", "Five CAN buses instead of one. Every Phoenix 6 device needs a CANBus object that names its port."),
  fact("confirmed", "Sensors run on 3.3 V and there are only six Smart I/O ports. No relay, SPI or servo power."),
  fact("confirmed", "New connectors everywhere: Molex SL with gold terminals for CAN and sensors, Micro-Fit+ for power."),
  fact("confirmed", "Some libraries are not ready yet: PathPlanner, Choreo and PhotonLib have no beta release."),
];

export const SC_KIT: ScFact[] = [
  fact("confirmed", "Every team gets one 4 GB Systemcore in the season box, with its power cables."),
  fact("confirmed", "Two power cables are in the Systemcore box: Micro-Fit+ to bare leads (FRC) and Micro-Fit+ to XT30 (FTC). No USB-C cable and no CAN cable."),
  fact("confirmed", "The Black (KitBot) Tote has the cables needed to wire the KitBot (including RSL and CAN adapter cables) and parts to make Molex SL cables. No crimper."),
  fact("unknown", "Whether crimpers, spare power cables or control parts show up in FIRST Choice."),
];

export interface ScPriceRow {
  seller: string;
  item: string;
  price: string;
  stock: string;
}

export const SC_PRICES: ScPriceRow[] = [
  { seller: "FIRST Storefront", item: "4 GB Systemcore", price: "$550", stock: "On sale, one per team, ships in order received as stock arrives" },
  { seller: "FIRST Storefront", item: "2 GB Systemcore", price: "$450", stock: "Not on sale until 2027" },
  { seller: "AndyMark", item: "Limelight Systemcore", price: "$450 to $550", stock: "Sold out (read from a search results page)" },
  { seller: "REV Robotics", item: "REV-11-8020 Micro-Fit+ power and CAN cable, 6 in", price: "$6.00", stock: "Out of stock. Tape off the CAN pair if used for power" },
];

export const SC_RULES: ScFact[] = [
  fact("confirmed", "Systemcore is the only legal main robot controller in 2027. A roboRIO is not legal as the main controller."),
  fact("confirmed", "The NI Driver Station cannot talk to the current Systemcore software. The FIRST Driver Station is the only one."),
  fact("confirmed", "VH-109 V1 and V1.5 radios continue to be supported at official events outside China."),
  fact("preview", "Maximum 18 motors."),
  fact("preview", "A CANivore is legal in 2027 to add CAN buses. From 2028 all buses must start at Systemcore (a CANivore can stay as a device)."),
  fact("preview", "Original Talon, Talon SR and Victor SP controllers are removed."),
  fact("preview", "Relays are removed as power regulating devices."),
  fact("preview", "Systemcore does not power servos. Listed servo power options: REV Servo Hub, REV Servo Power Module, goBILDA 6 V Servo Power Injector, Studica Servo Power Block."),
  fact("preview", "Off-the-shelf connectors are required on all circuits other than signal-level or custom circuits."),
  fact("unknown", "Which power distribution channel, fuse and wire gauge Systemcore must use."),
  fact("unknown", "Required minimum OS, WPILib, Driver Station and firmware versions."),
  fact("unknown", "Rules for Systemcore's built-in Wi-Fi at events, and for headset or phone devices such as QuestNav."),
  fact("unknown", "Whether CTRE's experimental CAN FD package is allowed at events."),
  fact("unknown", "Whether servos or fans count toward the 18 motors."),
];

// ---------------------------------------------------------------- Wiring

export const SC_POWER: ScFact[] = [
  fact("advice", "Plug the supplied bare-lead cable into the same power distribution spot the roboRIO used, matching colours. A WPILib developer says it is the same as the roboRIO (REV PDH: a non-switched fused channel, 20 to 22, with a 10 A fuse; CTRE PDP: the dedicated controller terminals)."),
  fact("unknown", "The 2027 rule that names the channel, fuse and wire gauge."),
  fact("confirmed", "Feed it battery voltage directly. Do not use a regulator; a VRM cannot supply enough."),
  fact("confirmed", "Input range 5 to 26 V, 6 W idle, 40 W maximum, protected against reversed polarity."),
  fact("confirmed", "Brownout: outputs turn off below 6.75 V and come back above 7.5 V. Blackout is around 4.5 V. Code can set 5 to 8 V with RobotController.setBrownoutVoltages(brownout, recovery)."),
  fact("confirmed", "The CAN pins in the power connector are the same bus as CAN S0. If your power cable also carries CAN, do not start a second chain at S0."),
  fact("unverified", "One tester measured about 0.5 A at 12 V idle and about 0.7 A peak while booting."),
];

export const SC_CONNECTORS: { use: string; part: string }[] = [
  { use: "Smart I/O", part: "Molex SL 3-pin, housing 50-57-9403" },
  { use: "I²C", part: "Molex SL 4-pin, housing 50-57-9404" },
  { use: "CAN and RSL", part: "Molex SL 2-pin, housing 50-57-9402" },
  { use: "SL terminals", part: "Gold, 16-02-1115" },
  { use: "Power", part: "Micro-Fit+ 206461-0400 (housing 2064610400, terminals 2064600032, 18 AWG)" },
];

export const SC_CONNECTOR_NOTES: ScFact[] = [
  fact("confirmed", "The ports are keyed. On CAN, yellow (CAN-H) goes in the housing position marked with the arrow. Old pigtails may need to be re-terminated."),
  fact("unverified", "Thick insulation on 22 AWG CAN wire can stop a terminal from seating. 20 AWG does not fit Molex SL. Tug-test every terminal."),
  fact("advice", "The Molex SL crimper does not crimp the Micro-Fit+ power terminals. Use the cables from the box."),
];

export const SC_IO_LIMITS: { item: string; value: string }[] = [
  { item: "Smart I/O ports", value: "6 (numbered 0 to 5): signal, 3.3 V, ground" },
  { item: "What a port can do", value: "Digital in or out, PWM out, duty cycle in, analog in (0 to 3.3 V), quadrature, addressable LEDs" },
  { item: "Logic level", value: "High above 2.0 V, low below 0.8 V" },
  { item: "Signal pin tolerance", value: "24 V on inputs (alpha spec sheet)" },
  { item: "Signal drive", value: "10 mA maximum per pin" },
  { item: "3.3 V supply", value: "1 A total, shared by all Smart I/O and I²C ports. Overload turns it off until a power cycle" },
  { item: "Analog", value: "12-bit converter, about 9 bits effective" },
  { item: "Switches", value: "Pull-up: wire between signal and ground, reads high when open (same as roboRIO)" },
  { item: "I²C", value: "2 ports. SCL and SDA are swapped compared with roboRIO cables" },
  { item: "RSL", value: "2-pin port, 10 V, 100 mA maximum" },
  { item: "Addressable LEDs", value: "WS2812B only, up to 1024 LEDs total, power the strip from its own 5 V regulator" },
];

export const SC_MOUNTING: ScFact[] = [
  fact("confirmed", "Size 135.5 × 71.5 × 28.13 mm (5.3 × 2.8 × 1.1 in), 215 g (0.475 lb). From the alpha spec sheet."),
  fact("confirmed", "Four 4.5 mm holes on a 128 × 64 mm rectangle (5.04 × 2.52 in). This does not land on a 1/2 in grid, so plan a drilled plate or printed adapter."),
  fact("confirmed", "The aluminium base is the heat sink. The dashboard says to keep it below 80 °C; it shuts down at a sustained 95 °C. Never run it inside the foam packaging."),
  fact("advice", "Mount it on metal (belly pan or tube). Keep the screen visible and the USB-C port and Config button reachable."),
  fact("unverified", "One unit idling on plywood read 56 to 57 °C. Testers only suggest a fan with two or more USB cameras."),
];

export type ScLed = "power" | "mode" | "status";

export interface ScLedState {
  led: ScLed;
  state: string;
  meaning: string;
}

export const SC_LEDS: ScLedState[] = [
  { led: "power", state: "Solid green", meaning: "Power is good." },
  { led: "power", state: "Off", meaning: "No power, or the power leads are reversed." },
  { led: "mode", state: "Solid", meaning: "Robot is on and disabled. The Mode light copies the RSL." },
  { led: "mode", state: "Blinking", meaning: "Robot is enabled. The Mode light copies the RSL." },
  { led: "mode", state: "Off", meaning: "Booting, or not powered." },
  { led: "status", state: "Off", meaning: "No faults." },
  { led: "status", state: "Solid red", meaning: "A hardware or display fault has not been cleared." },
  { led: "status", state: "Blinking red", meaning: "Brownout protection tripped (outputs off), or a CAN bus fault. Check CAN health on the screen." },
];

export const SC_LED_NAMES: Record<ScLed, string> = { power: "Power", mode: "Mode", status: "Status" };

// ---------------------------------------------------------------- Software

export const SC_VERSIONS: { piece: string; version: string; date: string; link: string }[] = [
  { piece: "Systemcore OS", version: "2027.1.0 (build 271)", date: "2026-12-16", link: SC_LINKS.osReleases },
  { piece: "WPILib", version: "v2027.1-1.0-beta", date: "2026-12-19", link: SC_LINKS.wpilibRelease },
  { piece: "FIRST Driver Station", version: "v2027.1.0-beta", date: "2026-12-19", link: SC_LINKS.dsReleases },
];

export const SC_VERSION_NOTES: ScFact[] = [
  fact("confirmed", "All three must share 2027.1. In 2027.1-1.0-beta, 2027.1 is the image compatibility, 1.0 is the WPILib version and beta is the stage."),
  fact("confirmed", "Alpha vendor libraries do not work with the beta, and every older project must be imported again."),
  fact("advice", "Do not go back to alpha 8. WPILib developers say downgrades were never tested."),
  fact("unknown", "The kickoff versions. Plan to install them on kickoff day; do not plan to compete on the beta."),
];

export const SC_IMAGING: string[] = [
  "Download the .llupdate file from the OS releases page. Production units take the file with beta in its name. Only unlabeled alpha units take the alpha file.",
  "Connect with USB-C, or join the unit's own Wi-Fi.",
  "Open http://robot.local, go to Configure & Update (gear icon), scroll to OS Update, pick the file and press Flash Update. It takes a few minutes and reboots.",
  "Choose what to keep. Robot code and logs have separate tick boxes, and logs are not kept unless you tick them.",
];

export const SC_RECOVERY = "Bricked or very old unit: install Limelight Hardware Manager, hold the Config button while applying power with USB-C connected, then flash the full .zip image from the Flash OS tab.";

export const SC_ADDRESSES: { how: string; address: string }[] = [
  { how: "Name on any connection", address: "robot.local" },
  { how: "USB-C, Windows", address: "172.26.0.1" },
  { how: "USB-C, Mac or Linux", address: "172.27.0.1" },
  { how: "Systemcore's own Wi-Fi", address: "172.30.0.1" },
  { how: "Through the robot radio", address: "10.TE.AM.2" },
];

export const SC_INSTALL: ScFact[] = [
  fact("confirmed", "Computers: Windows 11 64-bit, macOS 15 or newer, or Ubuntu 26.04 (Debian 13 is also listed). Windows 10 may break."),
  fact("confirmed", "The installer is 2.3 to 2.7 GB and brings its own VS Code, Java 25, Gradle and tools, in a folder for that year."),
  fact("confirmed", "Phoenix needs Phoenix Tuner X Preview. The Tuner X in the Microsoft Store is still the 2026 one."),
  fact("confirmed", "Update VH-109 radios to firmware 2.0.x so Systemcore gets its 10.TE.AM.2 address."),
  fact("confirmed", "Order of work: FIRST Driver Station, WPILib, vendor libraries, image Systemcore, radio firmware, import the project, fix the code."),
];

export const SC_IMPORT: string[] = [
  "Open last year's project in 2027 VS Code and accept the import prompt, or run WPILib: Import a WPILib Gradle project.",
  "The importer copies the project to a new folder, rewrites package names and regenerates the Gradle files. Redo any custom build.gradle edits by hand.",
  "Pick Systemcore as the hardware platform. Do not put the project inside OneDrive.",
  "Projects from 2027 alpha 6 or older also need Main changed from Robot.class to Robot::new.",
  "Add vendor libraries again from the 2027.1-1 list. Regenerate swerve constants with the new generator instead of editing the old file.",
  "If the import fails, make a new 2027 project and copy the src folder in.",
];

export type ScArea = "WPILib" | "Phoenix 6" | "AdvantageKit";

export interface ScChange {
  area: ScArea;
  old: string;
  now: string;
  note?: string;
}

const w = (old: string, now: string, note?: string): ScChange => ({ area: "WPILib", old, now, note });
const p = (old: string, now: string, note?: string): ScChange => ({ area: "Phoenix 6", old, now, note });
const a = (old: string, now: string, note?: string): ScChange => ({ area: "AdvantageKit", old, now, note });

export const SC_CHANGES: ScChange[] = [
  w("edu.wpi.first.*", "org.wpilib.*", "New sub-packages too."),
  w("2026 Java version", "Java 25", "C++ teams move to C++23."),
  w("robotInit()", "Use the Robot constructor"),
  w("autonomousInit(), teleopInit(), ...Init()", "autonomousStart(), teleopStart(), ...Start()", "Every mode method."),
  w("teleopExit(), ...Exit()", "teleopEnd(), ...End()"),
  w("simulationInit()", "simulationStart()"),
  w("Field origin in a corner", "Origin at field centre, +X toward blue", "Check every auto, pose reset and vision transform."),
  w("DriverStation class", "MatchState and RobotState", "Test mode is now called Utility."),
  w("SmartDashboard, Sendable, SendableChooser", "Telemetry, Tunables, Selectable", "2026 dashboards cannot show a Selectable chooser."),
  w("Timestamps in microseconds", "Raw integer timestamps are nanoseconds", "Changes without a compile error."),
  w("Rotation2d getters (unwrapped)", "Getters return wrapped angles", "Changes without a compile error."),
  w("Old constant names", "ALL_CAPS constants everywhere"),
  w("XboxController style face buttons", "Gamepad class; buttons named by direction", "Individual controller classes came back in alpha 7. Gamepads have a default deadband."),
  w("CAN device (id)", "CAN device with a CANPort (CANPort.CAN_S0 to CAN_S4)"),
  w("Encoder", "QuadratureEncoder"),
  w("Units (wpimath)", "UnitConversions"),
  w("MathUtil.clamp", "Math.clamp"),
  w("ChassisSpeeds naming", "Velocities naming"),
  w("Old trajectory API", "Rewritten trajectory API"),
  w("Relay, AnalogOutput, AnalogGyro, SPI, DMA, Counter, interrupts, Ultrasonic", "Removed", "The docs disagree about counters. Test before relying on them."),
  w("Servo", "Docs disagree: listed as removed, still documented", "Test before relying on it."),
  w("Shuffleboard, SmartDashboard app, PathWeaver, RobotBuilder", "Removed. Use Elastic and AdvantageScope"),
  w("RamseteCommand, PIDCommand, ProfiledPIDCommand, SwerveControllerCommand", "Removed", "Their subsystem forms are gone too."),
  w("Command.schedule()", "Deprecated"),
  w("RoboRioSim", "Renamed for Systemcore", "getCurrentDraw is split into motor current and supply current."),
  p("new TalonFX(id) or new TalonFX(id, \"name\")", "new TalonFX(id, new CANBus(CANPort.CAN_S2))", "Every device needs a CANBus. An empty string means can_s2."),
  p("set() and get()", "setThrottle() and getThrottle()"),
  p("setNeutralMode()", "configNeutralMode()"),
  p("disable()", "stopMotor()"),
  p("ApplyRobotSpeeds", "ApplyRobotVelocity"),
  p("SwerveDriveState.Speeds, ModuleStates", "SwerveDriveState.Velocity, ModuleVelocities"),
  p("SwerveDrivetrainConstants.CANBusName", "SwerveDrivetrainConstants.Network (takes a CANBus)"),
  p("Pigeon2Id, Pigeon2Configs, getPigeon2()", "PigeonId, PigeonConfigs, getPigeon()", "A PigeonType must be given."),
  p("ForwardPerspectiveValue.BlueAlliance", "RedAlliance", "setOperatorForwardDirection() takes an Alliance."),
  p("Utils.fpgaToCurrentTime(), currentTimeToFPGATime()", "Removed", "Phoenix and WPILib share one clock now."),
  p("Sendable devices", "TelemetryLoggable"),
  a("LoggedDashboardChooser, LoggedNetworkNumber/Boolean/String", "WPILib Selectable, Tunables, TunableDouble", "Logged and replayed automatically under TunableInputs/."),
  a("Power distribution logged automatically", "Turn on with Logger.enablePowerDistributionLogging(...)"),
  a("Logger.getTimestamp() (µs)", "Logger.getTimestampNanos() (ns)"),
  a("Logger.registerURCL(...)", "Removed. Vendor Log Capture embeds vendor logs"),
  a("new WPILOGWriter(path, openBehavior)", "Builder; writes compressed .wpilogxz by default", ".withNoCompression() for plain .wpilog."),
  a("SystemStats/CANBus/*", "SystemStats/Network/CAN<n>/*", "Many DriverStation keys are renamed too."),
];

export function scSearch<T>(rows: readonly T[], query: string, text: (row: T) => string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...rows];
  return rows.filter((row) => {
    const hay = text(row).toLowerCase();
    return words.every((word) => hay.includes(word));
  });
}

export type ScVendorState = "beta" | "alpha" | "none";

export const SC_VENDOR_LABEL: Record<ScVendorState, string> = { beta: "Ready for beta", alpha: "Alpha only", none: "Not released" };

export interface ScVendor {
  name: string;
  state: ScVendorState;
  version: string;
  note: string;
  ours?: boolean;
}

export const SC_VENDORS: ScVendor[] = [
  { name: "CTRE Phoenix 6", state: "beta", version: "27.0.0-beta-1", note: "Needs device firmware 27.0.x and Tuner X Preview. No roboRIO support.", ours: true },
  { name: "AdvantageKit", state: "beta", version: "v27.0.0-beta-1", note: "Skeleton template is out. The TalonFX swerve template was not published yet.", ours: true },
  { name: "Limelight", state: "beta", version: "Built into WPILib", note: "Replaces LimelightHelpers. Cameras need the Limelight OS 2027.0 beta.", ours: true },
  { name: "PathPlannerLib", state: "alpha", version: "2027.0.0-alpha-4.1", note: "Will not load in a beta project.", ours: true },
  { name: "ChoreoLib", state: "alpha", version: "2027.0.0-alpha-3", note: "Will not load in a beta project." },
  { name: "PhotonLib", state: "none", version: "Dev build only", note: "A developer says the dev build works with beta 1." },
  { name: "AdvantageScope", state: "beta", version: "v27.0.0-beta-2", note: "Also runs on the controller.", ours: true },
  { name: "Elastic", state: "beta", version: "2027 beta", note: "Bundled with WPILib and on the controller.", ours: true },
  { name: "CTRE Phoenix 5", state: "beta", version: "5.37.0-beta-1", note: "Also needs Phoenix 6." },
  { name: "REVLib", state: "beta", version: "2027.0.0-beta-1", note: "Read from REV's JSON file only; not announced yet." },
  { name: "ReduxLib", state: "beta", version: "2027.0.0-beta-1", note: "Default bus is can_s0." },
  { name: "Lumyn Labs", state: "beta", version: "2027.1.0-beta-1", note: "" },
  { name: "ThriftyLib", state: "alpha", version: "2027.0.0-alpha-7", note: "API was rewritten." },
  { name: "Grapple", state: "alpha", version: "27.0.0", note: "" },
  { name: "Studica (navX)", state: "alpha", version: "2027.0.0-alpha-1", note: "No MXP port exists on Systemcore." },
  { name: "YAGSL / YAMS", state: "alpha", version: "2026.11.24", note: "A newer release exists; its WPILib target was not checked." },
];

// ---------------------------------------------------------------- Checklist

export interface ScTask {
  id: string;
  text: string;
}

export interface ScTaskGroup {
  id: string;
  title: string;
  tasks: ScTask[];
}

const group = (id: string, title: string, texts: string[]): ScTaskGroup => ({ id, title, tasks: texts.map((text, i) => ({ id: `${id}-${i + 1}`, text })) });

/** Ticks are saved by task id (group + position), so add new tasks at the end of a group. */
export const SC_CHECKLIST: ScTaskGroup[] = [
  group("before", "Before kickoff", [
    "If the team wants a spare, order it from the FIRST Storefront ($550, one per team). This is the only time-critical purchase.",
    "Order Molex SL 2, 3 and 4-pin housings with gold terminals, a crimper or ready-made CAN jumpers, and 120 Ω terminators for the extra buses.",
    "On every programming and driver laptop: WPILib 2027.1-1.0-beta, FIRST Driver Station v2027.1.0-beta, Phoenix Tuner X Preview.",
    "When a unit arrives: mount it on metal, power it from a fused channel, open robot.local, check the OS release, flash 2027.1.0 if older, set team number and Wi-Fi password.",
    "Update VH-109 radios to firmware 2.0.1.",
    "Deploy a blank 2027 project and enable it from the new Driver Station. Learn the keys: Space is E-stop, Enter is disable.",
    "Import last year's code on a branch and get it running in simulation, even without PathPlanner.",
    "Update CTRE firmware to 27.0.x on bench devices. Buy 2027 licences if you use Pro features.",
    "Decide the CAN map and whether the CANivore stays for 2027 (keep it if you rely on CANivore odometry today).",
    "Check sensors: 3.3 V, I²C pin order, anything that used SPI, MXP, relay or servo power.",
    "Update Limelights to the 2027.0 beta on the practice robot only, then re-check camera poses (axes changed).",
    "Do not build anything that depends on an unpublished rule (power wiring, wireless, motor count details).",
  ]),
  group("week1", "Kickoff week", [
    "Read the robot rules and Team Update 00: Systemcore power circuit, required versions, CANivore wording, wireless, motor count, legal devices.",
    "Install the kickoff releases of WPILib, the OS image, the Driver Station and every vendor library.",
    "Label the kit Systemcore and the spare. Give the spare a different team number or keep it unpowered at events.",
    "Re-import the project if the kickoff WPILib asks. Add PathPlannerLib, ChoreoLib and PhotonLib when their builds exist.",
    "Look for crimpers and control parts in FIRST Choice.",
    "Wire the drive base with the final CAN map, run a brownout test with fresh and worn batteries, set current limits before changing the brownout threshold.",
    "Log from day one to a USB stick (FAT32 or exFAT) and pull the logs after every session.",
  ]),
  group("code", "Move our code", [
    "Install WPILib 2027.1-1.0-beta and let the importer make a new copy. Main should be RobotBase.startRobot(Robot::new).",
    "Replace vendor libraries: Phoenix 6 27.0.0-beta-1 and AdvantageKit 27.0.0-beta-1. Nothing for PathPlanner yet.",
    "Rename every Init method to Start and every Exit to End. Nothing in robotInit().",
    "Give every device and the swerve constants a CANBus object with a named port.",
    "Regenerate TunerConstants with Tuner X Preview and re-enter our numbers.",
    "Apply the Phoenix renames and remove Utils.fpgaToCurrentTime() from the odometry thread.",
    "Re-check field coordinates: pose reset, operator perspective, every vision measurement and every auto start pose.",
    "AdvantageKit: replace LoggedDashboardChooser and LoggedNetwork inputs, rename Logger.getTimestamp(), turn on power logging if wanted.",
    "Fix nanosecond timestamps, wrapped Rotation2d getters, ALL_CAPS constants, Math.clamp and UnitConversions.",
    "Test autos with simple commands until PathPlanner has a beta. Keep the path files.",
    "Update device firmware to 27.0.x with Tuner X Preview.",
    "Simulate first, then deploy to the real unit.",
  ]),
  group("wiring", "Move our wiring", [
    "Power with the supplied bare-lead cable from the channel the roboRIO used, never through a regulator.",
    "One 2-pin Molex SL pigtail per CAN bus, yellow on the arrow. Decide the bus map before cutting wire.",
    "RSL on the 2-pin RSL port.",
    "Ethernet from Systemcore to the radio; radio firmware 2.0.x.",
    "Smart I/O sensors work on 3.3 V; switches go between signal and ground; move 5 V analog and MXP sensors to CAN devices or motor controller ports.",
    "Swap SCL and SDA on any roboRIO-style I²C cable.",
    "Mount on metal with the screen visible and USB-C and Config button reachable.",
  ]),
];

export const scStoredTicks = z.array(z.string());

export function scProgress(tasks: readonly ScTask[], done: ReadonlySet<string>): { done: number; total: number; pct: number } {
  const n = tasks.filter((t) => done.has(t.id)).length;
  return { done: n, total: tasks.length, pct: tasks.length ? Math.round((n / tasks.length) * 100) : 0 };
}

// ---------------------------------------------------------------- Problems

export interface ScProblem {
  symptom: string;
  fix: string;
  status: ScStatus;
}

const prob = (symptom: string, fix: string, status: ScStatus = "confirmed"): ScProblem => ({ symptom, fix, status });

export const SC_PROBLEMS: ScProblem[] = [
  prob("Real robot code will not build on the beta", "PathPlanner, Choreo, PhotonLib, Thrifty and YAGSL have no beta builds. Start from a blank project, then add CTRE, REV, Redux and AdvantageKit. Watch the compatibility table."),
  prob("Phoenix Tuner does not work with Systemcore", "The store version of Tuner X is 2026. Install Phoenix Tuner X Preview."),
  prob("Autos drive the wrong way after the update", "The field origin and +X direction changed. Work out every pose again."),
  prob("Dashboard shows no auto chooser", "A Selectable needs Elastic 2027 or AdvantageScope 27."),
  prob("CAN chain dead after moving to Systemcore, Status light blinking red", "Molex SL keying may differ from your old pigtails: yellow on the arrow position. Check CAN health on the screen.", "unverified"),
  prob("Whole CAN bus goes down after turning on CAN FD", "A CAN 2.0-only device (PDH, PCM, older parts) is on the FD bus. Keep those on their own classic bus."),
  prob("Followers behave differently from the leader", "Put leader and followers on the same bus.", "unverified"),
  prob("I²C sensor not found", "SCL and SDA are swapped compared with roboRIO cables."),
  prob("Sensor worked on a roboRIO but not on Smart I/O", "The supply is 3.3 V and analog range is 0 to 3.3 V. A REV touch sensor problem in Smart I/O is still open."),
  prob("Battery voltage reading looks wrong", "An input voltage accuracy issue is open. Compare with a meter and the PDH reading before trusting brownout margins.", "unverified"),
  prob("Dashboard or coprocessor does not connect at boot", "Restart the client. The issue is open.", "unverified"),
  prob("Deploy with full storage deleted the robot program", "Keep free space, log to USB, watch the storage figure in the dashboard top bar.", "unverified"),
  prob("Robot code does not start at boot after a debug deploy", "Always finish with a normal deploy.", "unverified"),
  prob("Project import fails", "Make a new 2027 project and copy the src folder.", "unverified"),
  prob("Controller is busy while idle with REV Hardware Client installed", "Uninstall or stop the package for matches.", "unverified"),
  prob("Nothing is logged to the USB stick", "Use FAT32 or exFAT with an MBR partition table, and plug it in before boot."),
  prob("Driver Station disables the robot at random (off the field system)", "Check radio placement, keep bandwidth under 7 Mbps, close background apps and update laptop Wi-Fi drivers."),
  prob("Mac cannot deploy", "Allow Local Network access for every copy of VS Code."),
  prob("Terminal tile is missing from the dashboard", "Hold the D key on the Home page, or use SSH."),
  prob("Radio gives Systemcore a random address (not 10.TE.AM.2)", "Update the VH-109 to firmware 2.0.x. An OpenMesh radio never assigns .2."),
  prob("Unit is hot on the bench", "Take it out of the packaging and mount it on metal. Keep it under 80 °C.", "unverified"),
  prob("Molex SL terminals back out", "Insulation is too thick. Use thin-wall 22 AWG, TPA housings or ready-made jumpers, and tug-test.", "unverified"),
  prob("LED strip flickers", "The data signal is 3.3 V. Add a level shifter."),
  prob("LabVIEW files in the WPILib beta are old (alpha 8)", "Wait for the next release or install NI's add-ons by hand."),
  prob("Documentation still shows a roboRIO", "Some FRC Docs wiring pages are not updated yet. Trust the Systemcore-specific pages."),
];

// ---------------------------------------------------------------- CAN planner

export const SC_NATIVE_BUSES = ["S0", "S1", "S2", "S3", "S4"] as const;
export type ScNativeBus = (typeof SC_NATIVE_BUSES)[number];
export const SC_BUSES = [...SC_NATIVE_BUSES, "canivore"] as const;
export type ScBus = (typeof SC_BUSES)[number];

export const scBusName = (bus: ScBus): string => (bus === "canivore" ? "CANivore" : `can_s${bus.slice(1)}`);

/** Buses that share one internal SPI link to the processor. */
export const SC_SPI_PARTNER: Record<ScNativeBus, ScNativeBus | null> = { S0: "S1", S1: "S0", S2: null, S3: "S4", S4: "S3" };

export const SC_MODES = ["classic", "fd5", "ctrefd"] as const;
export type ScBusMode = (typeof SC_MODES)[number];
export const SC_MODE_LABEL: Record<ScBusMode, string> = { classic: "Classic 1 Mbps (default)", fd5: "WPILib CAN FD 5 Mbps", ctrefd: "CTRE CAN FD (experimental)" };

export const SC_LOAD_WARN = 70;
export const SC_LOAD_MAX = 90;
export const SC_MOTOR_LIMIT = 18;

type Vendor = "ctre" | "classicOnly" | "other";

interface DeviceSpec {
  label: string;
  vendor: Vendor;
  motor?: boolean;
  /** CTRE's published Phoenix 6 default bus use, percent. */
  ctre?: { classic: number; fd: number };
  /** Frames per second used when no rate is typed (devices without a published percentage). */
  fps?: number;
  fpsSource?: "rev-default" | "placeholder";
}

export const SC_DEVICES = {
  talonfx: { label: "Talon FX (Kraken, Falcon)", vendor: "ctre", motor: true, ctre: { classic: 4.1, fd: 1.8 } },
  talonfxs: { label: "Talon FXS", vendor: "ctre", motor: true, ctre: { classic: 4.2, fd: 1.8 } },
  cancoder: { label: "CANcoder", vendor: "ctre", ctre: { classic: 1.7, fd: 0.9 } },
  pigeon2: { label: "Pigeon 2", vendor: "ctre", ctre: { classic: 3.1, fd: 1.3 } },
  candi: { label: "CANdi", vendor: "ctre", ctre: { classic: 2.5, fd: 1.1 } },
  canrange: { label: "CANrange", vendor: "ctre", ctre: { classic: 2, fd: 1 } },
  candle: { label: "CANdle (LED traffic extra)", vendor: "ctre", ctre: { classic: 0.4, fd: 0.2 } },
  spark: { label: "REV SPARK MAX / Flex", vendor: "classicOnly", motor: true, fps: 200, fpsSource: "rev-default" },
  pdh: { label: "REV PDH", vendor: "classicOnly", fps: 100, fpsSource: "placeholder" },
  pdp: { label: "CTRE PDP", vendor: "classicOnly", fps: 100, fpsSource: "placeholder" },
  ph: { label: "Pneumatic Hub / PCM", vendor: "classicOnly", fps: 100, fpsSource: "placeholder" },
  redux: { label: "Redux sensor", vendor: "classicOnly", fps: 100, fpsSource: "placeholder" },
  other: { label: "Other CAN device", vendor: "other", fps: 100, fpsSource: "placeholder" },
} as const satisfies Record<string, DeviceSpec>;

export type ScDeviceType = keyof typeof SC_DEVICES;
export const SC_DEVICE_TYPES = Object.keys(SC_DEVICES) as [ScDeviceType, ...ScDeviceType[]];

export const scDevice = (type: ScDeviceType): DeviceSpec => SC_DEVICES[type];

const deviceSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().max(80),
  type: z.enum(SC_DEVICE_TYPES),
  canId: z.number().int().min(0).max(255),
  bus: z.enum(SC_BUSES),
  /** Typed frames per second; null uses the built-in figure. */
  fps: z.number().min(0).max(100000).nullable(),
  /** id of the leader this motor controller follows. */
  follows: z.string().max(40).nullable(),
});

const modeSchema = z.enum(SC_MODES);

export const scPlanSchema = z.object({
  modes: z.object({ S0: modeSchema, S1: modeSchema, S2: modeSchema, S3: modeSchema, S4: modeSchema }),
  devices: z.array(deviceSchema).max(100),
});

export type ScDevice = z.infer<typeof deviceSchema>;
export type ScPlan = z.infer<typeof scPlanSchema>;

/**
 * Bits on the wire for a classic CAN frame with a 29-bit ID (FRC uses these), worst-case bit stuffing included.
 * 67 fixed bits (with the 3-bit gap after the frame) + data, plus one stuff bit per 4 bits of the 54 + data that can be stuffed.
 * 8 data bytes: 131 + 29 = 160 bits.
 */
export function scClassicFrameBits(bytes = 8): number {
  return 67 + 8 * bytes + Math.floor((54 + 8 * bytes - 1) / 4);
}

/**
 * Time on the wire for a CAN FD frame (29-bit ID, up to 16 data bytes) with 1 Mbps arbitration and 5 Mbps data,
 * worst-case stuffing. 8 bytes: 56 bits at 1 Mbps + 114 bits at 5 Mbps = 78.8 µs.
 */
export function scFdFrameMicros(bytes = 8): number {
  const slow = 36 + Math.floor(35 / 4) + 12;
  const fast = 27 + 8 * bytes + Math.floor((5 + 8 * bytes) / 4) + 6;
  return slow + fast / 5;
}

/** Bus use in percent for a number of 8-byte frames each second. */
export function scFrameLoadPct(fps: number, fd: boolean): number {
  return (fps * (fd ? scFdFrameMicros() : scClassicFrameBits())) / 10000;
}

export type ScLoadBasis = "ctre" | "typed" | "rev-default" | "placeholder";

export const SC_BASIS_LABEL: Record<ScLoadBasis, string> = {
  ctre: "CTRE default figure",
  typed: "your rate",
  "rev-default": "REV default rates (community figure)",
  placeholder: "our placeholder rate",
};

export function scBusIsFd(plan: ScPlan, bus: ScBus): boolean {
  return bus === "canivore" || plan.modes[bus] !== "classic";
}

export function scDeviceLoad(device: ScDevice, fd: boolean): { pct: number; basis: ScLoadBasis } {
  const spec = scDevice(device.type);
  if (device.fps !== null) return { pct: scFrameLoadPct(device.fps, fd), basis: "typed" };
  if (spec.ctre) return { pct: fd ? spec.ctre.fd : spec.ctre.classic, basis: "ctre" };
  return { pct: scFrameLoadPct(spec.fps ?? 0, fd), basis: spec.fpsSource ?? "placeholder" };
}

export interface ScBusReport {
  bus: ScBus;
  devices: ScDevice[];
  pct: number;
  level: "ok" | "warn" | "error";
}

export function scBusReports(plan: ScPlan): ScBusReport[] {
  return SC_BUSES.map((bus) => {
    const devices = plan.devices.filter((d) => d.bus === bus);
    const fd = scBusIsFd(plan, bus);
    const pct = devices.reduce((sum, d) => sum + scDeviceLoad(d, fd).pct, 0);
    return { bus, devices, pct, level: pct > SC_LOAD_MAX ? "error" : pct > SC_LOAD_WARN ? "warn" : "ok" };
  });
}

export const scMotorCount = (plan: ScPlan): number => plan.devices.filter((d) => scDevice(d.type).motor).length;

export interface ScIssue {
  level: "error" | "warn";
  message: string;
  devices: string[];
}

const label = (d: ScDevice): string => d.name.trim() || `${scDevice(d.type).label} ${d.canId}`;

export function scPlanIssues(plan: ScPlan): ScIssue[] {
  const out: ScIssue[] = [];
  const add = (level: ScIssue["level"], message: string, devices: ScDevice[] = []) => out.push({ level, message, devices: devices.map((d) => d.id) });

  for (const report of scBusReports(plan)) {
    const { bus, devices } = report;
    const name = scBusName(bus);
    const mode = bus === "canivore" ? null : plan.modes[bus];
    if (mode === "ctrefd" && bus !== "S2") add("error", `${name}: CTRE's experimental CAN FD only works on can_s2.`);
    if (devices.length === 0) continue;

    if (report.level === "error") add("error", `${name}: about ${report.pct.toFixed(0)} % load, over CTRE's ${SC_LOAD_MAX} % limit. Move devices to another bus.`);
    else if (report.level === "warn") add("warn", `${name}: about ${report.pct.toFixed(0)} % load. Above ${SC_LOAD_WARN} % frames start to drop.`);

    for (const d of devices) {
      if (d.canId > CAN_ID_MAX) add("error", `${label(d)}: CAN ID ${d.canId} is not allowed. IDs run from 0 to ${CAN_ID_MAX}.`, [d]);
    }

    if (scBusIsFd(plan, bus)) {
      const classic = devices.filter((d) => scDevice(d.type).vendor === "classicOnly");
      if (classic.length) add("error", `${name} runs CAN FD but ${classic.map(label).join(", ")} only speaks CAN 2.0. That takes the whole bus down.`, classic);
      const others = devices.filter((d) => scDevice(d.type).vendor === "other");
      if (others.length) add("warn", `${name} runs CAN FD. Check that ${others.map(label).join(", ")} can handle FD at this speed.`, others);
    }
    if (mode === "fd5") {
      const ctre = devices.filter((d) => scDevice(d.type).vendor === "ctre");
      if (ctre.length) add("error", `${name}: CTRE devices are not supported on the WPILib FD mode. Use classic, or CTRE CAN FD on can_s2.`, ctre);
    }
    if (mode === "ctrefd" && bus === "S2") add("warn", `${name}: CTRE CAN FD is experimental and needs CTRE's add-on package. Keep a CANivore ready.`);

    const byId = new Map<number, ScDevice[]>();
    for (const d of devices) byId.set(d.canId, [...(byId.get(d.canId) ?? []), d]);
    for (const [id, list] of byId) {
      if (list.length < 2) continue;
      if (new Set(list.map((d) => d.type)).size < list.length) add("error", `${name}: ID ${id} is used twice by the same device type (${list.map(label).join(", ")}).`, list);
      else add("warn", `${name}: ID ${id} is shared by ${list.map(label).join(", ")}. Different types may share, but unique numbers are easier.`, list);
    }
  }

  for (const d of plan.devices) {
    const leader = d.follows === null ? undefined : plan.devices.find((x) => x.id === d.follows);
    if (leader && leader.bus !== d.bus) add("warn", `${label(d)} follows ${label(leader)} on another bus. Keep followers on the leader's bus.`, [d, leader]);
  }

  const motors = scMotorCount(plan);
  if (motors > SC_MOTOR_LIMIT) add("warn", `${motors} CAN motor controllers. FIRST's rule preview allows ${SC_MOTOR_LIMIT} motors in total.`);

  return out.sort((x, y) => (x.level === y.level ? 0 : x.level === "error" ? -1 : 1));
}

const ALL_CLASSIC: ScPlan["modes"] = { S0: "classic", S1: "classic", S2: "classic", S3: "classic", S4: "classic" };

/** Chapter 25 section 8.3: swerve on can_s2 (or a CANivore), power distribution on can_s0, the rest free for mechanisms. */
export function scSwervePlan(swerveBus: "S2" | "canivore" = "S2"): ScPlan {
  const devices: ScDevice[] = [];
  const add = (name: string, type: ScDeviceType, canId: number, bus: ScBus) => devices.push({ id: `s${devices.length + 1}`, name, type, canId, bus, fps: null, follows: null });
  ["Front left", "Front right", "Back left", "Back right"].forEach((corner, i) => {
    add(`${corner} drive`, "talonfx", i * 2 + 1, swerveBus);
    add(`${corner} steer`, "talonfx", i * 2 + 2, swerveBus);
    add(`${corner} encoder`, "cancoder", i + 9, swerveBus);
  });
  add("Gyro", "pigeon2", 13, swerveBus);
  add("Power distribution", "pdh", 1, "S0");
  return { modes: { ...ALL_CLASSIC }, devices };
}

export const scEmptyPlan = (): ScPlan => ({ modes: { ...ALL_CLASSIC }, devices: [] });

/** Lowest ID from 1 not used by this device type on this bus. */
export function scNextId(plan: ScPlan, type: ScDeviceType, bus: ScBus): number {
  const used = new Set(plan.devices.filter((d) => d.type === type && d.bus === bus).map((d) => d.canId));
  let id = 1;
  while (used.has(id) && id < CAN_ID_MAX) id++;
  return id;
}

/** Read a saved plan; anything that does not match the schema is rejected (null). */
export function scParsePlan(raw: string): ScPlan | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  const parsed = scPlanSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
