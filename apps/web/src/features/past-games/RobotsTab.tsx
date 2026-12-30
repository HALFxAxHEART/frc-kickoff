import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ROBOT_MECHANISMS, ARCH_PATTERNS, PAST_ROBOTS, filterPastRobots, isArchPatternId, archPatternById, type PastRobot } from "@frckickoff/shared";
import { useInstantParams } from "../../lib/useInstantParams";
import { Silhouette } from "./Silhouette";
import { Source } from "./Source";

const MAX_COMPARE = 3;
const YEARS = [...new Set(PAST_ROBOTS.map((r) => r.year))].sort((a, b) => b - a);
const TEAMS = [...new Set(PAST_ROBOTS.map((r) => r.team))].sort((a, b) => a - b);
const NEWEST_FIRST = [...PAST_ROBOTS].sort((a, b) => b.year - a.year);

const teamLabel = (r: PastRobot) => `${r.team}${r.teamName ? ` ${r.teamName}` : ""}`;

export function RobotsTab() {
  const [params, setParams] = useInstantParams();
  const year = YEARS.find((y) => String(y) === params.get("year")) ?? null;
  const mechanism = ROBOT_MECHANISMS.find((m) => m === params.get("mech")) ?? null;
  const rawPattern = params.get("pattern") ?? "";
  const pattern = isArchPatternId(rawPattern) ? rawPattern : null;
  const team = TEAMS.find((t) => String(t) === params.get("team")) ?? null;
  const text = params.get("q") ?? "";
  const only = PAST_ROBOTS.find((r) => r.id === params.get("robot")) ?? null;
  const picked = (params.get("cmp") ?? "")
    .split(",")
    .map((id) => PAST_ROBOTS.find((r) => r.id === id))
    .filter((r): r is PastRobot => r !== undefined)
    .slice(0, MAX_COMPARE);

  const set = (key: string, value: string) => {
    setParams((now) => {
      if (value) now.set(key, value);
      else now.delete(key);
      if (key !== "cmp") now.delete("robot");
    });
  };
  const toggle = (id: string) => {
    const ids = picked.map((r) => r.id);
    set("cmp", (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]).join(","));
  };

  const shown = only ? [only] : filterPastRobots({ year, mechanism, pattern, team, text }, NEWEST_FIRST);
  const filtered = only !== null || year !== null || mechanism !== null || pattern !== null || team !== null || text !== "";

  return (
    <>
      <div className="card pg-filters">
        <div className="field">
          <label htmlFor="pg-q">Search</label>
          <input id="pg-q" type="search" value={text} placeholder="turret, hopper, 254..." onChange={(e) => set("q", e.target.value)} />
        </div>
        <Select id="pg-year" label="Year" value={year === null ? "" : String(year)} onChange={(v) => set("year", v)} options={YEARS.map((y) => [String(y), String(y)])} />
        <Select id="pg-mech" label="Mechanism" value={mechanism ?? ""} onChange={(v) => set("mech", v)} options={ROBOT_MECHANISMS.map((m) => [m, m])} />
        <Select id="pg-pattern" label="Pattern" value={pattern ?? ""} onChange={(v) => set("pattern", v)} options={ARCH_PATTERNS.map((p) => [p.id, `${p.id} ${p.name}`])} />
        <Select id="pg-team" label="Team" value={team === null ? "" : String(team)} onChange={(v) => set("team", v)} options={TEAMS.map((t) => [String(t), String(t)])} />
      </div>
      <p className="muted" role="status">
        {shown.length} of {PAST_ROBOTS.length} robots.{" "}
        {filtered && (
          <button type="button" onClick={() => setParams((now) => ["q", "year", "mech", "pattern", "team", "robot"].forEach((k) => now.delete(k)))}>
            Show all
          </button>
        )}{" "}
        Pick up to {MAX_COMPARE} to compare. We have no robot-level notes for 2019 or 2021. "What to copy" and "What to skip" are our judgement for a mid-level team like ours.
      </p>
      {picked.length > 0 && <Compare robots={picked} onRemove={toggle} />}
      {shown.length === 0 && <p className="card">No robot matches those filters.</p>}
      <div className="pg-grid">
        {shown.map((r) => {
          const on = picked.some((p) => p.id === r.id);
          return (
            <article key={r.id} className={`card pg-robot${on ? " pg-on" : ""}`}>
              <header>
                <Silhouette pattern={r.pattern} />
                <div>
                  <h3>
                    {teamLabel(r)}: {r.name} ({r.year})
                  </h3>
                  <p className="muted">{r.result}</p>
                </div>
              </header>
              <label className="pg-check">
                <input type="checkbox" checked={on} disabled={!on && picked.length >= MAX_COMPARE} onChange={() => toggle(r.id)} /> Compare
              </label>
              <p>{r.architecture}</p>
              <h4>Why it was good</h4>
              <List items={r.why} />
              <h4>What to copy (our judgement)</h4>
              <List items={r.copy} />
              <h4>What to skip (our judgement)</h4>
              <List items={r.skip} />
              <p>
                <Link to={`?tab=patterns#${r.pattern}`}>
                  {r.pattern}: {archPatternById(r.pattern).name}
                </Link>
              </p>
              <Links robot={r} />
              <Source text={r.source} />
            </article>
          );
        })}
      </div>
    </>
  );
}

function Select({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: readonly (readonly [string, string])[] }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">All</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

function List({ items }: { items: readonly string[] }) {
  return (
    <ul>
      {items.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}

function Links({ robot }: { robot: PastRobot }) {
  if (robot.links.length === 0) return <p className="muted">No public binder, CAD or code link in our notes.</p>;
  return (
    <p className="pg-links">
      {robot.links.map((link) => (
        <a key={link.url} href={link.url} target="_blank" rel="noreferrer">
          {link.label}
        </a>
      ))}
    </p>
  );
}

function Compare({ robots, onRemove }: { robots: readonly PastRobot[]; onRemove: (id: string) => void }) {
  const rows: readonly (readonly [string, (r: PastRobot) => ReactNode])[] = [
    ["Shape", (r) => <Silhouette pattern={r.pattern} />],
    ["Result", (r) => r.result],
    ["Pattern", (r) => `${r.pattern}: ${archPatternById(r.pattern).name}`],
    ["Architecture", (r) => r.architecture],
    ["Why it was good", (r) => <List items={r.why} />],
    ["Copy (our judgement)", (r) => <List items={r.copy} />],
    ["Skip (our judgement)", (r) => <List items={r.skip} />],
    ["Links", (r) => <Links robot={r} />],
  ];
  return (
    <section className="card table-scroll" aria-label="Side by side comparison">
      <table className="pg-compare">
        <thead>
          <tr>
            <td />
            {robots.map((r) => (
              <th key={r.id} scope="col">
                {teamLabel(r)} {r.year}{" "}
                <button type="button" onClick={() => onRemove(r.id)} aria-label={`Remove ${r.team} ${r.year} from the comparison`}>
                  Remove
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, cell]) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {robots.map((r) => (
                <td key={r.id}>{cell(r)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
