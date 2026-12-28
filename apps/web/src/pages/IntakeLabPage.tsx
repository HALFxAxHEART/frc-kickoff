import { Suspense, lazy, useRef, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { z } from "zod";
import { RollerLab } from "../features/intake-lab/RollerLab";
import "./intake-tabs.css";

// Only the first tab comes with the page; the others load when someone opens them.
const SlapLab = lazy(() => import("../features/preview/SlapLab").then((m) => ({ default: m.SlapLab })));
const StraightLab = lazy(() => import("../features/preview/StraightLab").then((m) => ({ default: m.StraightLab })));
const RollerPathLab = lazy(() => import("../features/roller-path/RollerPathLab").then((m) => ({ default: m.RollerPathLab })));

const TABS = [
  { id: "rollers", label: "Rollers", view: <RollerLab /> },
  { id: "slapdown", label: "Slap-down", view: <SlapLab /> },
  { id: "straightener", label: "Straightener", view: <StraightLab /> },
  { id: "path", label: "Roller path", view: <RollerPathLab /> },
] as const;

const tabSchema = z.enum(["rollers", "slapdown", "straightener", "path"]).catch("rollers");

export function IntakeLabPage() {
  const [params, setParams] = useSearchParams();
  const active = tabSchema.parse(params.get("tab"));
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  // A saved setup or link belongs to one tab, so switching drops everything but the tab itself.
  const open = (id: string) => setParams(id === "rollers" ? {} : { tab: id }, { replace: true });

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
    <div className="intake-lab">
      <h1>Intake Lab</h1>
      <div className="lab-tabs" role="tablist" aria-label="Intake labs" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              if (el) buttons.current.set(t.id, el);
              else buttons.current.delete(t.id);
            }}
            type="button"
            role="tab"
            id={`lab-tab-${t.id}`}
            aria-selected={t.id === active}
            aria-controls="lab-panel"
            tabIndex={t.id === active ? 0 : -1}
            onClick={() => {
              if (t.id !== active) open(t.id);
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="lab-panel" role="tabpanel" aria-labelledby={`lab-tab-${active}`}>
        <Suspense fallback={<p className="muted" role="status">Loading…</p>}>{TABS.find((t) => t.id === active)?.view}</Suspense>
      </div>
    </div>
  );
}
