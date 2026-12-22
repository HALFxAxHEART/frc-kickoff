import { useEffect, useRef } from "react";
import {
  EVENTS,
  KICKOFF_DATE,
  MILESTONES,
  WEEKS,
  countdowns,
  daysBetween,
  formatDay,
  formatRange,
  seasonPhase,
  weekFor,
  type SeasonWeek,
} from "@frckickoff/shared";
import { useToday } from "../features/season/useToday";
import { usePrivateSeason, type PrivateSeason } from "../features/season/privateSeason";

interface Entry {
  date: string;
  /** what kind of row this is */
  kind: "milestone" | "goal" | "event";
  text: string;
  note?: string;
}

function entriesFor(week: SeasonWeek, priv: PrivateSeason | null): Entry[] {
  const inWeek = (d: string) => daysBetween(week.start, d) >= 0 && daysBetween(d, week.end) >= 0;
  const rows: Entry[] = [];
  for (const m of MILESTONES) {
    if (!inWeek(m.date)) continue;
    const detail = priv?.milestoneDetails[`${m.date}|${m.title}`];
    rows.push({ date: m.date, kind: m.teamGoal ? "goal" : "milestone", text: m.title, note: [m.note, detail].filter(Boolean).join(" ") || undefined });
  }
  for (const e of EVENTS) {
    if (inWeek(e.start)) {
      rows.push({
        date: e.start,
        kind: "event",
        text: `${e.name} (${e.place}), ${formatRange(e.start, e.end)}`,
        note: e.ifQualified ? "Only if we qualify." : undefined,
      });
    }
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
}

function noMeetingNotes(week: SeasonWeek, priv: PrivateSeason | null): string[] {
  return (priv?.noMeetingRanges ?? []).filter((r) => daysBetween(week.start, r.end) >= 0 && daysBetween(r.start, week.end) >= 0).map(
    (r) => `No meetings ${formatRange(r.start, r.end)} (${r.why})`,
  );
}

const KIND_LABEL: Record<Entry["kind"], string> = { milestone: "Milestone", goal: "Team goal", event: "Event" };

function WeekCard({ week, today, current, priv }: { week: SeasonWeek; today: string; current: boolean; priv: PrivateSeason | null }) {
  const ref = useRef<HTMLElement>(null);
  const done = daysBetween(week.end, today) > 0;
  const entries = entriesFor(week, priv);
  const notes = noMeetingNotes(week, priv);

  // open the page at the current week
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: "start" });
  }, [current]);

  return (
    <section ref={ref} className={"season-week" + (current ? " current" : "") + (done ? " past" : "")} aria-current={current ? "date" : undefined}>
      <header>
        <h3>{week.name}</h3>
        <span className="season-dates">{formatRange(week.start, week.end)}</span>
        {current && <span className="badge gold">You are here</span>}
        {done && <span className="badge">Done</span>}
      </header>
      <p className="season-goal">{week.goal}</p>
      {entries.length > 0 && (
        <ul className="season-entries">
          {entries.map((e) => (
            <li key={e.date + e.text} className={e.kind}>
              <span className="season-entry-day">{formatDay(e.date)}</span>
              <span className="season-entry-body">
                <span className={"badge " + (e.kind === "event" ? "accent" : e.kind === "goal" ? "gold" : "")}>{KIND_LABEL[e.kind]}</span> <strong>{e.text}</strong>
                {e.note && <span className="muted season-note">{e.note}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {week.gate && (
        <p className="season-gate">
          <strong>Check:</strong> {week.gate}
        </p>
      )}
      {notes.map((n) => (
        <p key={n} className="season-nomeet">{n}</p>
      ))}
    </section>
  );
}

export function SeasonPage() {
  const today = useToday();
  const phase = seasonPhase(today);
  const current = weekFor(today);
  const priv = usePrivateSeason();
  const key = countdowns(today).filter((c) => c.state !== "done");

  return (
    <div>
      <h1>Season timeline</h1>
      <p className="lede" style={{ marginTop: 0 }}>
        Kickoff {formatDay(KICKOFF_DATE)} to the end of the season: every week, milestone and event. The current week is highlighted.
      </p>

      {phase === "preseason" && (
        <div className="card season-now">
          <strong>Pre-season.</strong> Kickoff is {key.find((c) => c.key === "kickoff")?.daysUntil} days away. The weeks below start on kickoff weekend.
        </div>
      )}
      {phase === "over" && <div className="card season-now">The season is over. Here is how it was planned.</div>}

      <div className="season-list">
        {WEEKS.map((w) => (
          <WeekCard key={w.name} week={w} today={today} current={current?.name === w.name} priv={priv} />
        ))}
      </div>
    </div>
  );
}
