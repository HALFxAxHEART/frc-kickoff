import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  DEFAULT_SLIP,
  STIFFNESS_WINDOW,
  editPiece,
  encodeSetupParams,
  findPiece,
  gamePieceSchema,
  lieOf,
  outlineExtent,
  pieceGrip,
  squeezeWindow,
  stiffnessClass,
  shooterResult,
  type ShooterInput,
  type ShooterStiffness,
  type ShooterStyle,
  type GamePiece,
  type SetupValue,
  type ShotLog,
} from "@frckickoff/shared";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";
import { TestLog } from "../features/shooter/TestLog";
import { toShots } from "../features/shooter/shots";
import { FlightLab } from "../features/shooter/FlightLab";
import { LieSelect, PieceFields, PieceSelect, outlinePath } from "../features/pieces/PiecePicker";

export function ShooterLabPage() {
  const [params, setParams] = useSearchParams();
  // Links and saved setups made before the flight tab existed carry `s` or `setup` and belong to the wheels page.
  const asked = params.get("tab");
  const tab = asked === "wheels" || (asked !== "flight" && (params.has("s") || params.has("setup"))) ? "wheels" : "flight";
  const open = (next: "flight" | "wheels") => setParams({ tab: next });
  return (
    <>
      <div className="tabs fl-tabs" role="group" aria-label="Shooting lab sections">
        <button className={tab === "flight" ? "active" : ""} aria-pressed={tab === "flight"} onClick={() => open("flight")}>
          Flight
        </button>
        <button className={tab === "wheels" ? "active" : ""} aria-pressed={tab === "wheels"} onClick={() => open("wheels")}>
          Wheels and test log
        </button>
      </div>
      {tab === "flight" ? <FlightLab /> : <WheelsTab />}
    </>
  );
}

function WheelsTab() {
  return (
    <CalcShell
      tool="shooterlab"
      urlSync={false}
      title="Shooter lab"
      lede={
        <>
          Work out compression, estimate exit speed, then log real prototype shots and let the data pick the window. The 2027 game piece is not known until kickoff: type its
          size in, or practise with a past one.
        </>
      }
    >
      <Lab />
    </CalcShell>
  );
}

