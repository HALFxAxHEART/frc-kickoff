import { useMemo } from "react";
import { Link } from "react-router-dom";
import { flyPiece, scoringWindow, rpmForRimSpeed, type TrajectoryInput } from "@frckickoff/shared";
import { useSetupField } from "../setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "./parts";

const IN = 0.0254;
const FT = 0.3048;

export function TrajectoryCalculator() {
  const [speedFps, setSpeedFps] = useSetupField("speedFps", 22);
  const [angleDeg, setAngleDeg] = useSetupField("angleDeg", 60);
  const [releaseIn, setReleaseIn] = useSetupField("releaseIn", 22);
  const [distFt, setDistFt] = useSetupField("distFt", 10);
  const [targetIn, setTargetIn] = useSetupField("targetIn", 72);
  const [kind, setKind] = useSetupField<"horizontal" | "vertical">("kind", "horizontal");
  const [openingIn, setOpeningIn] = useSetupField("openingIn", 24);
  const [pieceIn, setPieceIn] = useSetupField("pieceIn", 6);
  const [dragOn, setDragOn] = useSetupField("dragOn", false);
  const [cd, setCd] = useSetupField("cd", 0.47);
  const [pieceLb, setPieceLb] = useSetupField("pieceLb", 0.5);
  const [wheelIn, setWheelIn] = useSetupField("wheelIn", 4);
  const [wheelKind, setWheelKind] = useSetupField<"one" | "two">("wheelKind", "one");

  const input: TrajectoryInput = {
    launchSpeedMPerSec: Math.max(0.1, speedFps) * FT,
    launchAngleDeg: angleDeg,
    releaseHeightM: releaseIn * IN,
    targetDistanceM: Math.max(0.1, distFt) * FT,
    targetHeightM: targetIn * IN,
    targetKind: kind,
    openingM: Math.max(0.1, openingIn) * IN,
    pieceDiameterM: Math.max(0.1, pieceIn) * IN,
    dragOn,
    dragCoeff: Math.max(0.01, cd),
    pieceMassKg: Math.max(0.01, pieceLb) * 0.45359237,
  };
  const key = JSON.stringify(input);
  const flight = useMemo(() => flyPiece(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const window_ = useMemo(() => scoringWindow(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const rimNeeded = input.launchSpeedMPerSec * (wheelKind === "one" ? 2 : 1);
  const rpm = rpmForRimSpeed(rimNeeded, Math.max(0.5, wheelIn) * IN);
  const miss = flight.missM;
  const missText = miss === null ? "never reaches it" : `${(Math.abs(miss) / IN).toFixed(1)} in ${kind === "vertical" ? (miss > 0 ? "too high" : "too low") : miss > 0 ? "too far" : "too short"}`;
  const goingUp = flight.crossing === null && kind === "horizontal";
  const fpsFmt = (v: number | null) => (v === null ? "none" : `${(v / FT).toFixed(1)}`);

  return (
    <div>
      <p className="lede">
        Where does a game piece go if you launch it at this speed and angle? Check it lands in the target, how steeply it comes in, and how much room for error you have.
        Drag is off by default (a plain parabola); turn it on to see how air resistance shortens the shot.
      </p>
      <div className="two-col">
        <div className="card">
          <div className="field-row">
            <NumField label="Launch speed (ft/s)" value={speedFps} onChange={setSpeedFps} step={0.5} min={1} />
            <NumField label="Launch angle (° above horizontal)" value={angleDeg} onChange={setAngleDeg} step={0.5} min={1} max={89} />
            <NumField label="Release height (in)" value={releaseIn} onChange={setReleaseIn} step={0.5} min={0} hint="Height of the piece when it leaves the shooter." />
          </div>
          <div className="field-row">
            <div className="field">
              <label>Target type</label>
              <select value={kind} onChange={(e) => setKind(e.target.value === "vertical" ? "vertical" : "horizontal")}>
                <option value="horizontal">Hoop (drops in)</option>
                <option value="vertical">Window (flies through)</option>
              </select>
            </div>
            <NumField label="Distance to target centre (ft)" value={distFt} onChange={setDistFt} step={0.25} min={0.5} hint="Horizontal, from the shooter exit to the middle of the opening." />
            <NumField label="Target centre height (in)" value={targetIn} onChange={setTargetIn} step={0.5} min={0} />
          </div>
          <div className="field-row">
            <NumField label={kind === "horizontal" ? "Hoop diameter (in)" : "Opening height (in)"} value={openingIn} onChange={setOpeningIn} step={0.5} min={1} />
            <NumField label="Game piece diameter (in)" value={pieceIn} onChange={setPieceIn} step={0.1} min={0.5} />
          </div>
          <p className="muted" style={{ fontSize: "0.78rem" }}>
            Type the real opening size and piece size from the game manual. The numbers filled in here are placeholders, not this year's field.
          </p>
          <div className="field-row">
            <div className="field">
              <label>
                <input type="checkbox" checked={dragOn} onChange={(e) => setDragOn(e.target.checked)} style={{ width: "auto", marginRight: 6 }} />
                Include air drag
              </label>
            </div>
            {dragOn && <NumField label="Drag coefficient" value={cd} onChange={setCd} step={0.01} min={0.05} hint="About 0.47 for a smooth ball. Foam and odd shapes differ: test." />}
            {dragOn && <NumField label="Piece weight (lb)" value={pieceLb} onChange={setPieceLb} step={0.05} min={0.05} />}
          </div>
        </div>

        <div className="card">
          <h3>Result</h3>
          <Notice tone={flight.scores ? "good" : "bad"}>{flight.scores ? "Scores. The piece fits through the opening." : `Misses: ${missText}.`}</Notice>
          <div className="calc-stats">
            <Stat label="Entry angle (below horizontal)" value={flight.crossing ? `${flight.crossing.entryAngleDeg.toFixed(1)}°` : "n/a"} sub={kind === "horizontal" ? "steeper is easier to drop in" : undefined} />
            <Stat label="Flight time" value={flight.flightTimeS === null ? "n/a" : `${flight.flightTimeS.toFixed(2)} s`} />
            <Stat label="Highest point" value={`${(flight.apexHeightM / IN).toFixed(0)} in`} />
            <Stat label="Height at the target distance" value={kind === "vertical" && flight.crossing ? `${(flight.crossing.y / IN).toFixed(1)} in` : "n/a"} />
          </div>
          <h3 style={{ marginTop: 12 }}>Room for error</h3>
          <div className="calc-stats">
            <Stat label="Angles that score at this speed" value={window_.angleMinDeg === null ? "none" : `${window_.angleMinDeg.toFixed(1)}° to ${(window_.angleMaxDeg as number).toFixed(1)}°`} sub={window_.angleMinDeg === null ? undefined : `${((window_.angleMaxDeg as number) - window_.angleMinDeg).toFixed(1)}° wide`} />
            <Stat label="Speeds that score at this angle (ft/s)" value={window_.speedMinMPerSec === null ? "none" : `${fpsFmt(window_.speedMinMPerSec)} to ${fpsFmt(window_.speedMaxMPerSec)}`} sub={window_.speedMinMPerSec === null ? undefined : `±${(((window_.speedMaxMPerSec as number) - window_.speedMinMPerSec) / 2 / input.launchSpeedMPerSec * 100).toFixed(1)}% around the middle`} />
          </div>
          {window_.angleBands.length > 1 && <p className="muted" style={{ fontSize: "0.8rem" }}>There is also a second angle band ({window_.angleBands.map((b) => `${b.minDeg.toFixed(1)}° to ${b.maxDeg.toFixed(1)}°`).join(" and ")}): a low arc and a high arc both reach.</p>}
          {goingUp && <p className="muted" style={{ fontSize: "0.8rem" }}>The piece never comes back down through the hoop height. Raise the speed or lower the angle.</p>}
        </div>
      </div>

      <h2>Flight path</h2>
      <ArcDiagram flight={flight} input={input} />

      <h2>What flywheel speed is that?</h2>
      <div className="card">
        <div className="field-row">
          <NumField label="Shooter wheel diameter (in)" value={wheelIn} onChange={setWheelIn} step={0.25} min={0.5} />
          <div className="field">
            <label>How the piece is pushed (one wheel: leaves at about half the rim speed; two wheels: about the rim speed)</label>
            <select value={wheelKind} onChange={(e) => setWheelKind(e.target.value === "two" ? "two" : "one")}>
              <option value="one">One wheel + fixed hood</option>
              <option value="two">Two wheels, same speed</option>
            </select>
          </div>
        </div>
        <Stat label="Wheel rim speed needed (ideal, no slip)" value={`${(rimNeeded / FT).toFixed(1)} ft/s`} sub={`about ${rpm.toFixed(0)} RPM`} tone="accent" />
        <p className="muted" style={{ fontSize: "0.8rem" }}>
          This is the ideal case: no slipping and no squish. Real shooters lose some speed, so test and adjust.
        </p>
        <div className="calc-linkrow">
          <Link className="button" to={`/simulate?tool=shooter&targetRPM=${Math.round(rpm)}`}>
            Size the flywheel for {Math.round(rpm)} RPM →
          </Link>
        </div>
      </div>
      <Assumptions>
        <li>The piece flies as a point mass: no spin, no Magnus effect (backspin lift), no collisions with the rim or hood.</li>
        <li>Drag off: exact parabola. Drag on: force = ½ × air density × drag coefficient × cross-section × speed², air at sea level.</li>
        <li>A hoop scores if the piece crosses the hoop height on the way down within (hoop radius − piece radius) of the centre. A window scores if it passes within (opening half-height − piece radius) of the centre height.</li>
        <li>Windows show the one band of angles or speeds around your numbers (the sweep covers 5° to 85° and 50% to 150% of your speed).</li>
      </Assumptions>
    </div>
  );
}

function ArcDiagram({ flight, input }: { flight: ReturnType<typeof flyPiece>; input: TrajectoryInput }) {
  const W = 640;
  const H = 300;
  const padL = 40;
  const padB = 28;
  const padT = 14;
  const padR = 16;
  const maxX = Math.max(input.targetDistanceM * 1.25, ...flight.path.map((p) => p.x), 1);
  const maxY = Math.max(input.targetHeightM * 1.3, flight.apexHeightM * 1.1, input.releaseHeightM * 1.2, 0.5);
  const scale = Math.min((W - padL - padR) / maxX, (H - padT - padB) / maxY);
  const sx = (x: number) => padL + x * scale;
  const sy = (y: number) => H - padB - y * scale;
  const d = flight.path.map((p, i) => `${i === 0 ? "M" : "L"} ${sx(p.x).toFixed(1)} ${sy(Math.max(0, p.y)).toFixed(1)}`).join(" ");
  const half = input.openingM / 2;
  const ticksX = Array.from({ length: Math.floor(maxX / FT / 2) + 1 }, (_, i) => i * 2);
  const ticksY = Array.from({ length: Math.floor(maxY / FT) + 1 }, (_, i) => i);
  return (
    <svg className="calc-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Side view of the shot path and the target">
      {ticksX.map((ft) => (
        <g key={`x${ft}`}>
          <line className="grid" x1={sx(ft * FT)} x2={sx(ft * FT)} y1={padT} y2={H - padB} />
          <text x={sx(ft * FT)} y={H - 10} textAnchor="middle">{ft} ft</text>
        </g>
      ))}
      {ticksY.map((ft) => (
        <g key={`y${ft}`}>
          <line className="grid" x1={padL} x2={W - padR} y1={sy(ft * FT)} y2={sy(ft * FT)} />
          <text x={padL - 6} y={sy(ft * FT) + 4} textAnchor="end">{ft}</text>
        </g>
      ))}
      <line className="ax" x1={padL} x2={W - padR} y1={sy(0)} y2={sy(0)} />
      {input.targetKind === "horizontal" ? (
        <line className="target" x1={sx(input.targetDistanceM - half)} x2={sx(input.targetDistanceM + half)} y1={sy(input.targetHeightM)} y2={sy(input.targetHeightM)} />
      ) : (
        <line className="target" x1={sx(input.targetDistanceM)} x2={sx(input.targetDistanceM)} y1={sy(input.targetHeightM - half)} y2={sy(input.targetHeightM + half)} />
      )}
      <path className={flight.scores ? "arc" : "arc miss"} d={d} />
      <circle cx={sx(0)} cy={sy(input.releaseHeightM)} r={4} fill="var(--text-primary)" />
      {flight.crossing && <circle cx={sx(flight.crossing.x)} cy={sy(flight.crossing.y)} r={4} fill={flight.scores ? "var(--status-good)" : "var(--status-critical)"} />}
    </svg>
  );
}
