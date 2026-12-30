import { useState } from "react";
import { Link } from "react-router-dom";
import {
  DEFAULT_SLIP,
  FLIGHT_GOALS,
  MOTOR_HEADROOM,
  WINDOW_CAP_PCT,
  distanceSteps,
  findPiece,
  flightIsRough,
  gamePieceSchema,
  getMotor,
  pieceLies,
  shotMapCsv,
  shotMapJava,
  spinFromWheels,
  squeezedIn,
  wheelsFromSpin,
  type GamePiece,
  type ShotMapInput,
  type ShotRow,
} from "@frckickoff/shared";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { XYChart } from "../features/calc/XYChart";
import { PieceFields, PieceSelect } from "../features/pieces/PiecePicker";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, Notice, NumField, Stat } from "../features/sim/calcs/parts";
import { OWN_TOP, OWN_WALL, goalFor, goalPreset } from "../features/shot-labs/goals";
import { ShotSide } from "../features/shot-labs/ShotSide";
import { useShotMap } from "../features/shot-labs/useShotMap";
import "../features/shot-labs/shot-labs.css";

/** Turns per second, the unit Phoenix 6 motor code uses. */
const rps = (rpm: number): string => (rpm / 60).toFixed(1);

export function ShotMapPage() {
  return (
    <CalcShell
      tool="shotmap"
      title="RPM and spin map"
      lede={
        <>
          For each distance: wheel RPM, hood angle, exit speed, spin, and how far off the RPM can be and still score. These are model numbers to start from. Tune the real robot and replace them. One
          shot in detail: <Link to="/shooter-lab">Flight</Link>. While driving: <Link to="/moving-shot">Shoot on the move</Link>.
        </>
      }
    >
      <ShotMap />
    </CalcShell>
  );
}

const DEFAULT_PIECE = findPiece("fuel-2026")!;

