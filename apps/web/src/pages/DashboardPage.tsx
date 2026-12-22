import { Suspense, lazy } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  KICKOFF_DATE,
  SEASON_YEAR,
  buildWeekNumber,
  countdowns,
  formatDay,
  formatRange,
  preseasonTasksThisWeek,
  seasonPhase,
  weekBounds,
  weekFor,
  type Countdown,
} from "@frckickoff/shared";
import { useTRPC } from "../lib/trpc";
import { NAV_GROUPS } from "../nav";
import { useToday } from "../features/season/useToday";

// Meeting times, places and the day plan are private: with the flag off this module is never loaded or bundled.
const NextMeetingCard = import.meta.env.VITE_SHOW_MEETING_DETAILS === "true"
  ? lazy(() => import("../features/season/NextMeetingCard").then((m) => ({ default: m.NextMeetingCard })))
  : null;

const LONG_DATE = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });

/** "2027-01-09" parsed as a local date, only for printing the long form of today. */
function longDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return LONG_DATE.format(new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

function countdownText(c: Countdown): string {
  if (c.state === "today") return c.endDate === c.date ? "Today" : "Starts today";
  if (c.state === "now") return "Happening now";
  if (c.state === "done") return "Done";
  if (c.daysUntil === 1) return "Tomorrow";
  return `${c.daysUntil} days`;
}

function CountdownStrip({ today }: { today: string }) {
  const rows = countdowns(today);
  return (
    <div className="countdowns" role="list">
      {rows.map((c) => (
        <div key={c.key} role="listitem" className={"countdown " + c.state}>
          <div className="countdown-label">{c.label}</div>
          <div className="countdown-value">{countdownText(c)}</div>
          <div className="countdown-date">
            {formatRange(c.date, c.endDate)}
            {c.note ? ` · ${c.note}` : ""}
          </div>
        </div>
      ))}
    </div>
  );
}

function ThisWeek({ today }: { today: string }) {
  const phase = seasonPhase(today);
  if (phase === "preseason") {
    const { start, end } = weekBounds(today);
    const tasks = preseasonTasksThisWeek(today);
    return (
      <div className="card">
        <h3>This week: pre-season</h3>
        <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>
          {formatRange(start, end)} · getting ready so kickoff day is spent on the game
        </p>
        {tasks.length > 0 ? (
          <ul className="goal-list">
            {tasks.map((t) => (
              <li key={t.name}>
                <span className="badge">{t.area}</span> {t.name}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted" style={{ margin: 0 }}>Nothing is scheduled this week.</p>
        )}
      </div>
    );
  }
  const week = weekFor(today);
  if (!week) {
    return (
      <div className="card">
        <h3>This week</h3>
        <p className="muted" style={{ margin: 0 }}>The 2027 season is over. See the <Link to="/season">season timeline</Link> for how it went.</p>
      </div>
    );
  }
  return (
    <div className="card">
      <h3>This week: {week.name}</h3>
      <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>{formatRange(week.start, week.end)}</p>
      <p style={{ margin: "0 0 8px" }}><strong>Goal:</strong> {week.goal}</p>
      {week.gate && <p style={{ margin: 0 }}><strong>Check by the end of the week:</strong> {week.gate}</p>}
    </div>
  );
}

function StatusLine({ today }: { today: string }) {
  const phase = seasonPhase(today);
  const n = buildWeekNumber(today);
  if (phase === "preseason") {
    const left = countdowns(today).find((c) => c.key === "kickoff")?.daysUntil ?? 0;
    return (
      <>
        <span className="status-big">{left === 1 ? "1 day" : `${left} days`}</span> until kickoff on <span className="nowrap">{formatDay(KICKOFF_DATE)}</span>
      </>
    );
  }
  if (phase === "kickoff-weekend") return <><span className="status-big">Kickoff weekend</span> is here</>;
  if (phase === "over") return <><span className="status-big">Season over</span></>;
  // Build Weeks 1-6 are the build; after that the plan just counts weeks (Week 7 is FRC Week 0)
  return (
    <>
      <span className="status-big">{n !== null && n <= 6 ? `Build week ${n}` : `Week ${n}`}</span> of the season
    </>
  );
}

export function DashboardPage() {
  const trpc = useTRPC();
  const today = useToday();
  const { data: game } = useQuery(trpc.game.current.queryOptions());
  const toolGroups = NAV_GROUPS.filter((g) => g.key !== "home");

  return (
    <div>
      <h1>5090 Season Tools</h1>
      <p className="lede" style={{ marginTop: 0 }}>
        Planning tools for the TorqueNados build season: game, strategy, design and build.
      </p>

      <section className="today-card" aria-label="Today">
        <div className="today-date">{longDate(today)}</div>
        <div className="today-status">
          <StatusLine today={today} />
        </div>
      </section>

      <CountdownStrip today={today} />

      <div className={NextMeetingCard ? "home-two" : undefined}>
        <ThisWeek today={today} />
        {NextMeetingCard && (
          <Suspense fallback={<div className="card muted">Loading next meeting…</div>}>
            <NextMeetingCard today={today} />
          </Suspense>
        )}
      </div>
      <p style={{ margin: "0 0 4px" }}>
        <Link to="/season">See the full season timeline →</Link>
      </p>

      {toolGroups.map((group) => (
        <section key={group.key} aria-labelledby={`tiles-${group.key}`}>
          <h2 id={`tiles-${group.key}`}>{group.label}</h2>
          <div className="card-grid">
            {group.items.map((tile) => {
              const body = (
                <div className="card">
                  <div className="tile-emoji" aria-hidden="true">{tile.emoji}</div>
                  <h3>{tile.label}</h3>
                  <p className="muted" style={{ margin: 0, fontSize: "0.88rem" }}>{tile.desc}</p>
                </div>
              );
              return tile.external ? (
                <a key={tile.to} href={tile.to} target="_blank" rel="noreferrer" className="tile-link">{body}</a>
              ) : (
                <Link key={tile.to} to={tile.to} className="tile-link" reloadDocument={tile.reload}>{body}</Link>
              );
            })}
          </div>
        </section>
      ))}

      {game && game.year < SEASON_YEAR && (
        <p className="muted" style={{ fontSize: "0.85rem", marginTop: 24 }}>
          The Game page currently shows {game.year} {game.gameName}, last year's game, as an example until the 2027 game is released at kickoff.
        </p>
      )}
    </div>
  );
}