function Lab() {
  const [preset, setPreset] = useSetupField("preset", "fuel-2026");
  const [size, setSize] = useSetupField("pieceIn", 5.91);
  const [mass, setMass] = useSetupField("pieceLb", 0.47);
  const [stiffRaw, setStiff] = useSetupField<ShooterStiffness>("stiffness", "foam");
  // the whole piece is only stored when it is your own; a past piece is stored by its id
  const [ownRaw, setOwn] = useSetupField<SetupValue>("gp", null);
  const [lieRaw, setLie] = useSetupField("lie", "");
  const [gripRaw, setGrip] = useSetupField("grip", "tb");
  const [styleRaw, setStyle] = useSetupField<ShooterStyle>("style", "hood");
  const [wheel, setWheel] = useSetupField("wheelIn", 4);
  const [duro, setDuro] = useSetupField("durometer", "medium");
  const [gap, setGap] = useSetupField("gapIn", 5.05);
  const [rpm, setRpm] = useSetupField("rpm", 3500);
  const [secondPct, setSecond] = useSetupField("secondPct", 100);
  const [slipSet, setSlip] = useSetupField("slip", 0);
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [numMotors, setNumMotors] = useSetupField("numMotors", 2);
  const [ratio, setRatio] = useSetupField("ratio", 1);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [effPct, setEff] = useSetupField("effPct", 90);
  const [wheelsLb, setWheelsLb] = useSetupField("wheelsLb", 1.5);
  const [flyLb, setFlyLb] = useSetupField("flyLb", 1.5);
  const [flyIn, setFlyIn] = useSetupField("flyIn", 4);
  const [angle, setAngle] = useSetupField("angleDeg", 62);
  const [releaseIn, setRelease] = useSetupField("releaseIn", 22);
  const [distFt, setDist] = useSetupField("distFt", 8);
  const [targetIn, setTarget] = useSetupField("targetIn", 72);
  const [kind, setKind] = useSetupField<"horizontal" | "vertical">("kind", "horizontal");
  const [rawShots, setShots] = useSetupField<ShotLog[]>("shots", []);

  const style: ShooterStyle = styleRaw === "two" ? "two" : "hood";
  const stiffness: ShooterStiffness = stiffRaw in STIFFNESS_WINDOW ? stiffRaw : "foam";
  const stored = gamePieceSchema.safeParse(ownRaw);
  // setups saved before the shared list hold only a size and a weight for "my own": read those as a ball
  const piece: GamePiece = stored.success
    ? stored.data
    : (findPiece(preset) ?? editPiece(findPiece("fuel-2026")!, { lengthIn: Math.min(40, Math.max(0.1, size)), weightLb: Math.min(20, Math.max(0.02, mass)) }));
  const lie = lieOf(piece, lieRaw).id;
  const grip = gripRaw === "lr" ? "lr" : "tb";
  const held = pieceGrip(piece, lie, grip);
  const window_ = squeezeWindow(piece.id, held.sizeIn, stiffness);
  const gripMatters = (() => {
    const [a, b] = [pieceGrip(piece, lie, "tb"), pieceGrip(piece, lie, "lr")];
    return Math.abs(a.sizeIn - b.sizeIn) > 0.01 || (a.rollDiaIn === null) !== (b.rollDiaIn === null);
  })();
  const motorId = knownMotor(motor, "kraken-x60");
  const slip = slipSet > 0 ? slipSet : DEFAULT_SLIP[style];
  const shots = toShots(rawShots);

  const input: ShooterInput = {
    style,
    pieceSizeIn: size,
    pieceMassLb: mass,
    gapIn: gap,
    wheelDiameterIn: wheel,
    wheelRpm: rpm,
    secondWheelFraction: secondPct / 100,
    slipFactor: slip,
    motorId,
    numMotors,
    ratio,
    currentLimitA: limit,
    efficiency: effPct / 100,
    wheelsWeightLb: wheelsLb,
    extraFlywheelLb: flyLb,
    extraFlywheelDiameterIn: flyIn,
    rollDiaIn: held.rollDiaIn === null ? null : size,
    inertiaFactor: held.inertiaFactor,
  };
  const key = JSON.stringify(input);
  const r = useMemo(() => shooterResult(input), [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const low = r.squishPct < window_.minPct;
  const high = r.squishPct > window_.maxPct;
  const minIn = (size * window_.minPct) / 100;
  const maxIn = (size * window_.maxPct) / 100;

  const gapFor = (sizeIn: number, w: { minPct: number; maxPct: number }) => Number((sizeIn * (1 - (w.minPct + w.maxPct) / 200)).toFixed(2));

  /** Sets the squeezed size and a starting gap for a piece, pose and grip. */
  const holdIt = (p: GamePiece, lieId: string, side: "tb" | "lr", stiff: ShooterStiffness) => {
    const g = pieceGrip(p, lieId, side);
    setLie(lieId);
    setGrip(side);
    setSize(g.sizeIn);
    setGap(gapFor(g.sizeIn, squeezeWindow(p.id, g.sizeIn, stiff)));
  };

  const choosePiece = (p: GamePiece) => {
    setPreset(p.id);
    setOwn(p.id === "own" ? p : null);
    setMass(p.weightLb);
    const stiff = stiffnessClass(p);
    setStiff(stiff);
    holdIt(p, lieOf(p, "").id, "tb", stiff);
  };

  /** Editing a number keeps the pose, grip and gap unless the squeezed size changes. */
  const editedPiece = (p: GamePiece) => {
    const next = pieceGrip(p, lieOf(p, lie).id, grip);
    setPreset(p.id);
    setOwn(p);
    setMass(p.weightLb);
    if (Math.abs(next.sizeIn - held.sizeIn) > 1e-6) holdIt(p, lieOf(p, lie).id, grip, stiffness);
  };

  const trajectory = `/simulate?tool=trajectory&s=${encodeSetupParams({
    speedFps: Number(r.exitSpeedFtPerSec.toFixed(1)),
    angleDeg: angle,
    releaseIn,
    distFt,
    targetIn,
    kind,
    pieceIn: preset === "note-2024" ? 2 : size,
    pieceLb: mass,
    wheelIn: wheel,
    wheelKind: style === "two" ? "two" : "one",
  })}`;

  return (
    <div>
      <div className="two-col">
        <div className="card">
          <h3>Game piece and wheel</h3>
          <div className="pv-controls">
            <PieceSelect piece={piece} onChange={choosePiece} />
            <LieSelect piece={piece} lie={lie} onChange={(id) => holdIt(piece, id, grip, stiffness)} />
            {gripMatters && (
              <div className="field">
                <label htmlFor="sh-grip">Squeezed from</label>
                <select id="sh-grip" value={grip} onChange={(e) => holdIt(piece, lie, e.target.value === "lr" ? "lr" : "tb", stiffness)}>
                  <option value="tb">Top and bottom</option>
                  <option value="lr">Left and right (side wheels)</option>
                </select>
              </div>
            )}
          </div>
          <div className="field-row">
            <NumField label="Squeezed size (in)" value={size} onChange={setSize} step={0.05} min={0.1} />
            <NumField label="Weight (lb)" value={mass} onChange={setMass} step={0.01} min={0.01} />
            <div className="field">
              <label>Stiffness feel</label>
              <select
                value={stiffness}
                onChange={(e) => setStiff(e.target.value === "hard" ? "hard" : e.target.value === "inflated" ? "inflated" : "foam")}
              >
                {(Object.keys(STIFFNESS_WINDOW) as ShooterStiffness[]).map((k) => (
                  <option key={k} value={k}>
                    {STIFFNESS_WINDOW[k].label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <details>
            <summary>Piece numbers</summary>
            <PieceFields piece={piece} onChange={editedPiece} feel={false} />
          </details>
          {held.rollDiaIn === null && <p className="calc-hint">Held this way it has a flat side, so it slides through and gets no spin.</p>}
          <div className="field">
            <label>Shooter layout</label>
            <select value={style} onChange={(e) => setStyle(e.target.value === "two" ? "two" : "hood")}>
              <option value="hood">One wheel + curved hood</option>
              <option value="two">Two wheels</option>
            </select>
          </div>
          <div className="field-row">
            <NumField label="Wheel diameter (in)" value={wheel} onChange={setWheel} step={0.25} min={1} />
            <div className="field">
              <label>Wheel feel</label>
              <select value={duro} onChange={(e) => setDuro(e.target.value)}>
                <option value="soft">Soft (about 30A to 40A)</option>
                <option value="medium">Medium (about 45A to 55A)</option>
                <option value="hard">Hard (60A and up)</option>
              </select>
            </div>
            <NumField label={style === "hood" ? "Gap, wheel to hood (in)" : "Gap between wheels (in)"} value={gap} onChange={setGap} step={0.05} min={0} />
          </div>
          <p className="calc-hint">
            {duro === "soft"
              ? "Soft wheels grip well and forgive the gap, but wear fast and grow at high RPM."
              : duro === "hard"
                ? "Hard wheels last and keep their size; with a hard game piece they slip."
                : "A sensible first choice. Try one softer and one harder if the data is scattered."}
          </p>
        </div>

        <div className="card">
          <h3>Compression</h3>
          <Notice tone={r.squishIn <= 0 ? "bad" : low || high ? "warn" : "good"}>
            {r.squishIn <= 0 ? "No contact: the gap is bigger than the piece." : low ? "Below the usual starting window." : high ? "Above the usual starting window." : "Inside the usual starting window."}
          </Notice>
          <div className="calc-stats">
            <Stat label="Squeeze" value={`${r.squishIn.toFixed(2)} in`} tone="accent" />
            <Stat label="Percent of the piece" value={`${r.squishPct.toFixed(0)} %`} tone="accent" />
            <Stat label="Recommended start" value={`${window_.minPct} to ${window_.maxPct} %`} sub={`${minIn.toFixed(2)} to ${maxIn.toFixed(2)} in`} />
            <Stat label="Gap for that window" value={`${(size - maxIn).toFixed(2)} to ${(size - minIn).toFixed(2)} in`} />
          </div>
          <p className="muted">{window_.source}</p>
          {size < 0.5 && <p className="il-bad">Only {size.toFixed(2)} in thick this way: too thin to squeeze by a repeatable amount. Try another grip or pose.</p>}
          {(r.squishIn <= 0 || r.squishPct > 2 * window_.maxPct) && (
            <p>
              <button onClick={() => setGap(gapFor(size, window_))}>Fit the layout to this piece</button>
            </p>
          )}
          <p>
            <strong>Too little:</strong> slipping, low and uneven exit speed, very sensitive to worn pieces.
            <br />
            <strong>Too much:</strong> high current, the wheel bogs down, the piece deforms and leaves unpredictably, wheels and pieces get chewed up.
          </p>
          <ShooterDrawing style={style} size={size} wheel={wheel} gap={gap} piece={piece} lie={lie} grip={grip} />
        </div>
      </div>

      <h2>Speed and recovery</h2>
      <div className="two-col">
        <div className="card">
          <div className="field-row">
            <NumField label="Wheel speed (RPM)" value={rpm} onChange={setRpm} step={100} min={100} />
            {style === "two" && <NumField label="Second wheel speed (% of first)" value={secondPct} onChange={setSecond} step={5} min={0} max={150} hint="Below 100 % gives spin." />}
            <NumField
              label="Exit-speed factor"
              value={slip}
              onChange={setSlip}
              step={0.01}
              min={0.05}
              max={1}
              hint={style === "hood" ? "Exit ÷ wheel surface speed. 0.3 to 0.5 is typical; 0.5 is the ceiling." : "Exit ÷ wheel surface speed. Near 1 is ideal; 0.85 is a cautious guess."}
            />
          </div>
          {slipSet > 0 && <button onClick={() => setSlip(0)}>Back to the default {DEFAULT_SLIP[style]}</button>}
          <MotorFields motorId={motorId} numMotors={numMotors} onMotor={setMotor} onCount={setNumMotors} />
          <div className="field-row">
            <NumField label="Ratio (motor turns : wheel turn)" value={ratio} onChange={setRatio} step={0.1} min={0.2} />
            <NumField label="Current limit per motor (A)" value={limit} onChange={setLimit} step={5} min={5} />
            <NumField label="Efficiency (%)" value={effPct} onChange={setEff} step={1} min={20} max={100} />
          </div>
          <div className="field-row">
            <NumField label="Weight of all wheels (lb)" value={wheelsLb} onChange={setWheelsLb} step={0.1} min={0} />
            <NumField label="Extra flywheel weight (lb)" value={flyLb} onChange={setFlyLb} step={0.25} min={0} />
            <NumField label="Flywheel diameter (in)" value={flyIn} onChange={setFlyIn} step={0.25} min={0} />
          </div>
        </div>
        <div className="card">
          <h3>Result (estimate)</h3>
          <Warnings list={r.warnings} />
          <div className="calc-stats">
            <Stat label="Exit speed" value={`${r.exitSpeedFtPerSec.toFixed(1)} ft/s`} tone="accent" sub={`wheel surface ${r.surfaceSpeedFtPerSec.toFixed(1)} ft/s`} />
            <Stat label={r.spinRpm >= 0 ? "Backspin" : "Topspin"} value={`${Math.abs(r.spinRpm).toFixed(0)} RPM`} />
            <Stat label="Spin-up from stopped" value={r.spin.reachesTarget ? `${r.spin.spinUpTimeSeconds.toFixed(2)} s` : "not reached"} />
            <Stat label="Recovery after a shot" value={r.spin.reachesTarget && r.spin.recoveryTimeSeconds !== null ? `${r.spin.recoveryTimeSeconds.toFixed(2)} s` : "n/a"} />
            <Stat label="Speed lost per shot" value={`${r.droopPct.toFixed(0)} %`} sub={`${rpm.toFixed(0)} to ${r.rpmAfterShot.toFixed(0)} RPM`} />
          </div>
          <XYChart series={[{ label: "Wheel RPM", color: "var(--series-1)", points: r.spin.trace.filter((_, i, a) => i % Math.ceil(a.length / 200) === 0 || i === a.length - 1).map((p) => ({ x: p.tSeconds, y: p.position })) }]} xLabel="seconds" yLabel="wheel RPM" height={200} />
        </div>
      </div>

      <h2>Where the shot goes</h2>
      <div className="card">
        <div className="field-row">
          <NumField label="Launch angle (°)" value={angle} onChange={setAngle} step={1} min={1} max={89} />
          <NumField label="Release height (in)" value={releaseIn} onChange={setRelease} step={0.5} min={0} />
          <NumField label="Distance to target (ft)" value={distFt} onChange={setDist} step={0.5} min={0.5} />
          <NumField label="Target height (in)" value={targetIn} onChange={setTarget} step={0.5} min={0} />
          <div className="field">
            <label>Target type</label>
            <select value={kind} onChange={(e) => setKind(e.target.value === "vertical" ? "vertical" : "horizontal")}>
              <option value="horizontal">Hoop (drops in)</option>
              <option value="vertical">Window (flies through)</option>
            </select>
          </div>
        </div>
        <Link className="button" to={trajectory}>
          Open the trajectory calculator with these numbers →
        </Link>
        {piece.kind !== "ball" && <p className="muted">That calculator treats the piece as a ball. Use the Flight tab for its real shape.</p>}
      </div>

      <TestLog
        key={`${piece.id} ${lie} ${grip}`}
        shots={shots}
        onChange={setShots}
        pieceSizeIn={size}
        current={{ gapIn: gap, rpm, distFt, angleDeg: angle }}
        fit={{ style, wheelDiameterIn: wheel, secondWheelFraction: secondPct / 100, releaseIn, targetIn, hoop: kind === "horizontal" }}
        slip={slip}
        onUseSlip={setSlip}
      />

      <HowWorked>
        <pre>{`compression       = piece size − gap                          = ${r.squishIn.toFixed(2)} in (${r.squishPct.toFixed(0)} %)
surface speed     = π × wheel diameter × RPM                  = ${r.surfaceSpeedFtPerSec.toFixed(1)} ft/s
exit speed        = surface speed × factor${style === "two" ? " (average of the two)" : ""}             = ${r.exitSpeedFtPerSec.toFixed(1)} ft/s
spin              = ${held.rollDiaIn === null ? "none: a flat side slides" : style === "hood" ? "2 × exit speed ÷ diameter (it rolls on the hood)" : "difference in wheel speeds × factor ÷ diameter"}
piece energy      = ½ m v² + ½ I ω²  (I = ${held.inertiaFactor.toFixed(2)} m r²; no spin if it slides)  = ${r.ballEnergyJ.toFixed(1)} J
wheel inertia     = ½ m r² for wheels plus flywheel               = ${r.inertiaKgM2.toExponential(2)} kg·m²
energy taken      = 2 × piece energy (about half is lost to slip)
spin-up, recovery = motor curve under the current limit, stepped in time`}</pre>
        <Assumptions>
          <li>{MOTOR_SOURCE}</li>
          <li>The exit-speed factor is the weakest number here. Calibrate it with the test log or slow-motion video.</li>
          <li>Compression windows are starting points from team reports (knowledge base, shooter chapter); several are marked unverified.</li>
          <li>Both shooter wheels are treated as one inertia at the first wheel's speed. Bearing drag and air resistance on the wheel are ignored.</li>
          <li>The 2× energy figure is one team-scale estimate, not a law. Count recovery on the real shooter.</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

/** The piece as it sits in the wheels, at full size. With side wheels the picture is the view from above. */
function ShooterDrawing({ style, size, wheel, gap, piece, lie, grip }: { style: ShooterStyle; size: number; wheel: number; gap: number; piece: GamePiece; lie: string; grip: "tb" | "lr" }) {
  const pose = lieOf(piece, lie);
  const outline = grip === "tb" ? pose.side : pose.top;
  const e = outlineExtent(outline, 0);
  const high = Math.max(0.01, e.up + e.down);
  // inches per outline inch: the squeezed size may have been typed over
  const k = size / high;
  const long = (e.left + e.right) * k;
  const s = Math.min(180 / Math.max(wheel * 2 + gap, wheel + size + 1, 6), 300 / Math.max(long, wheel, 1));
  const R = (wheel / 2) * s;
  const cx = 160;
  const bottom = 195;
  const wheelY = bottom - R;
  const top = wheelY - R - Math.max(0, gap) * s;
  const middle = (top + wheelY - R) / 2;
  const hole = (grip === "tb" ? pose.roundSide : pose.roundTop) ? (piece.holeIn / 2) * k * s : 0;
  return (
    <svg className="calc-draw" viewBox="0 0 320 200" role="img" aria-label={`${piece.name} squeezed between the wheel and the backing`}>
      <circle cx={cx} cy={wheelY} r={R} fill="none" stroke="var(--series-1)" strokeWidth={3} />
      <circle cx={cx} cy={wheelY} r={3} fill="var(--series-1)" />
      {style === "hood" ? (
        <line x1={cx - 90} x2={cx + 90} y1={top} y2={top} stroke="var(--text-secondary)" strokeWidth={4} />
      ) : (
        <circle cx={cx} cy={top - R} r={R} fill="none" stroke="var(--series-3)" strokeWidth={3} />
      )}
      <g transform={`translate(${cx} ${middle + ((e.up - e.down) / 2) * k * s})`} fill="var(--series-2)" fillOpacity={0.25} stroke="var(--series-2)" strokeDasharray="4 3">
        <path d={outlinePath(outline, k * s, true)} />
        {hole > 0 && <circle r={hole} fill="none" />}
      </g>
      <text x={6} y={14} fill="currentColor">
        {grip === "tb" ? "Dashed: the piece at full size" : "From above. Dashed: the piece"}
      </text>
    </svg>
  );
}
