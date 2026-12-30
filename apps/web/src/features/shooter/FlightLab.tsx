import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FLIGHT_COEFS, FLIGHT_GAMES, FLIGHT_GOALS, boundingRadiusIn, errorShots, fitGoalToPiece, flyShot, goalPasses, isFlat, isTumbling, lieOf, type FlightCoefKey, type FlightGoal, type GamePiece, type SpreadRun } from "@frckickoff/shared";
import { LieSelect, PieceFields, PieceSelect } from "../pieces/PiecePicker";
import { Num } from "../intake-lab/Num";
import { PlayBar, Tile } from "../preview/PlayBar";
import { usePlayback } from "../preview/labHooks";
import { defaultFlightState, flightLink, gamePatch, goalPatch, loadFlightState, saveFlightState, toShot, type FlightState, type ShotSettings } from "./flightState";
import { FindTool, MapTool, SpreadTool } from "./FlightTools";
import { GoalView, SideView, TopView, errorColor, resultColor, resultText, type ShownShot } from "./FlightViews";
import { RangeLine } from "./RangeLine";
import { Slider } from "./FlightSliders";
import "../preview/preview.css";
import "./flight.css";

type Change = (patch: Partial<FlightState>) => void;

const MISS: Record<string, string> = { rim: "hits the rim", short: "falls short", long: "goes long", wide: "goes wide" };
const scored = (r: string) => r === "inner" || r === "outer";

const gameLabel = (game: string) => (game === "window" ? "Practice window" : game);
/** The goal list, newest game first. */
const GOAL_GROUPS = FLIGHT_GAMES.map((game) => ({ game, goals: FLIGHT_GOALS.filter((g) => g.game === game) }));

/** A labelled number box that keeps the value inside its limits. */
function Field({ label, value, onChange, min, max, step = 1, wide }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; wide?: boolean }) {
  return (
    <label className={wide ? "wide" : undefined}>
      {label}
      <Num value={Number(value.toFixed(3))} min={min} max={max} step={step} onChange={(v) => onChange(Math.max(min, Math.min(max, v)))} />
    </label>
  );
}

const run = (s: ShotSettings): ShownShot => {
  const { input } = toShot(s);
  return { input, result: flyShot(input) };
};

