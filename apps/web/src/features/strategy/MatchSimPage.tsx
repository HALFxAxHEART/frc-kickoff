import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  emptyRobot,
  rankingPointsEarned,
  simulateAlliance,
  teleopPieces,
  type AllianceResult,
  type GameBreakdown,
  type RobotAbility,
} from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { NumInput, fmt } from "./fields";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

export function MatchSimPage() {
  return (
    <Frame
      title="Match score simulator"
      lede="Put three robots on an alliance, say what each one can do, and see the expected score, the ranking points and which bonus point is closest to being missed. Set up a second alliance to compare."
      footer="This is an average match: every robot does exactly what is typed, scaled by its reliability. It does not roll dice, so a bonus point shown as 'met' can still be missed on a bad match. The scoring table and thresholds come from the game data, so next year's game drops in on kickoff day."
    >
      {(workspace) => <MatchSim workspace={workspace} />}
    </Frame>
  );
}

function newAlliance(name: string, game: GameBreakdown) {
  return {
    kind: "alliance" as const,
    name,
    robots: [1, 2, 3].map((n) => ({ ...emptyRobot(`Robot ${n}`), cycles: Object.fromEntries(game.scoringActions.filter((a) => a.cycleable).map((a) => [a.id, { auto: 0, teleopMode: "pieces" as const, teleop: 0 }])) })),
  };
}

