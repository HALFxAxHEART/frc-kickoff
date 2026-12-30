import {
  DEFAULT_SLIP,
  FEED_BENCHMARKS,
  feedRate,
  findPiece,
  gamePieceSchema,
  type FeedInput,
  type FeedResult,
  type GamePiece,
} from "@frckickoff/shared";
import { CalcShell, HowWorked, MOTOR_SOURCE, MotorFields, Warnings, knownMotor } from "../features/calc/CalcShell";
import { PieceFields, PieceSelect } from "../features/pieces/PiecePicker";
import { useSetupField } from "../features/sim/setup/SetupScope";
import { Assumptions, NumField, Stat } from "../features/sim/calcs/parts";
import { useWidth } from "../features/shot-labs/useWidth";
import "../features/shot-labs/shot-labs.css";

export function FeedRatePage() {
  return (
    <CalcShell
      tool="feedrate"
      title="Feed rate"
      lede="How many pieces a second get from the hopper to the goal. The slowest stage sets the rate, so fix that one first. Then see how long a volley takes and how many pieces that is in a match."
    >
      <Feed />
    </CalcShell>
  );
}

const DEFAULT_PIECE = findPiece("fuel-2026")!;

function Feed() {
  const [rawPiece, setPiece] = useSetupField<GamePiece>("piece", DEFAULT_PIECE);
  const [count, setCount] = useSetupField("hopper", 40);
  const [supply, setSupply] = useSetupField("supply", 10);
  const [lanes, setLanes] = useSetupField("lanes", 1);
  const [pitch, setPitch] = useSetupField("pitchIn", 7);
  const [feedFps, setFeedFps] = useSetupField("feedFps", 25);
  const [backing, setBacking] = useSetupField("backing", "driven");
  const [delay, setDelay] = useSetupField("delayS", 0.3);
  const [cycle, setCycle] = useSetupField("cycleS", 10);
  const [scoring, setScoring] = useSetupField("scoringS", 120);
  const [tol, setTol] = useSetupField("tolPct", 2);
  const [rpm, setRpm] = useSetupField("rpm", 3000);
  const [wheelIn, setWheelIn] = useSetupField("wheelIn", 4);
  const [factor, setFactor] = useSetupField("factor", DEFAULT_SLIP.hood);
  const [motor, setMotor] = useSetupField("motorId", "kraken-x60");
  const [motors, setMotors] = useSetupField("numMotors", 2);
  const [ratio, setRatio] = useSetupField("ratio", 1);
  const [limit, setLimit] = useSetupField("limitA", 40);
  const [wheelLb, setWheelLb] = useSetupField("wheelsLb", 1);
  const [flyLb, setFlyLb] = useSetupField("flyLb", 3.1);
  const [flyIn, setFlyIn] = useSetupField("flyIn", 4);

  const parsed = gamePieceSchema.safeParse(rawPiece);
  const piece = parsed.success ? parsed.data : DEFAULT_PIECE;
  const motorId = knownMotor(motor, "kraken-x60");
  const size = piece.lengthIn;
  const input: FeedInput = {
    hopperCount: count,
    supplyPerSec: supply,
    lanes: Math.min(10, Math.max(1, lanes)),
    pitchIn: pitch,
    feedFps,
    backing: backing === "still" ? "still" : "driven",
    startDelayS: delay,
    cycleS: cycle,
    scoringS: scoring,
    tolerancePct: tol,
    shooter: {
      style: "hood",
      pieceSizeIn: size,
      pieceMassLb: piece.weightLb,
      gapIn: size * 0.86,
      wheelDiameterIn: Math.max(0.5, wheelIn),
      wheelRpm: Math.max(1, rpm),
      secondWheelFraction: 1,
      slipFactor: factor,
      motorId,
      numMotors: motors,
      ratio: Math.max(0.1, ratio),
      currentLimitA: Math.max(5, limit),
      efficiency: 0.9,
      wheelsWeightLb: wheelLb,
      extraFlywheelLb: flyLb,
      extraFlywheelDiameterIn: flyIn,
    },
  };
  const r = feedRate(input);
  const slow = r.stages.find((s) => s.id === r.bottleneck)!;
  const next = r.stages.filter((s) => s.id !== r.bottleneck).reduce((a, b) => (b.perSec < a.perSec ? b : a));
  const secs = (s: number) => (Number.isFinite(s) ? `${s.toFixed(1)} s` : "never");

  return (
    <div>
      <div className="slab-layout">
        <div className="card slab-inputs">
          <h3>Pieces and cycle</h3>
          <PieceSelect piece={piece} onChange={setPiece} />
          {piece.id === "own" && <PieceFields piece={piece} onChange={setPiece} feel={false} />}
          <div className="field-row">
            <NumField label="Pieces carried per cycle" value={count} onChange={setCount} step={1} min={0} />
            <NumField label="Cycle time without the volley (s)" value={cycle} onChange={setCycle} step={0.5} min={0} />
            <NumField label="Match time spent cycling (s)" value={scoring} onChange={setScoring} step={5} min={0} />
          </div>
          <h3>Hopper and feeder</h3>
          <NumField label="Hopper and indexer delivers (pieces/s)" value={supply} onChange={setSupply} step={0.5} min={0} hint="Count it on video over several seconds. 10 is our placeholder estimate." />
          <div className="field-row">
            <NumField label="Lanes side by side" value={lanes} onChange={setLanes} step={1} min={1} max={10} />
            <NumField label="Spacing in a lane (in)" value={pitch} onChange={setPitch} step={0.5} min={0.5} hint={`Piece: ${size.toFixed(2)} in`} />
            <NumField label="Feeder surface speed (ft/s)" value={feedFps} onChange={setFeedFps} step={1} min={0} />
            <NumField label="Trigger to first shot (s)" value={delay} onChange={setDelay} step={0.05} min={0} />
          </div>
          <div className="field">
            <label htmlFor="fr-back">Other side of the feeder</label>
            <select id="fr-back" value={backing} onChange={(e) => setBacking(e.target.value)}>
              <option value="driven">Driven or slides: piece moves at roller speed</option>
              <option value="still">Fixed wall it rolls on: half roller speed</option>
            </select>
          </div>
          <h3>Shooter (one wheel and hood)</h3>
          <div className="field-row">
            <NumField label="Wheel RPM" value={rpm} onChange={setRpm} step={100} min={1} />
            <NumField label="Wheel diameter (in)" value={wheelIn} onChange={setWheelIn} step={0.5} min={1} />
            <NumField label="Exit factor (estimate)" value={factor} onChange={setFactor} step={0.01} min={0.05} max={0.5} />
            <NumField label="Ready again within (% RPM)" value={tol} onChange={setTol} step={0.5} min={0} max={20} />
          </div>
          <MotorFields motorId={motorId} numMotors={motors} onMotor={setMotor} onCount={setMotors} />
          <div className="field-row">
            <NumField label="Motor turns per wheel turn" value={ratio} onChange={setRatio} step={0.1} min={0.1} />
            <NumField label="Current limit per motor (A)" value={limit} onChange={setLimit} step={5} min={5} />
          </div>
          <div className="field-row">
            <NumField label="All wheels (lb)" value={wheelLb} onChange={setWheelLb} step={0.25} min={0} />
            <NumField label="Added flywheel (lb)" value={flyLb} onChange={setFlyLb} step={0.25} min={0} />
            <NumField label="Flywheel diameter (in)" value={flyIn} onChange={setFlyIn} step={0.5} min={0} />
          </div>
        </div>

        <div className="slab-out">
          <div className="card">
            <div className="slab-big">
              <Stat label="Rate" value={`${r.perSec.toFixed(1)} /s`} tone="accent" />
              <Stat label={`Volley of ${Math.round(count)}`} value={secs(r.volleyS)} />
              <Stat label="Pieces per match" value={String(r.perMatch)} sub={`${r.cycles} full cycles of ${secs(r.fullCycleS)}`} tone="accent" />
            </div>
            <p>
              <strong>Bottleneck: {slow.label.toLowerCase()}</strong> at {slow.perSec.toFixed(1)} per second. The next limit is the {next.label.toLowerCase()} at {next.perSec.toFixed(1)}.
            </p>
            <StageBars result={r} />
            <Path lanes={input.lanes} pitchIn={r.pitchIn} sizeIn={size} />
          </div>
          <Warnings list={r.warnings} />
          <div className="card">
            <div className="calc-stats">
              <Stat label="Time to empty the hopper" value={secs(r.emptyS)} />
              <Stat label="Wheel recovery per volley" value={`${(r.recoveryS * 1000).toFixed(0)} ms`} sub={input.lanes > 1 ? `${input.lanes} pieces at once` : "one piece"} />
              <Stat label="Wheel speed drop" value={`${r.droopPct.toFixed(1)} %`} />
              <Stat label="Piece speed into the shooter" value={`${r.pieceSpeedFps.toFixed(1)} ft/s`} />
            </div>
          </div>
          <div className="card">
            <h3>Rates real teams reported (2026 fuel)</h3>
            {[...FEED_BENCHMARKS.map((b) => ({ key: b.team, name: `${b.team}, ${b.year}: ${b.setup}`, perSec: b.perSec, shown: b.shown, note: b.source, you: false })), { key: "you", name: "Your numbers", perSec: r.perSec, shown: r.perSec.toFixed(1), note: "This page's estimate", you: true }]
              .sort((a, b) => b.perSec - a.perSec)
              .map((b) => (
                <Bar key={b.key} label={b.name} value={`${b.shown} /s`} fraction={b.perSec / Math.max(FEED_BENCHMARKS[0]!.perSec, r.perSec)} className={b.you ? "you" : ""} note={b.note} />
              ))}
            <p className="muted">
              These are mostly team claims or forum counts, measured in different ways, and a first burst reads higher than a full hopper. Bars for a range use its middle. Sources: team knowledge base, shooter
              chapter sections 5 and 11.1, intake chapter section 11.2.
            </p>
          </div>
        </div>
      </div>

      <HowWorked>
        <pre>{`feeder rate   = lanes × piece speed ÷ spacing
piece speed   = roller surface speed (half of it if the piece rolls on a fixed wall)
shooter rate  = lanes ÷ time for the wheel to get back within tolerance
rate          = the slowest of hopper, feeder and shooter
volley        = pieces ÷ rate + trigger delay
cycles        = whole cycles that fit: match time ÷ (cycle time + volley)`}</pre>
        <Assumptions>
          <li>All lanes hit the wheel at the same moment, which is the worst case for speed drop.</li>
          <li>Wheel inertia is worked out from the weights as solid discs. About half of the energy the wheel loses ends up in the piece. Motor at 12 V with 90 % efficiency (estimate), no battery sag.</li>
          <li>Jams and gaps are not modelled. Real sustained rates are often well under the calculated ones.</li>
          <li>Pieces per match counts whole cycles only and assumes every piece carried is shot. It is not pieces scored.</li>
          <li>{MOTOR_SOURCE}</li>
        </Assumptions>
      </HowWorked>
    </div>
  );
}