export function FlightLab() {
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState<FlightState>(() => loadFlightState(params.get("f")));
  const [spreadRun, setSpreadRun] = useState<{ key: string; run: SpreadRun } | null>(null);
  const [message, setMessage] = useState("");

  const change: Change = (patch) => setState((prev) => ({ ...prev, ...patch }));
  useEffect(() => saveFlightState(state), [state]);
  // a link is read once; after that the address bar stays short and the browser keeps the working copy
  useEffect(() => {
    if (!params.get("f")) return;
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("f");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  const { compare: compared, spread: _spread, seed: _seed, ...shotSettings } = state;
  const key = JSON.stringify(shotSettings);
  const compareKey = JSON.stringify(compared);
  const shot = useMemo(() => run(shotSettings), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const compare = useMemo(() => compared.map(run), [compareKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const { wheel } = toShot(state);
  const { result, input } = shot;
  const play = usePlayback(shot, result.frames.length, false);
  const spinFollows = state.power === "wheels";
  const errors = useMemo(() => errorShots(input, state.errAngleDeg, state.errSpeedFps, spinFollows), [input, state.errAngleDeg, state.errSpeedFps, spinFollows]);
  const missed = errors.filter((e) => !scored(e.result.result));
  const spreadKey = key + JSON.stringify(state.spread) + state.seed;
  const spread = spreadRun?.key === spreadKey ? spreadRun.run : null;

  const piece = state.piece;
  const shape = input.piece.shape;
  const flat = isFlat(shape);
  const tumbling = isTumbling(shape);
  const spiral = shape === "football" && state.footballThrow === "spiral";
  const goal = state.goal;

  const setWheels = (patch: Partial<FlightState["wheels"]>) => change({ wheels: { ...state.wheels, ...patch } });
  const setGoal = (patch: Partial<FlightGoal>) => change({ goal: { ...goal, ...patch }, goalId: "own" });
  const preset = FLIGHT_GOALS.find((g) => g.id === state.goalId);

  /** A new piece also gets the wheels and spin that suit its shape. Editing numbers of the same shape keeps yours. */
  const choosePiece = (p: GamePiece) => {
    const next: Partial<FlightState> = { piece: p, pieceId: p.id, lie: lieOf(p, p.kind === piece.kind ? state.lie : "").id };
    if (p.kind !== piece.kind) {
      if (p.kind === "disc") Object.assign(next, { axisRpm: 1500, wheels: { ...state.wheels, mode: "side", motorRpm2: Math.round(state.wheels.motorRpm * 0.6) } });
      else if (p.kind === "football") Object.assign(next, { axisRpm: 600, footballThrow: "spiral", wheels: { ...state.wheels, mode: "tilted", motorRpm2: state.wheels.motorRpm } });
      else Object.assign(next, { wheels: { ...state.wheels, mode: "hood", motorRpm2: state.wheels.motorRpm } });
    }
    change(next);
  };

  // only worth a column when the kept shots used another piece
  const mixed = state.compare.some((c) => c.piece.name !== piece.name);
  const fits = goalPasses(input.piece, goal);
  const half = boundingRadiusIn(input.piece);
  const lowRelease = state.releaseIn < half;
  const fitProblems = [
    fits.outer === "no" && `${piece.name} does not fit through this goal, however it is held.`,
    fits.outer === "lined-up" && `${piece.name} would only fit this goal held just right. It is flown tumbling, so it cannot count here.`,
    fits.outer === "yes" && fits.inner === "no" && `${piece.name} is too big for the ${goal.inner?.diaIn} in inner goal. Only the outer opening works.`,
    fits.outer === "yes" && fits.inner === "lined-up" && `${piece.name} would only fit the inner goal held just right. It is flown tumbling, so only the outer opening counts.`,
    lowRelease && `The release is lower than half the piece: it would start in the floor.`,
  ].filter((m): m is string => Boolean(m));
  const fitLayout = () => change({ goal: fitGoalToPiece(input.piece, goal), goalId: "own", releaseIn: Math.min(120, Math.max(state.releaseIn, Math.ceil(half) + 2)) });
  const chooseGoal = (id: string) => {
    const g = FLIGHT_GOALS.find((x) => x.id === id);
    change(g ? goalPatch(g, state.pieceId) : { goalId: "own" });
  };

  const copyLink = async () => {
    const url = flightLink(state);
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied. Anyone who opens it gets this shot.");
    } catch (error) {
      console.warn("Clipboard not available:", error);
      window.prompt("Copy this link:", url);
    }
  };

  const opening = goal.shape === "top" ? (goal.outline === "hexagon" ? "tophex" : goal.outline === "rect" ? "toprect" : "top") : goal.shape === "rect" && goal.outline === "arch" ? "arch" : goal.shape;
  const openings: Record<string, Partial<FlightGoal>> = {
    hexagon: { shape: "hexagon" },
    rect: { shape: "rect" },
    arch: { shape: "rect", outline: "arch" },
    circle: { shape: "circle" },
    top: { shape: "top" },
    tophex: { shape: "top", outline: "hexagon" },
    toprect: { shape: "top", outline: "rect" },
  };
  const boxed = goal.shape === "rect" || opening === "toprect";

  const spinLabel = flat ? "Disc spin (RPM)" : spiral ? "Spiral spin (RPM)" : tumbling ? "Tumble (RPM, picture only)" : "Backspin (RPM, minus = topspin)";
  const spinValue = flat || spiral ? state.axisRpm : state.backRpm;
  const setSpin = (v: number) => change(flat || spiral ? { axisRpm: v } : { backRpm: v });

  return (
    <div>
      <h1>Flight</h1>
      <p className="lede">Test spin, angle and power with any game piece. It is a model: the real shooter will differ, so use it to compare ideas and then test them.</p>
      <div className="fl-games" role="group" aria-label="Game">
        {GOAL_GROUPS.map(({ game, goals }) => (
          <button key={game} aria-pressed={preset?.game === game} onClick={() => change(gamePatch(goals[0]!))}>
            {gameLabel(game)}
          </button>
        ))}
      </div>
      <div className="fl-grid">
        <div className="fl-side">
          <div className="card">
            <div className="fl-fields">
              <div className="wide">
                <PieceSelect piece={piece} onChange={choosePiece} />
              </div>
              {shape !== "football" && (
                <div className="wide">
                  <LieSelect piece={piece} lie={state.lie} onChange={(lie) => change({ lie })} label={tumbling ? "How it starts" : "How it leaves"} />
                </div>
              )}
              {shape === "football" && (
                <label className="wide">
                  Throw
                  <select value={state.footballThrow} onChange={(e) => change({ footballThrow: e.target.value === "endover" ? "endover" : e.target.value === "sideways" ? "sideways" : "spiral" })}>
                    <option value="spiral">Spiral (nose first)</option>
                    <option value="endover">End over end</option>
                    <option value="sideways">Sideways with backspin</option>
                  </select>
                </label>
              )}
              <label className="wide">
                Power
                <select value={state.power} onChange={(e) => change({ power: e.target.value === "wheels" ? "wheels" : "speed" })}>
                  <option value="speed">I set the exit speed</option>
                  <option value="wheels">Work it out from wheels</option>
                </select>
              </label>
              {state.power === "wheels" && (
                <>
                  <label className="wide">
                    Wheels
                    <select
                      value={state.wheels.mode}
                      onChange={(e) => setWheels({ mode: e.target.value === "two" ? "two" : e.target.value === "tilted" ? "tilted" : e.target.value === "side" ? "side" : "hood" })}
                    >
                      <option value="hood">One wheel + hood (or rail)</option>
                      <option value="two">Two wheels, below and above</option>
                      <option value="side">Two side wheels (flat pieces)</option>
                      <option value="tilted">Two tilted side wheels (for a spiral)</option>
                    </select>
                  </label>
                  {state.wheels.mode === "tilted" && <Field label="Wheel tilt (°)" value={state.wheels.tiltDeg} min={0} max={60} onChange={(v) => setWheels({ tiltDeg: v })} />}
                  <Field label="Wheel diameter (in)" value={state.wheels.wheelIn} min={0.5} max={16} step={0.25} onChange={(v) => setWheels({ wheelIn: v })} />
                  <Field label="Gear ratio (motor : wheel)" value={state.wheels.ratio} min={0.1} max={20} step={0.1} onChange={(v) => setWheels({ ratio: v })} />
                </>
              )}
              <label className="wide">
                Goal
                <select value={state.goalId} onChange={(e) => chooseGoal(e.target.value)}>
                  {GOAL_GROUPS.map(({ game, goals }) => (
                    <optgroup key={game} label={gameLabel(game)}>
                      {goals.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                  <option value="own">My own numbers (under Advanced)</option>
                </select>
              </label>
            </div>
            {wheel && (
              <p className="fl-notes" role="status">
                Estimate from the wheels: {wheel.speedFps.toFixed(1)} ft/s,{" "}
                {Math.abs(spinValue === 0 && !flat && !spiral ? 0 : flat || spiral ? wheel.axisRpm : wheel.backRpm).toFixed(0)} RPM spin
                {Math.abs(wheel.sideRpm) > 1 ? `, ${Math.abs(wheel.sideRpm).toFixed(0)} RPM sidespin` : ""} (exit speed is {(wheel.slip * 100).toFixed(0)}% of wheel surface speed).
              </p>
            )}
            {wheel?.warnings.map((w) => (
              <p key={w} className="il-bad">
                {w}
              </p>
            ))}
            {fitProblems.length > 0 && (
              <div role="status">
                {fitProblems.map((m) => (
                  <p key={m} className="il-bad">
                    {m}
                  </p>
                ))}
                <button onClick={fitLayout}>Fit the layout to this piece</button>
              </div>
            )}
            {tumbling && (
              <p className="fl-notes">
                Flown tumbling: drag from its average face (estimate), no lift, and it must fit the goal at its longest size ({(2 * half).toFixed(1)} in).
              </p>
            )}
            {flat && piece.id !== "disc-2013" && <p className="fl-notes">Lift and drag are scaled from flying disc numbers. A rough estimate for this piece.</p>}
            {preset && <p className="fl-notes">{preset.note}</p>}
          </div>

          <details className="card fl-advanced">
            <summary>Advanced</summary>
            <h4>Robot</h4>
            <div className="fl-fields">
              <Field label="Robot height (in, picture only)" value={state.robotHeightIn} min={5} max={80} onChange={(v) => change({ robotHeightIn: v })} />
              <Field label="Aim (°, left is plus)" value={state.aimDeg} min={-60} max={60} step={0.5} onChange={(v) => change({ aimDeg: v })} />
              <Field label="Robot left of goal (in)" value={state.offsetIn} min={-400} max={400} step={6} onChange={(v) => change({ offsetIn: v })} />
              <Field label="Driving toward goal (ft/s)" value={state.robotFwdFps} min={-25} max={25} step={0.5} onChange={(v) => change({ robotFwdFps: v })} />
              <Field label="Driving left (ft/s)" value={state.robotLeftFps} min={-25} max={25} step={0.5} onChange={(v) => change({ robotLeftFps: v })} />
            </div>
            <h4>Spin and attitude</h4>
            <div className="fl-fields">
              {shape === "ball" && state.power === "speed" && <Field label="Sidespin (RPM, plus curves left)" value={state.sideRpm} min={-20000} max={20000} step={50} wide onChange={(v) => change({ sideRpm: v })} />}
              {(flat || shape === "football") && <Field label={flat ? "Front edge raised (°)" : "Nose raised (°)"} value={state.noseDeg} min={-45} max={45} onChange={(v) => change({ noseDeg: v })} />}
              {flat && <Field label="Left edge raised (°)" value={state.rollDeg} min={-60} max={60} onChange={(v) => change({ rollDeg: v })} />}
              {state.power === "wheels" && <Field label="Exit speed share (0 = default)" value={state.wheels.slip} min={0} max={1.2} step={0.01} onChange={(v) => setWheels({ slip: v })} />}
              {shape === "ball" && state.power === "wheels" && <p className="fl-notes">Ball spin comes from the wheels.</p>}
            </div>
            <h4>Game piece</h4>
            <PieceFields piece={piece} onChange={choosePiece} feel={false} />
            <h4>Goal</h4>
            <div className="fl-fields">
              <label>
                Opening
                <select value={opening} onChange={(e) => setGoal({ outline: undefined, tiltDeg: undefined, ...openings[e.target.value] })}>
                  <option value="hexagon">Hexagon in a wall</option>
                  <option value="rect">Rectangle in a wall</option>
                  <option value="arch">Round-topped window</option>
                  <option value="circle">Circle in a wall</option>
                  <option value="top">Round, facing up</option>
                  <option value="tophex">Hexagon, facing up</option>
                  <option value="toprect">Rectangle, facing up</option>
                </select>
              </label>
              <Field
                label={goal.shape === "hexagon" || opening === "tophex" ? "Across, flat to flat (in)" : boxed ? "Width, side to side (in)" : "Diameter (in)"}
                value={goal.widthIn}
                min={4}
                max={200}
                step={0.5}
                onChange={(v) => setGoal({ widthIn: v })}
              />
              {boxed && <Field label={goal.shape === "top" ? "Front to back (in)" : "Height (in)"} value={goal.heightIn} min={4} max={200} step={0.5} onChange={(v) => setGoal({ heightIn: v })} />}
              <Field label={goal.shape === "top" ? "Rim height (in)" : "Centre height (in)"} value={goal.centreIn} min={5} max={300} step={0.25} onChange={(v) => setGoal({ centreIn: v })} />
              {goal.shape !== "top" && <Field label="Leaning back (°, 0 = upright wall)" value={goal.tiltDeg ?? 0} min={0} max={90} step={1} onChange={(v) => setGoal({ tiltDeg: v })} />}
              {goal.shape !== "top" && (
                <label className="fl-check">
                  <input type="checkbox" checked={goal.inner !== null} onChange={(e) => setGoal({ inner: e.target.checked ? { diaIn: 13, depthIn: 29.25, centreIn: goal.centreIn } : null })} />
                  Inner goal behind the opening
                </label>
              )}
              {goal.shape !== "top" && goal.inner && (
                <>
                  <Field label="Inner diameter (in)" value={goal.inner.diaIn} min={2} max={100} step={0.25} onChange={(v) => setGoal({ inner: { ...goal.inner!, diaIn: v } })} />
                  <Field label="Inner, how far behind (in)" value={goal.inner.depthIn} min={1} max={150} step={0.25} onChange={(v) => setGoal({ inner: { ...goal.inner!, depthIn: v } })} />
                  <Field label="Inner centre height (in)" value={goal.inner.centreIn} min={5} max={300} step={0.25} onChange={(v) => setGoal({ inner: { ...goal.inner!, centreIn: v } })} />
                </>
              )}
            </div>
            <h4>Air numbers</h4>
            <p className="fl-notes">"Measured" comes from a wind tunnel or flight test of something close. "Estimate" is a guess or a textbook value for a simpler shape.</p>
            {(Object.keys(FLIGHT_COEFS) as FlightCoefKey[]).map((k) => {
              const c = FLIGHT_COEFS[k];
              return (
                <div className="fl-coef" key={k}>
                  <label>
                    <span>
                      {c.label} <span className="muted">({c.kind})</span>
                    </span>
                    <Num value={state.coefs[k] ?? c.value} min={-90} max={1000} step={0.01} onChange={(v) => change({ coefs: { ...state.coefs, [k]: Math.max(-90, Math.min(1000, v)) } })} />
                  </label>
                  <div className="muted">{c.source}</div>
                </div>
              );
            })}
            {Object.keys(state.coefs).length > 0 && <button onClick={() => change({ coefs: {} })}>Put the air numbers back</button>}
          </details>
          <div className="fl-buttons">
            <button onClick={() => void copyLink()}>Copy link</button>
            <button onClick={() => setState({ ...defaultFlightState(), compare: state.compare })}>Reset</button>
          </div>
          <p className="fl-notes" role="status">
            {message || "Your settings are kept in this browser."}
          </p>
        </div>

        <div className="fl-side">
          <div className="card">
            <div className="fl-result" style={{ color: `color-mix(in srgb, ${resultColor(result.result)} 70%, var(--text-primary))` }} role="status">
              {resultText(result.result, input.goal)}
            </div>
            {errors.length > 0 && (
              <p className="fl-errline" role="status">
                {missed.length === 0 ? "All the error shots score." : missed.map((e) => `${e.cause}: ${MISS[e.result.result]}.`).join(" ")}
              </p>
            )}
            <RangeLine input={input} />
            <SideView shot={shot} compare={compare} errors={errors} index={play.index} robotHeightIn={state.robotHeightIn} />
            {errors.length > 0 && (
              <div className="fl-legend">
                {errors.map((e) => (
                  <span key={e.label}>
                    <i className={`fl-dash ${e.kind}`} style={{ borderColor: errorColor(e.kind) }} />
                    {e.kind === "angle" ? "Angle" : "Speed"} {e.label}: <span style={{ color: resultColor(e.result.result) }}>{resultText(e.result.result, input.goal)}</span>
                  </span>
                ))}
              </div>
            )}
            <PlayBar play={play} count={result.frames.length} time={result.frames[play.index]?.t ?? 0} />
            <p className="fl-notes">Grid in feet, 0 at the goal. The faint pieces are where it is every 0.125 s.</p>

            <div className="fl-sliders">
              {state.power === "speed" ? (
                <Slider label="Speed (ft/s)" value={state.speedFps} min={0} max={150} from={5} to={80} step={0.1} onChange={(v) => change({ speedFps: v })} />
              ) : (
                <>
                  <Slider
                    label={state.wheels.mode === "two" ? "Bottom motor RPM" : state.wheels.mode === "side" ? "Left motor RPM" : "Motor RPM"}
                    value={state.wheels.motorRpm}
                    min={0}
                    max={30000}
                    to={12000}
                    step={50}
                    onChange={(v) => setWheels({ motorRpm: v })}
                  />
                  {(state.wheels.mode === "two" || state.wheels.mode === "side") && (
                    <Slider label={state.wheels.mode === "two" ? "Top motor RPM" : "Right motor RPM"} value={state.wheels.motorRpm2} min={0} max={30000} to={12000} step={50} onChange={(v) => setWheels({ motorRpm2: v })} />
                  )}
                </>
              )}
              <Slider label="Angle up (°)" value={state.angleDeg} min={-10} max={89} from={0} to={85} step={0.5} onChange={(v) => change({ angleDeg: v })} />
              <Slider label="Distance to goal (ft)" value={state.distanceIn / 12} min={1} max={75} to={40} step={0.1} onChange={(v) => change({ distanceIn: v * 12 })} />
              <Slider label="Release height (in)" value={state.releaseIn} min={0} max={120} from={6} to={84} step={0.5} onChange={(v) => change({ releaseIn: v })} />
              {state.power === "speed" && <Slider label={spinLabel} value={spinValue} min={-20000} max={20000} from={-6000} to={6000} step={50} onChange={setSpin} />}
              <Slider label="Angle error ± (°)" value={state.errAngleDeg} min={0} max={10} step={0.25} onChange={(v) => change({ errAngleDeg: v })} />
              <Slider label="Speed error ± (ft/s)" value={state.errSpeedFps} min={0} max={5} step={0.1} onChange={(v) => change({ errSpeedFps: v })} />
              <label className="fl-air">
                <input type="checkbox" checked={state.air} onChange={(e) => change({ air: e.target.checked })} />
                Air drag and spin lift
              </label>
            </div>
            {!state.air && <p className="fl-notes">No air: the plain parabola. Real pieces fall short of it.</p>}

            <div className="il-tiles">
              <Tile k="Highest point" v={`${(result.apexIn / 12).toFixed(1)} ft`} />
              <Tile k={`${result.hit ? "Arrives" : "Ends"} ${result.arrivalDeg < -0.5 ? "still rising at" : "coming down at"}`} v={`${Math.abs(result.arrivalDeg).toFixed(0)}°`} />
              <Tile k="Time of flight" v={`${result.timeS.toFixed(2)} s`} />
              <Tile k="Speed on arrival" v={`${result.arrivalFps.toFixed(1)} ft/s`} />
              <Tile k="Spin" v={`${Math.abs(input.launch.axisRpm || input.launch.backRpm || input.launch.sideRpm).toFixed(0)} RPM`} />
              {result.hit && <Tile k={input.goal.inner && input.goal.shape !== "top" ? "Off centre at outer opening" : "Off centre at the goal"} v={`${Math.hypot(result.hit.left, result.hit.up).toFixed(1)} in`} />}
            </div>
            {spiral && result.stability !== null && (
              <p className="fl-notes">
                {result.attitude === "tumbles"
                  ? `Not enough spin: it tumbles (stability ${result.stability.toFixed(1)}, needs over 1).`
                  : `Spin holds it (stability ${result.stability.toFixed(1)}). Nose is ${result.noseOffDeg?.toFixed(0)}° off the path at the goal${(result.noseOffDeg ?? 0) > 20 ? ": it stays pointing up while the path drops." : ": it follows the path."}`}{" "}
                Estimate.
              </p>
            )}
            {flat && (
              <p className="fl-notes">
                {result.attitude === "tumbles" ? "Not enough spin: it tumbles." : result.attitude === "wobbles" ? "Low spin: it wobbles." : "Spin keeps it flat."} The slow curve a real disc makes late in flight is not modelled.
              </p>
            )}
            {input.goal.inner && input.goal.shape !== "top" && <p className="fl-notes">Past the outer opening the side walls of the goal are ignored. A shot that does not fit through the inner circle still counts OUTER.</p>}
            <TopView shot={shot} compare={compare} index={play.index} robotHeightIn={state.robotHeightIn} />
            <GoalView shot={shot} spread={spread} />
          </div>

          <div className="card">
            <h3>Compare</h3>
            <div className="fl-buttons">
              <button disabled={state.compare.length >= 3} onClick={() => change({ compare: [...state.compare, shotSettings] })}>
                Keep this shot
              </button>
              <span className="muted">Up to 3. Kept shots are the dashed lines.</span>
            </div>
            {compare.length > 0 && (
              <div className="il-table-wrap">
                <table className="il-table">
                  <thead>
                    <tr>
                      <th>Shot</th>
                      {mixed && <th>Piece</th>}
                      <th>ft/s</th>
                      <th>Angle</th>
                      <th>Spin</th>
                      <th>Result</th>
                      <th>Apex ft</th>
                      <th>Time s</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {[shot, ...compare].map((c, i) => (
                      <tr key={i} className={i === 0 ? "selected" : undefined}>
                        <td>{i === 0 ? "Now" : `Kept ${i}`}</td>
                        {mixed && <td>{(i === 0 ? piece : state.compare[i - 1]!.piece).name}</td>}
                        <td className="il-num">{c.input.launch.speedFps.toFixed(1)}</td>
                        <td className="il-num">{c.input.launch.angleDeg.toFixed(1)}°</td>
                        <td className="il-num">{Math.abs(c.input.launch.axisRpm || c.input.launch.backRpm || c.input.launch.sideRpm).toFixed(0)}</td>
                        <td style={{ color: resultColor(c.result.result) }}>{resultText(c.result.result, c.input.goal)}</td>
                        <td className="il-num">{(c.result.apexIn / 12).toFixed(1)}</td>
                        <td className="il-num">{c.result.timeS.toFixed(2)}</td>
                        <td>
                          {i > 0 && (
                            <>
                              <button onClick={() => change({ ...state.compare[i - 1]! })}>Load</button>{" "}
                              <button aria-label={`Remove kept shot ${i}`} onClick={() => change({ compare: state.compare.filter((_, j) => j !== i - 1) })}>
                                Remove
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <FindTool state={state} change={change} />
          <SpreadTool state={state} change={change} run={spread} onRun={(r) => setSpreadRun({ key: spreadKey, run: r })} />
          <MapTool state={state} change={change} />
        </div>
      </div>
    </div>
  );
}
