import { formatDay } from "@frckickoff/shared";
// private details: this file is only ever loaded when SHOW_MEETING_DETAILS is on (see DashboardPage)
import { hasMeetingTimes, nextMeeting } from "@frckickoff/shared/src/season/meetings";
import { PlanText } from "./PlanText";

const ROWS = ["Build", "Business", "Programming", "Team", "Mentors"] as const;

/** The next team meeting and what is planned for it. */
export function NextMeetingCard({ today }: { today: string }) {
  if (!hasMeetingTimes()) return null;
  const m = nextMeeting(today);
  if (!m) {
    return (
      <div className="card">
        <h3>Next meeting</h3>
        <p className="muted" style={{ margin: 0 }}>The season's meetings are done. Thanks, everyone.</p>
      </div>
    );
  }
  const when = m.daysUntil === 0 ? "Today" : m.daysUntil === 1 ? "Tomorrow" : formatDay(m.date);
  return (
    <div className="card">
      <h3>
        Next meeting: {when}
        {m.daysUntil > 1 && <span className="muted"> · in {m.daysUntil} days</span>}
      </h3>
      <p className="muted" style={{ margin: "0 0 10px", fontSize: "0.88rem" }}>
        {formatDay(m.date)} · {m.label}
      </p>
      {m.plan ? (
        <dl className="plan-list">
          {ROWS.map((label, i) => {
            const text = m.plan?.[i];
            return text ? (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  <PlanText text={text} />
                </dd>
              </div>
            ) : null;
          })}
        </dl>
      ) : (
        <p className="muted" style={{ margin: 0 }}>No plan written for this day yet.</p>
      )}
    </div>
  );
}