function ShotMap() {
  const [goalId, setGoalId] = useSetupField("goalId", "2026");
  const [goalW, setGoalW] = useSetupField("goalW", 40);
  const [goalOpen, setGoalOpen] = useSetupField("goalOpen", 20);
  const [goalH, setGoalH] = useSetupField("goalH", 72);
  const [rawPiece, setPiece] = useSetupField<GamePiece>("piece", DEFAULT_PIECE);
  const [mode, setMode] = useSetupField("mode", "hood");
  const [wheelIn, setWheelIn] = useSetupField("wheelIn", 4);
  const [factor, setFactor] = useSetupField("factor", DEFAULT_SLIP.hood);
  const [second, setSecond] = useSetupField("second", 0.6);
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [ratio, setRatio] = useSetupField("ratio", 1);
  const [adjustable, setAdjustable] = useSetupField("adjustable", true);
  const [angle, setAngle] = useSetupField("angleDeg", 65);
  const [minDeg, setMin] = useSetupField("minDeg", 45);
  const [maxDeg, setMax] = useSetupField("maxDeg", 70);
  const [pick, setPick] = useSetupField("pick", "forgiving");
  const [release, setRelease] = useSetupField("releaseIn", 24);
  const [fromFt, setFrom] = useSetupField("fromFt", 6);
  const [toFt, setTo] = useSetupField("toFt", 16);
  const [count, setCount] = useSetupField("rows", 11);
  const [chosen, setChosen] = useState(5);

  const parsed = gamePieceSchema.safeParse(rawPiece);
  const piece = parsed.success ? parsed.data : DEFAULT_PIECE;
  const two = mode === "two";
  const motorId = knownMotor(motor, "kraken-x60");
  const goal = goalFor(goalId, goalW, goalOpen, goalH);
  const input: ShotMapInput = {
    piece,
    goal,
    wheels: { mode: two ? "two" : "hood", wheelIn, exitFactor: factor, secondRatio: Math.max(0, second), motorId, ratio: Math.max(0.1, ratio) },
    hood: { adjustable, angleDeg: clampAngle(angle), minDeg: clampAngle(minDeg), maxDeg: clampAngle(maxDeg), pick: pick === "slowest" ? "slowest" : "forgiving" },
    releaseIn: Math.max(0, release),
  };
  const map = useShotMap({ input, distancesIn: distanceSteps(fromFt * 12, toFt * 12, count) });
  const rows = map.rows.filter(Boolean);
  const index = Math.min(chosen, Math.max(0, rows.length - 1));
  const row = rows[index];
  const good = rows.filter((r) => r.ok);

  const pickGoal = (id: string) => {
    setGoalId(id);
    const preset = goalPreset(id);
    if (!preset) return;
    const { start } = preset;
    setPiece(findPiece(start.pieceId) ?? DEFAULT_PIECE);
    setRelease(start.releaseIn);
    setFrom(Math.max(1, Math.round(start.distanceFt * 0.6)));
    setTo(Math.round(start.distanceFt * 1.6));
    setAngle(Math.round(start.angleDeg));
    setMin(Math.max(0, Math.round(start.angleDeg) - 15));
    setMax(Math.min(80, Math.round(start.angleDeg) + 10));
  };

  const warnings: string[] = [];
  const missing = rows.filter((r) => !r.ok);
  if (missing.length) warnings.push(`No shot at ${missing.map((r) => `${ft(r)} ft`).join(", ")}. ${missing[0]!.why ?? ""}`);
  const over = good.filter((r) => r.overMotor);
  const freeAtWheel = getMotor(motorId).freeSpeedRPM / input.wheels.ratio;
  if (over.length) warnings.push(`Above ${MOTOR_HEADROOM * 100} % of the motor's free speed at the wheel (${(freeAtWheel * MOTOR_HEADROOM).toFixed(0)} RPM) at ${over.map((r) => `${ft(r)} ft`).join(", ")}. Use less reduction, a bigger wheel or a flatter shot.`);
  const usable = good.filter((r) => !r.overMotor);
  if (!map.busy && usable.some((r, i) => i > 0 && r.wheelRpm < usable[i - 1]!.wheelRpm - 1))
    warnings.push("RPM goes down somewhere as distance goes up. A lookup table is easier to tune when RPM only rises: narrow the hood range or use a fixed angle.");
  if (!two && factor > 0.5) warnings.push("One wheel against a fixed hood cannot pass 50 % of surface speed. Check the exit factor.");
  if (factor > 1) warnings.push("Exit speed above wheel surface speed is not possible.");
  if (two && (piece.kind === "disc" || piece.kind === "cone" || piece.kind === "box")) warnings.push("Wheels above and below do not spin this shape usefully. The flight model has a rough picture of it at best.");
  if (flightIsRough(piece)) warnings.push("This shape is flown tumbling, so treat every number as rough.");

  const rpmSeries = [
    { label: two ? "Bottom wheel" : "Wheel", color: "var(--series-1)", points: rows.map((r) => ({ x: r.distanceIn / 12, y: r.ok ? r.wheelRpm : null })) },
    ...(two ? [{ label: "Top wheel", color: "var(--series-2)", dashed: true, points: rows.map((r) => ({ x: r.distanceIn / 12, y: r.ok ? r.wheel2Rpm : null })) }] : []),
  ];

  return (
    <div>
      <div className="slab-layout">
        <div className="card slab-inputs">
          <h3>Goal and piece</h3>
          <div className="field">
            <label htmlFor="sm-goal">Goal</label>
            <select id="sm-goal" value={goalId} onChange={(e) => pickGoal(e.target.value)}>
              {FLIGHT_GOALS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
              <option value={OWN_TOP}>My own: round opening facing up</option>
              <option value={OWN_WALL}>My own: opening in a wall</option>
            </select>
          </div>
          {(goalId === OWN_TOP || goalId === OWN_WALL) && (
            <div className="field-row">
              <NumField label={goalId === OWN_TOP ? "Opening diameter (in)" : "Opening width (in)"} value={goalW} onChange={setGoalW} step={1} min={4} />
              {goalId === OWN_WALL && <NumField label="Opening height (in)" value={goalOpen} onChange={setGoalOpen} step={1} min={4} />}
              <NumField label={goalId === OWN_TOP ? "Rim height (in)" : "Centre height (in)"} value={goalH} onChange={setGoalH} step={1} min={5} />
            </div>
          )}
          <PieceSelect piece={piece} onChange={setPiece} />
          {piece.id === "own" && <PieceFields piece={piece} onChange={setPiece} feel={false} />}

          <h3>Shooter</h3>
          <div className="field">
            <label htmlFor="sm-mode">Layout</label>
            <select
              id="sm-mode"
              value={mode}
              onChange={(e) => {
                const next = e.target.value === "two" ? "two" : "hood";
                setMode(next);
                setFactor(DEFAULT_SLIP[next]);
              }}
            >
              <option value="hood">One wheel and a hood</option>
              <option value="two">Two wheels (bottom and top)</option>
            </select>
          </div>
          <div className="field-row">
            <NumField label="Wheel diameter (in)" value={wheelIn} onChange={setWheelIn} step={0.5} min={1} />
            <NumField label="Exit factor (estimate)" value={factor} onChange={setFactor} step={0.01} min={0.05} max={1} hint="Exit speed ÷ wheel surface speed. Measure it." />
            {two && <NumField label="Top ÷ bottom speed" value={second} onChange={setSecond} step={0.05} min={0} max={1.5} hint="Under 1 gives backspin, over 1 topspin." />}
          </div>
          <MotorFields motorId={motorId} numMotors={1} onMotor={setMotor} onCount={() => {}} />
          <NumField label="Motor turns per wheel turn" value={ratio} onChange={setRatio} step={0.1} min={0.1} hint={`Wheel free speed ${freeAtWheel.toFixed(0)} RPM`} />

          <h3>Hood and release</h3>
          <label className="slab-check field">
            <input type="checkbox" checked={adjustable} onChange={(e) => setAdjustable(e.target.checked)} />
            <span>Adjustable hood</span>
          </label>
          {adjustable ? (
            <>
              <div className="field-row">
                <NumField label="Lowest launch angle (°)" value={minDeg} onChange={setMin} step={1} min={0} max={85} />
                <NumField label="Highest launch angle (°)" value={maxDeg} onChange={setMax} step={1} min={0} max={85} />
              </div>
              <div className="field">
                <label htmlFor="sm-pick">Pick the angle by</label>
                <select id="sm-pick" value={pick} onChange={(e) => setPick(e.target.value)}>
                  <option value="forgiving">Most room for RPM error</option>
                  <option value="slowest">Lowest wheel speed</option>
                </select>
              </div>
            </>
          ) : (
            <NumField label="Launch angle above level (°)" value={angle} onChange={setAngle} step={1} min={0} max={85} />
          )}
          <NumField label="Release height (in)" value={release} onChange={setRelease} step={1} min={0} />
          <div className="field-row">
            <NumField label="From distance (ft)" value={fromFt} onChange={setFrom} step={1} min={1} />
            <NumField label="To distance (ft)" value={toFt} onChange={setTo} step={1} min={1} />
            <NumField label="Table rows" value={count} onChange={setCount} step={1} min={2} max={30} />
          </div>
          <p className="calc-hint">Distance is from where the piece leaves the robot to the goal (top openings: to the middle).</p>
        </div>

        <div className="slab-out">
          <div className="card">
            {map.error && <Notice tone="bad">{map.error}</Notice>}
            {row ? (
              <>
                <h3>
                  At {ft(row)} ft {map.busy && <span className="muted">(working…)</span>}
                </h3>
                {row.ok ? (
                  <div className="slab-big">
                    <Stat label={two ? "Bottom / top wheel RPM" : "Wheel RPM"} value={two ? `${row.wheelRpm.toFixed(0)} / ${(row.wheel2Rpm ?? 0).toFixed(0)}` : row.wheelRpm.toFixed(0)} sub={`${rps(row.wheelRpm)}${two ? ` / ${rps(row.wheel2Rpm ?? 0)}` : ""} RPS`} tone={row.overMotor ? "bad" : "accent"} />
                    <Stat label="Launch angle" value={`${row.angleDeg.toFixed(1)}°`} />
                    <Stat label="RPM room to score" value={windowText(row)} />
                    <Stat label="Exit speed" value={`${row.exitFps.toFixed(1)} ft/s`} />
                    <Stat label="Spin" value={`${Math.abs(row.spinRpm).toFixed(0)} RPM`} sub={`${spinWord(row.spinRpm, piece)}, ${rps(Math.abs(row.spinRpm))} RPS`} />
                    <Stat label="Flight time" value={`${row.timeS.toFixed(2)} s`} />
                    <Stat label="Entry angle" value={`${row.entryDeg.toFixed(0)}°`} sub={row.entryDeg >= 0 ? "below level" : "still rising"} />
                  </div>
                ) : (
                  <Notice tone="bad">{row.why}</Notice>
                )}
                <label htmlFor="sm-row" className="calc-hint">
                  Slide to change distance
                </label>
                <input id="sm-row" className="slab-slider" type="range" min={0} max={rows.length - 1} value={index} onChange={(e) => setChosen(Number(e.target.value))} />
                <ShotSide input={input} row={row} />
              </>
            ) : (
              <p className="muted">Working out the shots…</p>
            )}
          </div>
          <Warnings list={warnings} ok={good.length && !map.busy ? "Every distance has a shot the motor can hold." : undefined} />
          <div className="card slab-map">
            <h3>The map</h3>
            <div className="calc-table-wrap">
              <table className="slab-table">
                <thead>
                  <tr>
                    <th>Distance (ft)</th>
                    <th>{two ? "Bottom RPM" : "Wheel RPM"}</th>
                    {two && <th>Top RPM</th>}
                    <th>{two ? "RPS, both" : "RPS"}</th>
                    <th>Angle (°)</th>
                    <th>Exit (ft/s)</th>
                    <th>Spin (RPM)</th>
                    <th>Flight (s)</th>
                    <th>Entry (°)</th>
                    <th>RPM room</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={r.distanceIn} className={i === index ? "sel" : undefined}>
                      <td>
                        <button onClick={() => setChosen(i)} aria-label={`Show the shot at ${ft(r)} feet`}>
                          {ft(r)}
                        </button>
                      </td>
                      {r.ok ? (
                        <>
                          <td className={r.overMotor ? "slab-flag" : undefined}>
                            {r.wheelRpm.toFixed(0)}
                            {r.overMotor ? " over limit" : ""}
                          </td>
                          {two && <td>{(r.wheel2Rpm ?? 0).toFixed(0)}</td>}
                          <td>{two ? `${rps(r.wheelRpm)} / ${rps(r.wheel2Rpm ?? 0)}` : rps(r.wheelRpm)}</td>
                          <td>{r.angleDeg.toFixed(1)}</td>
                          <td>{r.exitFps.toFixed(1)}</td>
                          <td>
                            {Math.abs(r.spinRpm).toFixed(0)} {spinWord(r.spinRpm, piece)}
                          </td>
                          <td>{r.timeS.toFixed(2)}</td>
                          <td>{r.entryDeg.toFixed(0)}</td>
                          <td>{windowText(r)}</td>
                        </>
                      ) : (
                        <td className="slab-flag" colSpan={two ? 9 : 8}>
                          Out of reach or clips the goal
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Exports rows={rows} two={two} adjustable={adjustable} ready={!map.busy} />
          </div>
        </div>
      </div>

      <h2>How it changes with distance</h2>
      <div className="card">
        <h3>Wheel RPM by distance</h3>
        <XYChart series={rpmSeries} xLabel="Distance (ft)" yLabel="wheel speed (RPM)" />
        <h3>Launch angle by distance</h3>
        <XYChart series={[{ label: "Angle", color: "var(--series-3)", points: rows.map((r) => ({ x: r.distanceIn / 12, y: r.ok ? r.angleDeg : null })) }]} xLabel="Distance (ft)" yLabel="launch angle (°)" />
        <h3>RPM room by distance</h3>
        <XYChart
          series={[
            { label: "Can be slower by", color: "var(--series-4)", points: rows.map((r) => ({ x: r.distanceIn / 12, y: r.ok ? r.lowPct : null })) },
            { label: "Can be faster by", color: "var(--series-3)", dashed: true, points: rows.map((r) => ({ x: r.distanceIn / 12, y: r.ok ? r.highPct : null })) },
          ]}
          xLabel="Distance (ft)"
          yLabel="RPM error that scores (%)"
        />
      </div>

      <SpinTool wheelIn={wheelIn} pieceIn={squeezedIn(piece, pieceLies(piece)[0]!.id, "tb")} />

      <HowWorked>
        <pre>{`surface speed = π × wheel diameter × wheel RPM ÷ 60
exit speed    = exit factor × surface speed   (two wheels: × the average of both)
hood spin     = 2 × exit speed ÷ piece diameter        (rolls along the hood)
two wheel spin = factor × (bottom surface − top surface) ÷ piece diameter
spin ratio S  = piece radius × spin (rad/s) ÷ speed

For each distance and launch angle: find the lowest exit speed whose flight (gravity, drag, spin lift)
puts the middle of the piece on the middle of the goal, then check the whole piece fits through.
RPM room: raise and lower the speed until the shot stops scoring (searched up to ±${WINDOW_CAP_PCT} %).`}</pre>
        <Assumptions>
          <li>The flight model is the Flight lab's. Drag and lift values are estimates for most shapes.</li>
          <li>The exit factor is assumed the same at every speed and hood angle. On a real hood both change it, so measure.</li>
          <li>A plain hood gives at most 50 % of surface speed, commonly 30 to 50 %. Two opposed wheels give roughly the surface speed. The 40 % and 85 % starting values are estimates (team knowledge base, shooter chapter 2.5).</li>
          <li>A steeper shot often leaves more room for RPM error, but it flies longer. Longer flights need more lead when driving.</li>
          <li>Battery sag, worn pieces, aim left and right, and hood angle error are not in the RPM room figure.</li>
          <li>{MOTOR_SOURCE}</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

const clampAngle = (deg: number) => Math.min(85, Math.max(0, deg));
const ft = (r: ShotRow) => (r.distanceIn / 12).toFixed(1);

function windowText(r: ShotRow): string {
  const side = (pct: number, capped: boolean) => `${capped ? ">" : ""}${pct.toFixed(1)}`;
  return `−${side(r.lowPct, r.lowCapped)} / +${side(r.highPct, r.highCapped)} %`;
}

function spinWord(rpm: number, piece: GamePiece): string {
  if (piece.kind === "disc") return "flat spin";
  if (Math.abs(rpm) < 1) return "no spin";
  return rpm > 0 ? "backspin" : "topspin";
}

function Exports({ rows, two, adjustable, ready }: { rows: ShotRow[]; two: boolean; adjustable: boolean; ready: boolean }) {
  const [message, setMessage] = useState("");
  const java = shotMapJava(rows, two, adjustable);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(java);
      setMessage("Copied.");
    } catch (error) {
      setMessage(`Could not copy (${error instanceof Error ? error.message : "blocked by the browser"}). Open the code below and select it.`);
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([shotMapCsv(rows)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "shot-map.csv";
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <>
      <div className="slab-buttons">
        <button className="primary" onClick={() => void copy()} disabled={!ready}>
          Copy as Java
        </button>
        <button onClick={download} disabled={!ready}>
          Download CSV
        </button>
        <span className="muted" role="status">
          {message}
        </span>
      </div>
      <details>
        <summary>Show the Java</summary>
        <pre className="slab-code">{java}</pre>
      </details>
    </>
  );
}

function SpinTool({ wheelIn, pieceIn }: { wheelIn: number; pieceIn: number }) {
  const [bottom, setBottom] = useSetupField("spinBottomRpm", 3000);
  const [top, setTop] = useSetupField("spinTopRpm", 2000);
  const [speed, setSpeed] = useSetupField("spinFps", 30);
  const [spin, setSpin] = useSetupField("spinRpm", 500);
  const [factor, setFactor] = useSetupField("spinFactor", DEFAULT_SLIP.two);
  const setup = { wheelIn, pieceIn, exitFactor: factor };
  const out = spinFromWheels(bottom, top, setup);
  const back = wheelsFromSpin(speed, spin, setup);
  return (
    <>
      <h2>Two wheels: speed and spin</h2>
      <p className="muted">
        Uses the wheel size ({wheelIn} in) and piece ({pieceIn.toFixed(2)} in) from above. Spin: positive is backspin, negative is topspin.
      </p>
      <NumField label="Two-wheel exit factor (estimate)" value={factor} onChange={setFactor} step={0.01} min={0.05} max={1} />
      <div className="calc-two">
        <div className="card">
          <h3>I have the wheel speeds</h3>
          <div className="field-row">
            <NumField label="Bottom wheel RPM" value={bottom} onChange={setBottom} step={100} min={0} />
            <NumField label="Top wheel RPM" value={top} onChange={setTop} step={100} min={0} />
          </div>
          <div className="slab-big">
            <Stat label="Exit speed" value={`${out.exitFps.toFixed(1)} ft/s`} tone="accent" />
            <Stat label="Spin" value={`${out.spinRpm.toFixed(0)} RPM`} sub={`${rps(out.spinRpm)} RPS`} />
            <Stat label="Spin ratio S" value={out.spinRatio.toFixed(2)} />
          </div>
        </div>
        <div className="card">
          <h3>I want this shot</h3>
          <div className="field-row">
            <NumField label="Exit speed (ft/s)" value={speed} onChange={setSpeed} step={1} min={0} />
            <NumField label="Spin (RPM)" value={spin} onChange={setSpin} step={50} />
          </div>
          <div className="slab-big">
            <Stat label="Bottom wheel RPM" value={back.bottomRpm.toFixed(0)} sub={`${rps(back.bottomRpm)} RPS`} tone={back.bottomRpm < 0 ? "bad" : "accent"} />
            <Stat label="Top wheel RPM" value={back.topRpm.toFixed(0)} sub={`${rps(back.topRpm)} RPS`} tone={back.topRpm < 0 ? "bad" : "accent"} />
            <Stat label="Spin ratio S" value={back.spinRatio.toFixed(2)} />
          </div>
          {(back.bottomRpm < 0 || back.topRpm < 0) && <Notice tone="bad">That much spin at this speed would need one wheel to run backwards. Ask for less spin or more speed.</Notice>}
        </div>
      </div>
    </>
  );
}
