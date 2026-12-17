import type { LightenIssue, LightenStats } from "@frckickoff/shared";
import { fmtIn } from "../types";

const ORDER = { error: 0, warning: 1, info: 2 } as const;
const TAG = { error: "Error", warning: "Warning", info: "Note" } as const;

export function sortIssues(issues: readonly LightenIssue[]): LightenIssue[] {
  return [...issues].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

export function IssueList({ issues, onPick, selected }: { issues: readonly LightenIssue[]; onPick?: (i: LightenIssue) => void; selected?: LightenIssue | null }) {
  if (issues.length === 0) return <p className="muted cnc-small">No problems found.</p>;
  return (
    <ul className="lt-issues">
      {sortIssues(issues).map((i, idx) => (
        <li key={`${i.code}-${idx}`} className={`lt-issue lt-issue-${i.severity}${selected === i ? " is-picked" : ""}`}>
          <button type="button" className="lt-issue-btn" onClick={() => onPick?.(i)} disabled={!onPick || !i.at} title={i.at ? "Show where" : undefined}>
            <span className="lt-issue-tag">{TAG[i.severity]}</span>
            <span className="lt-issue-msg">{i.message}</span>
            {i.face && <span className="lt-issue-face">{i.face} face</span>}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function StatsPanel({ stats, thin }: { stats: LightenStats | null; thin?: boolean }) {
  if (!stats) return <p className="muted cnc-small">Working…</p>;
  const lb = (v: number) => `${(Math.round(v * 100) / 100).toFixed(2)} lb`;
  return (
    <dl className="lt-stats" aria-live="polite">
      <div className="lt-stat-big">
        <dt>Weight</dt>
        <dd>
          {lb(stats.weightBefore)} <span aria-hidden="true">→</span> <strong>{lb(stats.weightAfter)}</strong>
        </dd>
      </div>
      <div className="lt-stat-big">
        <dt>Saved</dt>
        <dd><strong>{Math.round(stats.percentSaved * 10) / 10} %</strong></dd>
      </div>
      <div><dt>Thinnest rib</dt><dd>{stats.minRib === null ? "none" : `${fmtIn(stats.minRib)} in`}</dd></div>
      <div><dt>Thinnest border</dt><dd>{stats.minBorder === null ? "none" : `${fmtIn(stats.minBorder)} in`}</dd></div>
      {!thin && <div><dt>Thinnest bolt boss</dt><dd>{stats.minBoss === null ? "none" : `${fmtIn(stats.minBoss)} in`}</dd></div>}
      <div><dt>{thin ? "Cutouts" : "Pockets"}</dt><dd>{stats.pocketCount}</dd></div>
      <div><dt>Added cut time</dt><dd>about {Math.max(0, Math.round(stats.addedMinutes * 10) / 10)} min</dd></div>
    </dl>
  );
}
