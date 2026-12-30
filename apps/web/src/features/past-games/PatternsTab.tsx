import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ARCH_PATTERNS, pastRobotsForPattern } from "@frckickoff/shared";
import { Silhouette } from "./Silhouette";
import { Source } from "./Source";

export function PatternsTab() {
  const { hash } = useLocation();
  // The router does not scroll to #P6 on its own.
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <>
      <p className="muted">
        Twelve whole-robot layouts that keep coming back. Difficulty runs from 1 (KitBot level) to 5 (elite only). Motor counts include 8 swerve motors. Weights and difficulty are estimates.
      </p>
      <div className="pg-grid">
        {ARCH_PATTERNS.map((p) => {
          const examples = pastRobotsForPattern(p.id);
          return (
            <article key={p.id} id={p.id} className="card pg-pattern">
              <header>
                <Silhouette pattern={p.id} />
                <div>
                  <h3>
                    {p.id}: {p.name}
                  </h3>
                  {p.difficulty !== null && (
                    <p className="pg-dots" aria-label={`Build difficulty ${p.difficulty} of 5`}>
                      <span aria-hidden="true">
                        {"●".repeat(p.difficulty)}
                        {"○".repeat(5 - p.difficulty)}
                      </span>{" "}
                      {p.difficulty} of 5
                    </p>
                  )}
                  <p className="muted">{p.difficultyNote}</p>
                </div>
              </header>
              <dl>
                <dt>Wins when</dt>
                <dd>{p.winsWhen}</dd>
                <dt>Fails when</dt>
                <dd>{p.failsWhen}</dd>
                <dt>Version for a mid-level team</dt>
                <dd>{p.simpleVersion}</dd>
                <dt>Example robots</dt>
                <dd className="pg-links">
                  {examples.length === 0 && <span className="muted">None in the gallery.</span>}
                  {examples.map((r) => (
                    <Link key={r.id} to={`?tab=robots&robot=${r.id}`}>
                      {r.team} ({r.year})
                    </Link>
                  ))}
                </dd>
                <dt>Size it with</dt>
                <dd className="pg-links">
                  {p.labs.map((lab) => (
                    <Link key={lab.path} to={lab.path}>
                      {lab.label}
                    </Link>
                  ))}
                </dd>
              </dl>
              <Source text={p.source} />
            </article>
          );
        })}
      </div>
    </>
  );
}
