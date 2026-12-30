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
import { LAB_FAMILIES } from "../labs";
import { NAV_GROUPS } from "../nav";
import { Icon, type IconName } from "../shell/Icon";
import { ToolLink } from "../shell/ToolLink";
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
  // Before kickoff the banner itself counts down to it.
  const rows = countdowns(today).filter((c) => c.key !== "kickoff" || seasonPhase(today) !== "preseason");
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

/** The big line of the banner: a number that matters today and what it counts. */
function headline(today: string): { big: string; rest: string } {
  const phase = seasonPhase(today);
  if (phase === "preseason") {
    const left = countdowns(today).find((c) => c.key === "kickoff")?.daysUntil ?? 0;
    return { big: left === 1 ? "1 day" : `${left} days`, rest: `until kickoff, ${formatDay(KICKOFF_DATE)}` };
  }
  if (phase === "kickoff-weekend") return { big: "Kickoff", rest: "weekend is here" };
  if (phase === "over") return { big: "Done", rest: `The ${SEASON_YEAR} season is over` };
  // Build Weeks 1-6 are the build; after that the plan just counts weeks (Week 7 is FRC Week 0)
  const n = buildWeekNumber(today);
  return { big: `Week ${n ?? ""}`, rest: n !== null && n <= 6 ? "of the build" : "of the season" };
}

interface Start {
  to: string;
  icon: IconName;
  title: string;
  why: string;
}

/** Three places worth opening now. It changes as the season moves on. */
function startHere(today: string): Start[] {
  const phase = seasonPhase(today);
  if (phase === "preseason")
    return [
      { to: "/past-games", icon: "trophy", title: "Study past winners", why: "See which robots won each game and why." },
      { to: "/systemcore?tab=checklist", icon: "chip", title: "Get Systemcore ready", why: "The setup list to finish before kickoff." },
      { to: "/weekend", icon: "rocket", title: "Open the kickoff board", why: "The plan for the weekend, shared live." },
    ];
  if (phase === "kickoff-weekend")
    return [
      { to: "/weekend", icon: "rocket", title: "Kickoff board", why: "Run of show, vote and Robot Will Do list." },
      { to: "/game", icon: "book", title: "The game", why: "Scoring, timing and ranking points." },
      { to: "/past-games?tab=wins", icon: "trophy", title: "Match it to past games", why: "Tick what the new game has and see what won before." },
    ];
  if (phase === "over")
    return [
      { to: "/season", icon: "calendar", title: "Season timeline", why: "Look back at how the plan went." },
      { to: "/prototypes", icon: "flask", title: "Prototype log", why: "What we tried and learned." },
      { to: "/past-games", icon: "trophy", title: "Past games", why: "Start thinking about next year." },
    ];
  const n = buildWeekNumber(today) ?? 1;
  return n <= 2
    ? [
        { to: "/prototypes", icon: "flask", title: "Log a prototype", why: "Question, numbers and verdict on one card." },
        { to: "/labs", icon: "speed", title: "Size a mechanism", why: "Shooter, intake, elevator, arm, climber and drive." },
        { to: "/spec", icon: "list", title: "Check the robot spec", why: "What we said the robot must do." },
      ]
    : [
        { to: "/design-review", icon: "search", title: "Design review", why: "Get parts signed off before they are cut." },
        { to: "/cnc", icon: "mill", title: "Cut a part", why: "Check a STEP file and get G-code." },
        { to: "/software", icon: "code", title: "Software milestones", why: "How far each subsystem is." },
      ];
}

export function DashboardPage() {
  const trpc = useTRPC();
  const today = useToday();
  const { data: game } = useQuery(trpc.game.current.queryOptions());
  const { big, rest } = headline(today);
  const groups = NAV_GROUPS.filter((g) => g.key !== "home" && g.key !== "labs");

  return (
    <div className="home">
      <section className="hero" aria-label="Today">
        <div className="hero-main">
          <h1>
            <span className="hero-big">{big}</span> <span className="hero-rest">{rest}</span>
          </h1>
          <p className="hero-date">{longDate(today)}</p>
        </div>
        <CountdownStrip today={today} />
      </section>

      <div className="home-now">
      <div>
        <ThisWeek today={today} />
        {NextMeetingCard && (
          <Suspense fallback={<div className="card muted">Loading next meeting…</div>}>
            <NextMeetingCard today={today} />
          </Suspense>
        )}
      </div>
      <section aria-label="Start here" className="starts">
        {startHere(today).map((s) => (
          <Link key={s.to} to={s.to} className="start">
            <Icon name={s.icon} size={26} />
            <span>
              <strong>{s.title}</strong>
              <span className="start-why">{s.why}</span>
            </span>
          </Link>
        ))}
      </section>
      </div>

      <section aria-labelledby="home-labs">
        <div className="home-head">
          <h2 id="home-labs">Labs</h2>
          <Link to="/labs">What each one does</Link>
        </div>
        <div className="home-labs">
          {LAB_FAMILIES.map((f) => (
            <div key={f.key} className="home-lab">
              <h3>
                <Icon name={f.icon} size={22} /> {f.label}
              </h3>
              <ul>
                {f.tools.map((t) => (
                  <li key={t.to}>
                    <Link to={t.to}>{t.label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {groups.map((group) => (
        <section key={group.key} aria-labelledby={`tiles-${group.key}`}>
          <h2 id={`tiles-${group.key}`}>{group.label}</h2>
          <div className="tool-list">
            {group.items.map((item) => (
              <ToolLink key={item.to} item={item} className="tool-row">
                <Icon name={item.icon} size={22} />
                <span>
                  <strong>{item.label}</strong>
                  <span className="tool-row-desc">{item.desc}</span>
                </span>
              </ToolLink>
            ))}
          </div>
        </section>
      ))}

      {game && game.year < SEASON_YEAR && (
        <p className="muted home-note">
          The Game page shows {game.year} {game.gameName} as an example until the {SEASON_YEAR} game is released at kickoff.
        </p>
      )}
    </div>
  );
}
