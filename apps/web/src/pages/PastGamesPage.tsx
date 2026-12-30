import { useRef, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";
import { GamesTab } from "../features/past-games/GamesTab";
import { PatternsTab } from "../features/past-games/PatternsTab";
import { RobotsTab } from "../features/past-games/RobotsTab";
import { WinsTab } from "../features/past-games/WinsTab";
import "../features/past-games/past-games.css";

const TABS = [
  { id: "games", label: "Games", view: <GamesTab /> },
  { id: "robots", label: "Robots", view: <RobotsTab /> },
  { id: "patterns", label: "Patterns", view: <PatternsTab /> },
  { id: "wins", label: "What wins", view: <WinsTab /> },
] as const;

const tabSchema = z.enum(["games", "robots", "patterns", "wins"]).catch("games");

export function PastGamesPage() {
  const [params, setParams] = useSearchParams();
  const active = tabSchema.parse(params.get("tab"));
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  // Filters belong to one tab, so switching drops everything but the tab itself.
  const open = (id: string) => setParams(id === "games" ? {} : { tab: id }, { replace: true });

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.findIndex((t) => t.id === active);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    const next = to === null ? undefined : TABS[(to + TABS.length) % TABS.length];
    if (!next) return;
    e.preventDefault();
    open(next.id);
    buttons.current.get(next.id)?.focus();
  };

  return (
    <div className="pg-page">
      <h1>Past games and best robots</h1>
      <p className="lede">Which robots won from 2019 to 2026, why they were good, and what that tells you when a new game is revealed.</p>
      <div className="lab-tabs" role="tablist" aria-label="Past games sections" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              if (el) buttons.current.set(t.id, el);
              else buttons.current.delete(t.id);
            }}
            type="button"
            role="tab"
            id={`pg-tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls="pg-panel"
            tabIndex={t.id === active ? 0 : -1}
            onClick={() => {
              if (t.id !== active) open(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="pg-panel" role="tabpanel" aria-labelledby={`pg-tab-${active}`}>
        {TABS.find((t) => t.id === active)?.view}
      </div>
    </div>
  );
}
