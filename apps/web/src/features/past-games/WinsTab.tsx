import { Link } from "react-router-dom";
import { PAST_CHARTS, GAME_FEATURE_GROUPS, PAST_FINDINGS, isGameFeatureId, matchPastGames, matchArchPatterns, type GameFeature, type GameFeatureId } from "@frckickoff/shared";
import { useInstantParams } from "../../lib/useInstantParams";
import { BarChart } from "./BarChart";
import { Source } from "./Source";

export function WinsTab() {
  return (
    <>
      <Matcher />
      <h2>What the numbers say</h2>
      <div className="pg-grid">
        {PAST_CHARTS.map((c) => (
          <BarChart key={c.id} series={c} />
        ))}
      </div>
      <div className="pg-grid">
        {PAST_FINDINGS.map((f) => (
          <article key={f.title} className="card">
            <h3>{f.title}</h3>
            <p>{f.body}</p>
            <Source text={f.source} />
          </article>
        ))}
      </div>
    </>
  );
}

function Matcher() {
  const [params, setParams] = useInstantParams();
  const ticked = new Set<GameFeatureId>((params.get("f") ?? "").split(",").filter(isGameFeatureId));
  const toggle = (id: GameFeatureId) => {
    setParams((now) => {
      const next = new Set((now.get("f") ?? "").split(",").filter(isGameFeatureId));
      if (!next.delete(id)) next.add(id);
      if (next.size) now.set("f", [...next].join(","));
      else now.delete("f");
    });
  };
  const games = matchPastGames(ticked).slice(0, 3);
  const patterns = matchArchPatterns(ticked).slice(0, 4);

  return (
    <section aria-labelledby="pg-match">
      <h2 id="pg-match">New game? Match it</h2>
      <p className="muted">Tick what the new game has. You get the closest past games and robot layouts, with the reasons.</p>
      <div className="pg-match">
        <div className="card">
          {GAME_FEATURE_GROUPS.map((g) => (
            <fieldset key={g.label}>
              <legend>{g.label}</legend>
              {g.features.map((f) => (
                <label key={f.id} className="pg-check">
                  <input type="checkbox" checked={ticked.has(f.id)} onChange={() => toggle(f.id)} /> {f.label}
                </label>
              ))}
            </fieldset>
          ))}
          {ticked.size > 0 && (
            <button type="button" onClick={() => setParams((now) => now.delete("f"))}>
              Clear
            </button>
          )}
        </div>
        <div aria-live="polite">
          {ticked.size === 0 ? (
            <p className="card muted">Nothing ticked yet. Try "A ball", "Dozens" and "Throw or shoot".</p>
          ) : (
            <>
              <div className="card">
                <h3>Most similar past games</h3>
                {games.length === 0 && <p>No past game shares those features.</p>}
                {games.map((m) => (
                  <Result key={m.item.year} title={`${m.item.year} ${m.item.name}`} score={m.score} matched={m.matched} missed={m.missed} note={m.item.lesson} />
                ))}
              </div>
              <div className="card">
                <h3>Layouts to look at first</h3>
                {patterns.length === 0 && <p>No layout is called for by those features alone.</p>}
                {patterns.map((m) => (
                  <Result
                    key={m.item.id}
                    title={`${m.item.id}: ${m.item.name}`}
                    to={`?tab=patterns#${m.item.id}`}
                    score={m.score}
                    matched={m.matched}
                    missed={m.missed}
                    note={m.item.difficulty === null ? "An add-on to another layout." : `Build difficulty ${m.item.difficulty} of 5.`}
                  />
                ))}
                <p>
                  Whatever matches, start by checking <Link to="?tab=patterns#P1">P1</Link>: the simplest robot that can play.
                </p>
              </div>
            </>
          )}
          <p className="pg-source">
            How the score works (our own simple rule): piece shape, scoring method and "dozens" count 3, how many and scoring heights or spots count 2, field and endgame count 1. The score is the share of your ticked weight that the game or layout has. It is a starting point for discussion, not a design decision. Features come from knowledge base ch. 21 sections 4 and 5.
          </p>
        </div>
      </div>
    </section>
  );
}

function Result({ title, to, score, matched, missed, note }: { title: string; to?: string; score: number; matched: readonly GameFeature[]; missed: readonly GameFeature[]; note: string }) {
  return (
    <div className="pg-result">
      <div className="pg-result-head">
        <strong>{to ? <Link to={to}>{title}</Link> : title}</strong>
        <span className="pg-score">{score}%</span>
      </div>
      <div className="pg-meter" aria-hidden="true">
        <span style={{ width: `${score}%` }} />
      </div>
      <p>
        <strong>Shares:</strong> {matched.map((f) => f.label).join("; ")}
      </p>
      {missed.length > 0 && <p className="muted">Does not have: {missed.map((f) => f.label).join("; ")}</p>}
      <p className="muted">{note}</p>
    </div>
  );
}