function MatchSim({ workspace }: { workspace: string }) {
  const trpc = useTRPC();
  const { data: game, error: gameError } = useQuery(trpc.game.current.queryOptions());
  const api = useStrategy(workspace, ["alliance"]);
  const [params, setParams] = useSearchParams();
  const alliances = api.of("alliance");
  const levels = game?.eventLevels ?? [];
  const level = levels.find((l) => l.id === params.get("level"))?.id ?? levels[0]?.id ?? "";

  const pick = (key: "a" | "b", fallbackIndex: number): SItem<"alliance"> | undefined =>
    alliances.find((x) => x.id === params.get(key)) ?? alliances[fallbackIndex];
  const a = pick("a", 0);
  const b = pick("b", 1) !== a ? pick("b", 1) : undefined;
  const setParam = (k: string, v: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set(k, v);
      return next;
    });

  if (gameError) return <p className="error">Could not load the game data: {gameError.message}</p>;
  if (!game) return <p className="muted">Loading…</p>;
  if (game.scoringActions.length === 0) {
    return <div className="card st-empty">The scoring table for {game.year} is not loaded yet. It is filled in on kickoff day.</div>;
  }

  const resA = a ? simulateAlliance(game, a.data.robots, level) : null;
  const resB = b ? simulateAlliance(game, b.data.robots, level) : null;

  async function add() {
    if (!game) return;
    const item = await api.create(newAlliance(`Alliance ${alliances.length + 1}`, game));
    if (item) setParam(a && !b ? "b" : "a", item.id);
  }

  return (
    <>
      <p className="muted st-small">
        Points, match phases and bonus point rules for this game are on the <Link to="/game">Game page</Link>.
      </p>
      <div className="st-bar">
        <button className="primary" onClick={() => void add()}>
          New alliance setup
        </button>
        {levels.length > 0 && (
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="lvl">Bonus point thresholds for</label>
            <select id="lvl" value={level} onChange={(e) => setParam("level", e.target.value)}>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <ApiError api={api} />
      {api.loading && <p className="muted">Loading…</p>}
      {!api.loading && alliances.length === 0 && <div className="card st-empty">No alliance setups yet. Add one to start.</div>}

      {resA && resB && a && b && <Comparison game={game} a={a.data.name} b={b.data.name} resA={resA} resB={resB} />}

      <div className="st-two">
        <Side label="A" game={game} api={api} all={alliances} item={a} result={resA} other={resB} onPick={(id) => setParam("a", id)} />
        <Side label="B" game={game} api={api} all={alliances} item={b} result={resB} other={resA} onPick={(id) => setParam("b", id)} />
      </div>
    </>
  );
}

/** The bonus point that would slip first, or (when none are met) the one nearest to being met. */
function riskText(r: AllianceResult): string {
  if (r.closest) return `${r.closest.label}: met by ${fmt(r.closest.margin, 0)} (${fmt(r.closest.value, 0)} of ${r.closest.threshold})`;
  if (r.nearestMiss) return `None met. Nearest: ${r.nearestMiss.label}, short by ${fmt(-r.nearestMiss.margin, 0)}`;
  return "—";
}

/** Every bonus point the alliance is expected to miss, with how far short it is. */
function missedText(r: AllianceResult): string {
  const missed = r.bonus.filter((b) => !b.met);
  if (missed.length === 0) return "None";
  return missed.map((b) => `${b.label}: short by ${fmt(-b.margin, 0)} ${b.measure === "count" ? "pieces" : "points"}`).join("; ");
}

function Comparison({ game, a, b, resA, resB }: { game: GameBreakdown; a: string; b: string; resA: AllianceResult; resB: AllianceResult }) {
  const diff = resA.total - resB.total;
  const rpA = rankingPointsEarned(game, resA, resB.total);
  const rpB = rankingPointsEarned(game, resB, resA.total);
  return (
    <div className="card">
      <h3 style={{ marginTop: 0 }}>Side by side</h3>
      <div className="st-table-wrap">
        <table>
          <thead>
            <tr>
              <th></th>
              <th>A: {a || "(unnamed)"}</th>
              <th>B: {b || "(unnamed)"}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Expected score</td>
              <td>{fmt(resA.total)}</td>
              <td>{fmt(resB.total)}</td>
            </tr>
            <tr>
              <td>Ranking points (against each other)</td>
              <td>{rpA.total}</td>
              <td>{rpB.total}</td>
            </tr>
            <tr>
              <td>Bonus point closest to being missed</td>
              <td>{riskText(resA)}</td>
              <td>{riskText(resB)}</td>
            </tr>
            <tr>
              <td>Bonus points missed</td>
              <td>{missedText(resA)}</td>
              <td>{missedText(resB)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p style={{ marginBottom: 0 }}>
        {Math.abs(diff) < 0.05 ? "The two setups are expected to tie." : `${diff > 0 ? "A" : "B"} is expected to score ${fmt(Math.abs(diff))} more points.`}
      </p>
    </div>
  );
}

interface SideProps {
  label: string;
  game: GameBreakdown;
  api: StrategyApi;
  all: SItem<"alliance">[];
  item: SItem<"alliance"> | undefined;
  result: AllianceResult | null;
  other: AllianceResult | null;
  onPick: (id: string) => void;
}

function Side({ label, game, api, all, item, result, other, onPick }: SideProps) {
  if (!item || !result) {
    return (
      <div className="card st-empty">
        {label}: {all.length ? "pick or add a setup" : "no setup"}
      </div>
    );
  }
  const d = item.data;
  const rp = other ? rankingPointsEarned(game, result, other.total) : null;
  const setRobot = (i: number, patch: Partial<RobotAbility>) =>
    api.update(item, { robots: d.robots.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <div className="st-list">
      <div className="card" style={{ margin: 0 }}>
        <div className="st-head">
          <h3 style={{ margin: 0 }}>Alliance {label}</h3>
          <button className="icon-btn" aria-label={`Delete alliance ${label}`} onClick={() => window.confirm("Delete this alliance setup?") && api.remove(item.id)}>
            ×
          </button>
        </div>
        <div className="st-grid st-grid-wide" style={{ marginTop: 8 }}>
          <div className="field">
            <label>Saved setup</label>
            <select value={item.id} onChange={(e) => onPick(e.target.value)}>
              {all.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.data.name || "(unnamed)"}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Name</label>
            <EditText value={d.name} onCommit={(name) => api.update(item, { name })} placeholder="Setup name" />
          </div>
        </div>
      </div>

      <Result game={game} result={result} rp={rp} />

      {d.robots.map((r, i) => (
        <RobotCard key={i} game={game} robot={r} onChange={(patch) => setRobot(i, patch)} />
      ))}
    </div>
  );
}

function Result({ game, result, rp }: { game: GameBreakdown; result: AllianceResult; rp: ReturnType<typeof rankingPointsEarned> | null }) {
  return (
    <div className="card st-sticky" style={{ margin: 0 }}>
      <div className="st-grid">
        <div>
          <div className="muted st-small">Expected score</div>
          <div className="st-big">{fmt(result.total)}</div>
          <div className="muted st-small">
            auto {fmt(result.autoPoints)} · teleop {fmt(result.teleopPoints)}
          </div>
        </div>
        <div>
          <div className="muted st-small">Ranking points</div>
          <div className="st-big">{rp ? rp.total : "—"}</div>
          <div className="muted st-small">{rp ? `${rp.win} for the match + ${rp.bonus} bonus` : "set up the other side too (win and tie points need an opponent)"}</div>
        </div>
      </div>
      {result.bonus.length > 0 && (
        <div className="st-bars" style={{ marginTop: 10 }}>
          {result.bonus.map((b) => {
            const pct = Math.min(100, (b.value / b.threshold) * 100);
            const closest = result.closest?.id === b.id;
            const nearest = result.nearestMiss?.id === b.id;
            return (
              <div key={b.id}>
                <div className="st-head st-small">
                  <span>
                    <strong>{b.label}</strong>: {fmt(b.value, 0)} of {b.threshold} {b.measure === "count" ? "pieces" : "points"}
                  </span>
                  <span className={b.met ? "st-pass" : "st-fail"}>{b.met ? `met, ${fmt(b.margin, 0)} to spare` : `short by ${fmt(-b.margin, 0)}`}</span>
                </div>
                <div className="st-bar-track" aria-hidden="true">
                  <div className={`st-bar-fill ${b.met ? "good" : "bad"}`} style={{ width: `${pct}%` }} />
                </div>
                {closest && <div className="muted st-small">Closest to being missed (thinnest margin of the ones met)</div>}
                {nearest && !result.closest && <div className="muted st-small">Nearest to being met</div>}
              </div>
            );
          })}
        </div>
      )}
      {game.bonusRankingPoints === undefined && <p className="muted st-small">No bonus ranking points in the game data yet.</p>}
    </div>
  );
}

function RobotCard({ game, robot, onChange }: { game: GameBreakdown; robot: RobotAbility; onChange: (patch: Partial<RobotAbility>) => void }) {
  const cycleable = game.scoringActions.filter((a) => a.cycleable);
  const oneTime = game.scoringActions.filter((a) => !a.cycleable);
  const autoOnes = oneTime.filter((a) => a.pointsAuto !== undefined);
  const endOnes = oneTime.filter((a) => a.pointsTeleop !== undefined);
  const setCycle = (id: string, patch: Partial<RobotAbility["cycles"][string]>) =>
    onChange({ cycles: { ...robot.cycles, [id]: { auto: 0, teleopMode: "pieces", teleop: 0, ...robot.cycles[id], ...patch } } });
  return (
    <div className="st-row">
      <div className="st-grid">
        <div className="field">
          <label>Robot</label>
          <EditText value={robot.name} onCommit={(name) => onChange({ name })} placeholder="Team number or name" />
        </div>
        <div className="field">
          <label>Reliability %</label>
          <NumInput ariaLabel="Reliability percent" min={0} max={100} value={robot.reliabilityPct} onCommit={(v) => onChange({ reliabilityPct: v ?? 0 })} />
        </div>
      </div>
      {cycleable.map((a) => {
        const c = robot.cycles[a.id] ?? { auto: 0, teleopMode: "pieces" as const, teleop: 0 };
        const pieces = teleopPieces(game, a, c.teleopMode, c.teleop);
        return (
          <div key={a.id} className="st-grid st-grid-wide">
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <strong>{a.label}</strong>{" "}
              <span className="muted st-small">
                ({a.pointsAuto ?? 0} auto / {a.pointsTeleop ?? 0} teleop each)
              </span>
            </div>
            <div className="field">
              <label>Auto pieces</label>
              <NumInput ariaLabel={`${a.label} auto pieces`} min={0} max={500} value={c.auto} onCommit={(v) => setCycle(a.id, { auto: v ?? 0 })} />
            </div>
            <div className="field">
              <label>Teleop given as</label>
              <select value={c.teleopMode} onChange={(e) => setCycle(a.id, { teleopMode: e.target.value === "cycle" ? "cycle" : "pieces" })}>
                <option value="pieces">Pieces per match</option>
                <option value="cycle">Seconds per cycle</option>
              </select>
            </div>
            <div className="field">
              <label>{c.teleopMode === "pieces" ? "Pieces" : "Seconds per cycle"}</label>
              <NumInput ariaLabel={`${a.label} teleop`} min={0} max={5000} value={c.teleop} onCommit={(v) => setCycle(a.id, { teleop: v ?? 0 })} />
            </div>
            {c.teleopMode === "cycle" && c.teleop > 0 && (
              <div className="muted st-small" style={{ gridColumn: "1 / -1" }}>
                {a.activeSecondsTeleop !== undefined ? `Only ${a.activeSecondsTeleop} s of teleop count for this` : "The whole teleop period counts"}, so {pieces} pieces.
              </div>
            )}
          </div>
        );
      })}
      {autoOnes.length > 0 && (
        <div>
          <label>Does in auto</label>
          {autoOnes.map((a) => (
            <label key={a.id} className="st-check">
              <input
                type="checkbox"
                checked={robot.autoActions.includes(a.id)}
                onChange={(e) => onChange({ autoActions: e.target.checked ? [...robot.autoActions, a.id] : robot.autoActions.filter((x) => x !== a.id) })}
              />
              <span>
                {a.label} ({a.pointsAuto} pts{a.maxRobotsAuto ? `, only ${a.maxRobotsAuto} robots count` : ""})
              </span>
            </label>
          ))}
        </div>
      )}
      {endOnes.length > 0 && (
        <div className="field">
          <label>End of the match</label>
          <select value={robot.endgame} onChange={(e) => onChange({ endgame: e.target.value })}>
            <option value="">Nothing</option>
            {endOnes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} ({a.pointsTeleop} pts)
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

