import { useMemo } from "react";
import { MOTOR_SPECS, simulateDrivetrain, currentForPushForce, INCH_TO_M, LB_TO_KG, LB_TO_N } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { TraceChart } from "../TraceChart";
import { Assumptions, Notice, NumField, Stat } from "./parts";

const LIMIT_TEXT = {
  traction: "Traction. The wheels slip before the motors run out of current. More motor current will not make it launch harder.",
  current: "Current limit. The motors are held at their current limit, so a higher limit would launch harder (if the wheels can grip).",
  motor: "The motor curve. The motors are not at their limit; launch is as strong as the motor and gearing allow.",
} as const;

export function DrivetrainCalculator() {
  const [kind, setKind] = useSetupField<"swerve" | "tank">("kind", "swerve");
  const [motorId, setMotorId] = useSetupField("motorId", "kraken-x60");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 4);
  const [gearRatio, setGearRatio] = useSetupField("gearRatio", 6.75);
  const [wheelIn, setWheelIn] = useSetupField("wheelIn", 4);
  const [massLb, setMassLb] = useSetupField("massLb", 125);
  const [voltage, setVoltage] = useSetupField("voltage", 12);
  const [effPct, setEffPct] = useSetupField("effPct", 90);
  const [limitA, setLimitA] = useSetupField("limitA", 60);
  const [mu, setMu] = useSetupField("mu", 1.1);
  const [drivenPct, setDrivenPct] = useSetupField("drivenPct", 100);
  const [distanceFt, setDistanceFt] = useSetupField("distanceFt", 15);
  const [realSpeedPct, setRealSpeedPct] = useSetupField("realSpeedPct", 90);
  const [pushLbf, setPushLbf] = useSetupField("pushLbf", 100);

  const result = useMemo(
    () =>
      simulateDrivetrain({
        motorId,
        numMotors: Math.max(1, numMotors),
        gearRatio: Math.max(0.01, gearRatio),
        wheelDiameterM: Math.max(0.01, wheelIn) * INCH_TO_M,
        robotMassKg: Math.max(1, massLb) * LB_TO_KG,
        voltage: Math.max(1, voltage),
        efficiency: Math.min(1, Math.max(0.05, effPct / 100)),
        currentLimitA: Math.max(1, limitA),
        frictionCoeff: Math.max(0.01, mu),
        drivenWeightFraction: Math.min(1, Math.max(0.05, drivenPct / 100)),
        distanceM: Math.max(0, distanceFt) * 0.3048,
      }),
    [motorId, numMotors, gearRatio, wheelIn, massLb, voltage, effPct, limitA, mu, drivenPct, distanceFt],
  );

  const pushCurrent = currentForPushForce(motorId, Math.max(1, numMotors), Math.max(0.01, gearRatio), Math.max(0.01, wheelIn) * INCH_TO_M, Math.min(1, Math.max(0.05, effPct / 100)), pushLbf * LB_TO_N);
  const ftps = (mps: number) => mps / 0.3048;
  const speedTrace = useMemo(() => result.trace.map((p) => ({ tSeconds: p.tSeconds, position: ftps(p.velocity) })), [result.trace]);
  const freeFt = ftps(result.freeSpeedMPerSec);
  const realFt = freeFt * (realSpeedPct / 100);
  const ctlTrace = result.timeToDistanceS !== null;

  return (
    <div>
      <p className="lede">
        Top speed, how fast the robot gets across the field, how hard it can launch, and how much current each drive motor pulls. Works for swerve
        (use the module's drive ratio) and for tank (use the gearbox + chain ratio).
      </p>
      <div className="two-col">
        <div className="card">
          <div className="field-row">
            <div className="field">
              <label>Drivetrain</label>
              <select value={kind} onChange={(e) => setKind(e.target.value === "tank" ? "tank" : "swerve")}>
                <option value="swerve">Swerve</option>
                <option value="tank">Tank</option>
              </select>
            </div>
            <div className="field">
              <label>Drive motor</label>
              <select value={motorId} onChange={(e) => setMotorId(e.target.value)}>
                {MOTOR_SPECS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <NumField label={kind === "swerve" ? "Drive motors (total)" : "Drive motors (total, both sides)"} value={numMotors} onChange={setNumMotors} step={1} min={1} max={12} />
          </div>
          <div className="field-row">
            <NumField
              label={kind === "swerve" ? "Module drive ratio (motor turns per wheel turn)" : "Overall ratio (motor turns per wheel turn)"}
              value={gearRatio}
              onChange={setGearRatio}
              step={0.01}
              min={0.1}
              hint={kind === "swerve" ? "Type it from your module's spec sheet. There is no preset list because the vendor pages did not state the ratios in a form we could verify." : "Gearbox ratio times any chain or belt stage after it."}
            />
            <NumField label="Wheel diameter (in)" value={wheelIn} onChange={setWheelIn} step={0.05} min={1} hint="Use the real, worn diameter if you can measure it." />
            <NumField label="Robot weight with battery and bumpers (lb)" value={massLb} onChange={setMassLb} step={1} min={10} />
          </div>
          <div className="field-row">
            <NumField label="Battery voltage under load (V)" value={voltage} onChange={setVoltage} step={0.1} min={4} max={13} hint="A real robot sags to 10 to 12 V while driving." />
            <NumField label="Efficiency of the drive train (%)" value={effPct} onChange={setEffPct} step={1} min={20} max={100} />
            <NumField label="Current limit per motor (A)" value={limitA} onChange={setLimitA} step={1} min={5} />
          </div>
          <div className="field-row">
            <NumField label="Wheel-to-carpet friction (μ)" value={mu} onChange={setMu} step={0.05} min={0.1} hint="Depends on the wheel tread and the carpet. Test yours: tilt the robot on carpet until it slips." />
            <NumField label="Weight on driven wheels (%)" value={drivenPct} onChange={setDrivenPct} step={5} min={10} max={100} hint="100 if every wheel is driven." />
            <NumField label="Sprint distance (ft)" value={distanceFt} onChange={setDistanceFt} step={1} min={1} />
          </div>
          <div className="field-row">
            <NumField label="Real top speed as % of free speed" value={realSpeedPct} onChange={setRealSpeedPct} step={1} min={50} max={100} hint="Friction and voltage sag keep a real robot under free speed. 85 to 95 is common; measure yours." />
            <NumField label="Pushing force to check (lbf)" value={pushLbf} onChange={setPushLbf} step={5} min={0} />
          </div>
        </div>

        <div className="card">
          <h3>Result</h3>
          <div className="calc-stats">
            <Stat label="Free speed" value={`${freeFt.toFixed(1)} ft/s`} sub={`${result.freeSpeedMPerSec.toFixed(2)} m/s, no load`} />
            <Stat label="Real top speed (estimate)" value={`${realFt.toFixed(1)} ft/s`} tone="accent" />
            <Stat label={`Time to cross ${distanceFt} ft`} value={ctlTrace ? `${(result.timeToDistanceS as number).toFixed(2)} s` : "over 30 s"} tone="accent" sub={ctlTrace ? `${ftps(result.speedAtDistanceMPerSec as number).toFixed(1)} ft/s at the end` : undefined} />
            <Stat label="Time to 90% of free speed" value={result.timeTo90PctS === null ? "never" : `${result.timeTo90PctS.toFixed(2)} s`} />
            <Stat label="Launch acceleration" value={`${(result.launchAccelMPerSec2 / 9.80665).toFixed(2)} g`} sub={`${(result.launchAccelMPerSec2 / 0.3048).toFixed(1)} ft/s²`} />
            <Stat label="Current per motor at launch" value={`${result.launchCurrentPerMotorA.toFixed(0)} A`} sub={`${result.unlimitedLaunchCurrentPerMotorA.toFixed(0)} A if not limited`} />
            <Stat label="Traction limit (force)" value={`${(result.tractionLimitForceN / LB_TO_N).toFixed(0)} lbf`} />
            <Stat label="Current-limit force" value={`${(result.currentLimitedForceN / LB_TO_N).toFixed(0)} lbf`} />
            <Stat label={`Current per motor to push ${pushLbf} lbf`} value={`${pushCurrent.toFixed(0)} A`} tone={pushCurrent > limitA ? "bad" : undefined} sub={pushCurrent > limitA ? "over your current limit: it cannot push this hard" : undefined} />
          </div>
          <Notice tone={result.launchLimit === "traction" ? "warn" : "info"}>What limits your launch: {LIMIT_TEXT[result.launchLimit]}</Notice>
          {result.tractionLimitedTimeS > 0 && <p className="muted" style={{ fontSize: "0.82rem" }}>Wheels are traction-limited for the first {result.tractionLimitedTimeS.toFixed(2)} s.</p>}
        </div>
      </div>

      <h2>Speed over time</h2>
      <TraceChart trace={speedTrace} yLabel="Speed" yUnit="ft/s" targetValue={freeFt} />
      <Assumptions>
        <li>Straight-line drive from a standstill on flat carpet, full throttle. No turning, no defense.</li>
        <li>Motor numbers come from the shared motor list (WPILib figures). The motor is held at the current limit you enter, which acts like a stator limit.</li>
        <li>Force at the floor = motors × torque × ratio × efficiency ÷ wheel radius, then capped at μ × weight × share on driven wheels.</li>
        <li>No battery sag modeled here (you type the voltage). Use the battery tab for sag.</li>
        <li>Weight transfer while accelerating is ignored.</li>
      </Assumptions>
    </div>
  );
}
