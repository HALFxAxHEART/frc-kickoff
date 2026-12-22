import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

/** The playbook sections, in page order. The index and the section headings both read this list. */
export const PLAYBOOK_SECTIONS = [
  { id: "kickoff-day", short: "Kickoff day" },
  { id: "objective-table", short: "Objective table" },
  { id: "first-days", short: "First days" },
  { id: "numbers", short: "Use numbers" },
  { id: "timeline", short: "Timeline" },
  { id: "team", short: "Organize the team" },
  { id: "goals", short: "Team goals" },
  { id: "scouting", short: "Scouting" },
  { id: "resources", short: "Resources" },
] as const;

type OpenState = Record<string, boolean>;

interface SectionsContext {
  open: OpenState;
  toggle: (id: string) => void;
  setAll: (value: boolean) => void;
  /** Open one section and scroll to it. */
  goTo: (id: string) => void;
}

const Ctx = createContext<SectionsContext | null>(null);

function useSections(): SectionsContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("Playbook section components must be inside PlaybookSectionsProvider");
  return ctx;
}

function allSet(value: boolean): OpenState {
  return Object.fromEntries(PLAYBOOK_SECTIONS.map((s) => [s.id, value]));
}

function scrollToSection(id: string): void {
  // wait a frame so a section that was just opened has its full height
  requestAnimationFrame(() => document.getElementById(`pb-${id}`)?.scrollIntoView({ block: "start" }));
}

/** Wide screens start with everything open. Phones start with everything closed, so the index is the first thing you see. */
export function PlaybookSectionsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<OpenState>(() => {
    const wide = typeof window !== "undefined" && window.matchMedia("(min-width: 900px)").matches;
    const state = allSet(wide);
    const hash = typeof window !== "undefined" ? window.location.hash.slice(1) : "";
    if (hash in state) state[hash] = true;
    return state;
  });

  const goTo = useCallback((id: string) => {
    setOpen((prev) => ({ ...prev, [id]: true }));
    window.history.replaceState(null, "", `#${id}`);
    scrollToSection(id);
  }, []);

  // arriving on /playbook#objective-table (or the hash changing) opens that section and scrolls to it
  useEffect(() => {
    const fromHash = () => {
      const id = window.location.hash.slice(1);
      if (PLAYBOOK_SECTIONS.some((s) => s.id === id)) {
        setOpen((prev) => ({ ...prev, [id]: true }));
        scrollToSection(id);
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const value = useMemo<SectionsContext>(
    () => ({
      open,
      toggle: (id) => setOpen((prev) => ({ ...prev, [id]: !prev[id] })),
      setAll: (v) => setOpen(allSet(v)),
      goTo,
    }),
    [open, goTo],
  );

  return (
    <Ctx.Provider value={value}>
      <div className="playbook">{children}</div>
    </Ctx.Provider>
  );
}

/** Sticky row of section links. On a phone it scrolls sideways inside its own bar, not the page. */
export function PlaybookIndex() {
  const { open, setAll, goTo } = useSections();
  const allOpen = PLAYBOOK_SECTIONS.every((s) => open[s.id]);
  return (
    <nav className="pb-index" aria-label="Playbook sections">
      <div className="pb-index-links">
        {PLAYBOOK_SECTIONS.map((s, i) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            onClick={(e) => {
              e.preventDefault();
              goTo(s.id);
            }}
          >
            {s.id === "resources" ? s.short : `${i + 1}. ${s.short}`}
          </a>
        ))}
      </div>
      <button type="button" className="pb-index-all" onClick={() => setAll(!allOpen)}>
        {allOpen ? "Collapse all" : "Expand all"}
      </button>
    </nav>
  );
}

export function PlaybookSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const { open, toggle } = useSections();
  const isOpen = !!open[id];
  return (
    <section id={`pb-${id}`} className={"pb-section" + (isOpen ? " open" : "")}>
      <h2>
        <button
          type="button"
          className="pb-toggle"
          aria-expanded={isOpen}
          aria-controls={`pb-body-${id}`}
          onClick={() => toggle(id)}
        >
          <span className="pb-chevron" aria-hidden="true">
            ▸
          </span>
          <span>{title}</span>
        </button>
      </h2>
      <div id={`pb-body-${id}`} className="pb-body" hidden={!isOpen}>
        {children}
      </div>
    </section>
  );
}
