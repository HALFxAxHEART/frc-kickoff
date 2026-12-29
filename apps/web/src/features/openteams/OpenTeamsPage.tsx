import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { LINK_KINDS, type LinkKind, type OpenLink, type OpenTeam, type OpenThread, type Ri3dGroup } from "@frckickoff/shared";
import { useTRPC } from "../../lib/trpc";
import { ago, filterGroups, filterTeams, groupStatusText, type Filters } from "./filter";
import "./openteams.css";

const KIND_TEXT: Record<LinkKind, string> = { cad: "CAD", code: "Code", video: "Video", photos: "Photos", docs: "Docs" };
const KICKOFF = Date.parse("2027-01-09T17:00:00Z");

export function OpenTeamsPage() {
  const trpc = useTRPC();
  const { data, error, isPending, refetch } = useQuery({ ...trpc.openTeams.list.queryOptions(), refetchInterval: 15 * 60_000 });
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "ri3d" ? "ri3d" : "teams";
  const [filters, setFilters] = useState<Filters>({ text: "", michigan: false, kinds: [] });
  const now = Date.now();

  const teams = useMemo(() => filterTeams(data?.teams ?? [], filters), [data, filters]);
  const groups = useMemo(() => filterGroups(data?.ri3d ?? [], filters), [data, filters]);
  const current = teams.filter((t) => t.season === "2027");
  const last = teams.filter((t) => t.season === "last");
  const building = groups.filter((g) => g.status !== "waiting");
  const waiting = groups.filter((g) => g.status === "waiting");
  const filtering = filters.text.trim() !== "" || filters.michigan || filters.kinds.length > 0;

  return (
    <div className="ot-page">
      <h1>Open Alliance and Ri3D teams</h1>
      <p className="lede">
        Teams that share their 2027 season in public, and the Robot in 3 Days groups that build a robot the weekend of kickoff. The links come from each team&apos;s build thread.
        {now < KICKOFF && " Until kickoff on January 9 most links are offseason projects or last year's robot."}
      </p>

      <div className="tabs" role="group" aria-label="Which list">
        <button className={tab === "teams" ? "active" : ""} aria-pressed={tab === "teams"} onClick={() => setParams({}, { replace: true })}>
          Open Alliance ({data?.teams.filter((t) => t.season === "2027").length ?? "…"})
        </button>
        <button className={tab === "ri3d" ? "active" : ""} aria-pressed={tab === "ri3d"} onClick={() => setParams({ tab: "ri3d" }, { replace: true })}>
          Ri3D ({data?.ri3d.filter((g) => g.status !== "waiting").length ?? "…"})
        </button>
      </div>

      <div className="ot-filters">
        <input type="search" aria-label="Search teams" placeholder="Team number, name or place" value={filters.text} onChange={(e) => setFilters({ ...filters, text: e.target.value })} />
        <div className="ot-chips" role="group" aria-label="Only show teams with">
          {LINK_KINDS.map((k) => {
            const on = filters.kinds.includes(k);
            return (
              <button key={k} className={`ot-chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => setFilters({ ...filters, kinds: on ? filters.kinds.filter((x) => x !== k) : [...filters.kinds, k] })}>
                Has {KIND_TEXT[k].toLowerCase().replace("cad", "CAD")}
              </button>
            );
          })}
          <button className={`ot-chip ${filters.michigan ? "on" : ""}`} aria-pressed={filters.michigan} onClick={() => setFilters({ ...filters, michigan: !filters.michigan })}>
            Michigan
          </button>
        </div>
      </div>

      {error && (
        <p className="error" role="alert">
          The list did not load: {error.message} <button onClick={() => void refetch()}>Try again</button>
        </p>
      )}
      {isPending && <p className="muted">Loading…</p>}

      {data && tab === "teams" && (
        <>
          <TeamGrid teams={current} now={now} />
          {current.length === 0 && <Empty filtering={filtering} />}
          {last.length > 0 && (
            <>
              <h2>No 2027 thread yet</h2>
              <p className="muted">These teams have not started a 2027 thread, but people are still posting in last season&apos;s. Good reading until then.</p>
              <TeamGrid teams={last} now={now} />
            </>
          )}
        </>
      )}

      {data && tab === "ri3d" && (
        <>
          <div className="ot-grid">
            {building.map((g) => (
              <GroupCard key={g.key} group={g} now={now} />
            ))}
          </div>
          {building.length === 0 && <Empty filtering={filtering} />}
          {waiting.length > 0 && (
            <>
              <h2>Built in 2026, no 2027 post yet</h2>
              <p className="muted">They move to the top when they start a 2027 thread. Links are from their 2026 robot.</p>
              <div className="ot-grid">
                {waiting.map((g) => (
                  <GroupCard key={g.key} group={g} now={now} />
                ))}
              </div>
            </>
          )}
        </>
      )}

      {data && (
        <p className="source-note">
          Read from the Open Alliance and Ri3D sections of{" "}
          <a href="https://www.chiefdelphi.com/c/first/open-alliance/89" target="_blank" rel="noreferrer">
            Chief Delphi
          </a>
          , last checked {ago(data.checkedAt, now)}. It updates on its own every six hours, and every hour from January 8 to 24. Team names are from{" "}
          <a href="https://www.thebluealliance.com" target="_blank" rel="noreferrer">
            The Blue Alliance
          </a>
          . Links are sorted automatically, so a few may be in the wrong group. The official site,{" "}
          <a href="https://theopenalliance.org/frc/teams" target="_blank" rel="noreferrer">
            theopenalliance.org
          </a>
          , keeps its own list of registered teams.
        </p>
      )}
    </div>
  );
}

function Empty({ filtering }: { filtering: boolean }) {
  return <div className="card ot-empty">{filtering ? "Nothing matches those filters." : "Nothing here yet."}</div>;
}

function TeamGrid({ teams, now }: { teams: OpenTeam[]; now: number }) {
  return (
    <div className="ot-grid">
      {teams.map((t) => (
        <article className="card ot-card" key={t.key}>
          <h3>
            {t.teams.map((x, i) => (
              <span key={x.number}>
                {i > 0 && " + "}
                <span className="ot-num">{x.number}</span> {x.name}
              </span>
            ))}
            {t.teams.some((x) => x.michigan) && <span className="badge accent ot-mi">Michigan</span>}
          </h3>
          <p className="ot-place">{[...new Set(t.teams.map((x) => x.place).filter(Boolean))].join(" · ") || t.thread.title}</p>
          <ThreadLine thread={t.thread} text="Build thread" now={now} />
          <Links links={t.thread.links} pictures={t.thread.hasPictures ? t.thread.url : null} />
        </article>
      ))}
    </div>
  );
}

function GroupCard({ group: g, now }: { group: Ri3dGroup; now: number }) {
  return (
    <article className="card ot-card">
      <h3>
        {g.name}
        {g.michigan && <span className="badge accent ot-mi">Michigan</span>}
      </h3>
      {g.place && <p className="ot-place">{g.place}</p>}
      {g.thread && (
        <>
          <ThreadLine thread={g.thread} text="2027 thread" now={now} />
          <Links links={g.thread.links} pictures={g.thread.hasPictures ? g.thread.url : null} />
        </>
      )}
      {g.status === "announced" && g.announcedUrl && (
        <p className="ot-line">
          <a href={g.announcedUrl} target="_blank" rel="noreferrer">
            2027 code repository
          </a>{" "}
          <span className="muted">{groupStatusText(g)}</span>
        </p>
      )}
      {g.lastThread && (
        <details className="ot-last" open={!g.thread}>
          <summary>2026 robot</summary>
          <ThreadLine thread={g.lastThread} text="2026 thread" now={now} />
          <Links links={g.lastThread.links} pictures={g.lastThread.hasPictures ? g.lastThread.url : null} />
        </details>
      )}
    </article>
  );
}

function ThreadLine({ thread, text, now }: { thread: OpenThread; text: string; now: number }) {
  return (
    <p className="ot-line">
      <a href={thread.url} target="_blank" rel="noreferrer" title={thread.title}>
        {text}
      </a>{" "}
      <span className="muted">
        {thread.posts} {thread.posts === 1 ? "post" : "posts"}, last {ago(thread.lastPostAt, now)}
      </span>
    </p>
  );
}

function Links({ links, pictures }: { links: OpenLink[]; pictures: string | null }) {
  const rows = LINK_KINDS.map((kind) => ({ kind, items: links.filter((l) => l.kind === kind) })).filter((r) => r.items.length > 0 || (r.kind === "photos" && pictures));
  if (rows.length === 0) return <p className="ot-none muted">No CAD, code or photos posted yet.</p>;
  return (
    <dl className="ot-links">
      {rows.map((r) => (
        <div key={r.kind}>
          <dt>{KIND_TEXT[r.kind]}</dt>
          <dd>
            {r.items.map((l) => (
              <a key={l.url} href={l.url} title={l.label} target="_blank" rel="noreferrer">
                {l.label}
              </a>
            ))}
            {r.kind === "photos" && pictures && (
              <a href={pictures} target="_blank" rel="noreferrer">
                In the thread
              </a>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
