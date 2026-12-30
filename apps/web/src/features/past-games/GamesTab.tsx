import { PAST_GAMES, type PastGame } from "@frckickoff/shared";
import { Source } from "./Source";

export function GamesTab() {
  return (
    <>
      <h2>Side by side</h2>
      <div className="card table-scroll">
        <table>
          <thead>
            <tr>
              <th>Season</th>
              <th>What set the cycle time</th>
              <th>A good district robot (8th best)</th>
              <th>Champions</th>
            </tr>
          </thead>
          <tbody>
            {PAST_GAMES.map((g) => (
              <tr key={g.year}>
                <td>
                  <strong>{g.year}</strong> {g.name}
                </td>
                <td>{g.bottleneck}</td>
                <td>{g.goodDistrictRobot}</td>
                <td>{g.champions.join("; ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Source text="Knowledge base ch. 21 sections 1.4 and 4.8; ch. 13 section 2" />
      </div>
      <h2>Season by season</h2>
      <p className="muted">Open a season for the details. Newest first.</p>
      {[...PAST_GAMES].reverse().map((g, i) => (
        <GameCard key={g.year} game={g} open={i === 0} />
      ))}
    </>
  );
}

function GameCard({ game, open }: { game: PastGame; open: boolean }) {
  const rows: readonly (readonly [string, string])[] = [
    ["Game piece", game.piece],
    ["Field", game.field],
    ["Points at the top level", game.topPoints],
    ["What won", game.won],
    ["Looked good at kickoff, then failed", game.failed],
    ["Endgame", game.endgame],
    ["Champions", game.champions.join("; ")],
  ];
  return (
    <details className="card pg-game" open={open}>
      <summary>
        <span className="pg-year">{game.year}</span>
        <span>
          <strong>{game.name}</strong>
          <span className="pg-task">{game.task}</span>
        </span>
      </summary>
      <dl>
        {rows.map(([term, text]) => (
          <div key={term}>
            <dt>{term}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
      <p className="pg-lesson">
        <strong>Lesson for a new game:</strong> {game.lesson}
      </p>
      <Source text={game.source} />
    </details>
  );
}
