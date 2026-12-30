import { useRef, type KeyboardEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { SC_CHECKED, SC_KICKOFF } from "@frckickoff/shared";
import { OverviewTab } from "../features/systemcore/OverviewTab";
import { WiringTab } from "../features/systemcore/WiringTab";
import { CanPlannerTab } from "../features/systemcore/CanPlannerTab";
import { SoftwareTab } from "../features/systemcore/SoftwareTab";
import { ChecklistTab } from "../features/systemcore/ChecklistTab";
import { ProblemsTab } from "../features/systemcore/ProblemsTab";
import "../features/systemcore/systemcore.css";

const TABS = [
  { id: "overview", label: "Overview", view: <OverviewTab /> },
  { id: "wiring", label: "Wiring", view: <WiringTab /> },
  { id: "can", label: "CAN planner", view: <CanPlannerTab /> },
  { id: "software", label: "Software", view: <SoftwareTab /> },
  { id: "checklist", label: "Checklist", view: <ChecklistTab /> },
  { id: "problems", label: "Problems", view: <ProblemsTab /> },
] as const;

export function SystemcorePage() {
  const [params, setParams] = useSearchParams();
  const active = TABS.find((t) => t.id === params.get("tab")) ?? TABS[0];
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const open = (id: string) => setParams(id === "overview" ? {} : { tab: id }, { replace: true });

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.indexOf(active);
    const to = e.key === "ArrowRight" ? at + 1 : e.key === "ArrowLeft" ? at - 1 : e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : null;
    const next = to === null ? undefined : TABS[(to + TABS.length) % TABS.length];
    if (!next) return;
    e.preventDefault();
    open(next.id);
    buttons.current.get(next.id)?.focus();
  };

  return (
    <div className="sc-page">
      <h1>Systemcore</h1>
      <p className="lede">The 2027 robot controller: what it is, how to wire it, how to set it up and how to move our code.</p>
      <p className="sc-checked">
        Checked {SC_CHECKED}. Re-check after kickoff on {SC_KICKOFF}: software versions and rules will change.
      </p>
      <div className="lab-tabs" role="tablist" aria-label="Systemcore topics" onKeyDown={onKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              if (el) buttons.current.set(t.id, el);
              else buttons.current.delete(t.id);
            }}
            type="button"
            role="tab"
            id={`sc-tab-${t.id}`}
            aria-selected={t === active}
            aria-controls="sc-panel"
            tabIndex={t === active ? 0 : -1}
            onClick={() => open(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div id="sc-panel" role="tabpanel" aria-labelledby={`sc-tab-${active.id}`}>
        {active.view}
      </div>
    </div>
  );
}