function Bar({ label, value, fraction, className = "", note }: { label: string; value: string; fraction: number; className?: string; note?: string }) {
  return (
    <div className={`slab-bar ${className}`}>
      <div className="slab-bar-head">
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="slab-bar-track">
        <div style={{ width: `${Math.max(0, Math.min(1, fraction)) * 100}%` }} />
      </div>
      {note && <div className="slab-bar-note">{note}</div>}
    </div>
  );
}

function StageBars({ result }: { result: FeedResult }) {
  // a very fast stage would squash the others, so the scale stops at four times the bottleneck
  const max = Math.max(...result.stages.map((s) => s.perSec));
  const scale = result.perSec > 0 ? Math.min(max, result.perSec * 4) : max;
  return (
    <>
      {result.stages.map((s) => (
        <Bar
          key={s.id}
          label={`${s.label}${s.id === result.bottleneck ? " (bottleneck)" : ""}`}
          value={`${s.perSec.toFixed(1)} /s${s.perSec > scale * 1.0001 ? " (off scale)" : ""}`}
          fraction={scale > 0 ? s.perSec / scale : 0}
          className={s.id === result.bottleneck ? "slow" : ""}
        />
      ))}
    </>
  );
}

/** Pieces in the feeder, to scale: their spacing along each lane, then the shooter wheel. */
function Path({ lanes, pitchIn, sizeIn }: { lanes: number; pitchIn: number; sizeIn: number }) {
  const [box, width] = useWidth();
  const n = Math.round(Math.max(1, lanes));
  const shown = 4;
  const lengthIn = pitchIn * shown + sizeIn * 1.5;
  const scale = Math.min((width - 60) / lengthIn, 140 / (n * sizeIn * 1.15));
  const laneH = sizeIn * 1.15 * scale;
  const height = n * laneH + 34;
  const wheelX = width - 34;
  return (
    <div ref={box}>
      <svg className="slab-svg" height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Top view of the feeder: ${n} lanes, pieces ${pitchIn.toFixed(1)} inches apart`}>
        {Array.from({ length: n }, (_, lane) =>
          Array.from({ length: shown }, (_, i) => <circle key={`${lane}-${i}`} cx={wheelX - 16 - (sizeIn / 2 + i * pitchIn) * scale} cy={4 + laneH * (lane + 0.5)} r={(sizeIn / 2) * scale} className="slab-virtual" />),
        )}
        <rect x={wheelX - 8} y={4} width={16} height={n * laneH} rx={4} className="slab-robot" />
        <text x={wheelX + 8} y={height - 6} textAnchor="end">shooter wheel</text>
        <text x={4} y={height - 6}>hopper side, {pitchIn.toFixed(1)} in apart</text>
      </svg>
    </div>
  );
}
