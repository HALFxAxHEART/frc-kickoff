import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, type Location } from "react-router-dom";
import { NAV_GROUPS, isSingle, type NavGroup, type NavItem } from "../nav";
import { LAB_FAMILIES } from "../labs";
import { isItemActive } from "./active";
import { Icon } from "./Icon";
import { QuickFind } from "./QuickFind";
import { ToolLink } from "./ToolLink";
import { ThemeToggle } from "./ThemeToggle";

const isGroupActive = (g: NavGroup, loc: Pick<Location, "pathname" | "hash" | "search">): boolean => (g.key === "labs" && loc.pathname.startsWith("/labs")) || g.items.some((i) => isItemActive(i, loc));

/** A menu row: icon, name and (on the wide menu) one line about it. */
function MenuRow({ item, loc, className, onNavigate, full }: { item: NavItem; loc: Location; className: string; onNavigate: () => void; full?: boolean }) {
  return (
    <ToolLink item={item} active={isItemActive(item, loc)} className={className} onNavigate={onNavigate}>
      <Icon name={item.icon} />
      <span className="menu-row-text">
        <span className="menu-row-name">{item.label}{item.external ? " ↗" : ""}</span>
        {full && <span className="menu-row-desc">{item.desc}</span>}
      </span>
    </ToolLink>
  );
}

/** The labs menu keeps its families apart; every other group is one block. */
const sectionsOf = (g: NavGroup): { label?: string; items: NavItem[] }[] =>
  g.key === "labs" ? LAB_FAMILIES.map((f) => ({ label: f.label, items: g.items.filter((i) => f.tools.some((t) => t.to === i.to)) })) : [{ items: g.items }];

/** One dropdown group on the desktop bar. Click or Enter opens it; arrows move; Escape closes. */
function DropdownGroup({ group, loc }: { group: NavGroup; loc: Location }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const active = isGroupActive(group, loc);

  // close on navigation
  useEffect(() => setOpen(false), [loc.pathname, loc.hash, loc.search]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  const links = (): HTMLElement[] => Array.from(wrap.current?.querySelectorAll<HTMLElement>(".nav-menu a") ?? []);

  const focusAt = (i: number) => {
    const list = links();
    list[(i + list.length) % list.length]?.focus();
  };

  const onButtonKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      requestAnimationFrame(() => focusAt(0));
    }
  };

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = links();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      button.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      focusAt(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusAt(i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusAt(-1);
    } else if (e.key === "Tab" && !wrap.current?.contains(document.activeElement)) {
      setOpen(false);
    }
  };

  return (
    <div
      className="nav-group"
      ref={wrap}
      onBlur={(e) => {
        if (!wrap.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={button}
        type="button"
        className={"nav-link nav-trigger" + (active ? " active" : "")}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onButtonKey}
      >
        {group.label} <span className="nav-caret" aria-hidden="true">▾</span>
      </button>
      {open && (
        <div className={`nav-menu nav-menu-${group.key}`} onKeyDown={onMenuKey}>
          <div className="nav-menu-head">
            <span>{group.desc}</span>
            {group.key === "labs" && <Link to="/labs" onClick={() => setOpen(false)}>All labs</Link>}
          </div>
          <div className="nav-menu-body">
            {sectionsOf(group).map((sec, i) => (
              <div key={sec.label ?? i} className="nav-menu-section">
                {sec.label && <div className="nav-menu-title">{sec.label}</div>}
                {sec.items.map((item) => (
                  <MenuRow key={item.to} item={item} loc={loc} className="nav-menu-link" onNavigate={() => setOpen(false)} full={!sec.label} />
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PhoneDrawer({ loc, onClose }: { loc: Location; onClose: () => void }) {
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtn.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  // keep Tab inside the drawer, Escape closes it
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), summary")).filter((el) => el.offsetParent !== null);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="drawer-backdrop" onKeyDown={onKey}>
      <div className="drawer" role="dialog" aria-modal="true" aria-label="Site menu" ref={panel}>
        <div className="drawer-top">
          <span className="drawer-title">Menu</span>
          <button ref={closeBtn} type="button" className="drawer-close" onClick={onClose} aria-label="Close menu">
            <span aria-hidden="true">✕</span>
          </button>
        </div>
        <nav aria-label="Site">
          {NAV_GROUPS.map((group) => (
            <div key={group.key} className="drawer-group">
              {!isSingle(group) && <div className="drawer-heading">{group.label}</div>}
              {sectionsOf(group).map((sec, i) =>
                sec.label ? (
                  <details key={sec.label} className="drawer-family" open={sec.items.some((it) => isItemActive(it, loc))}>
                    <summary>{sec.label}</summary>
                    {sec.items.map((item) => (
                      <MenuRow key={item.to} item={item} loc={loc} className="drawer-link" onNavigate={onClose} />
                    ))}
                  </details>
                ) : (
                  <div key={i} className="drawer-items">
                    {sec.items.map((item) => (
                      <MenuRow key={item.to} item={item} loc={loc} className="drawer-link" onNavigate={onClose} />
                    ))}
                  </div>
                ),
              )}
            </div>
          ))}
        </nav>
      </div>
    </div>
  );
}

function Brand(): ReactNode {
  return (
    <Link to="/" className="brand" aria-label="5090 Season Tools, home">
      <span className="brand-mark">
        <img src="/logo-5090-mark.png" alt="" width="34" height="32" />
      </span>
      <span className="brand-text">
        <span className="brand-name">5090 Season Tools</span>
        <span className="brand-sub">TorqueNados</span>
      </span>
    </Link>
  );
}

export function SiteHeader() {
  const loc = useLocation();
  const [drawer, setDrawer] = useState(false);
  const [finding, setFinding] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);

  const closeDrawer = useCallback(() => {
    setDrawer(false);
    menuBtn.current?.focus();
  }, []);

  // close the drawer when the page changes
  useEffect(() => setDrawer(false), [loc.pathname, loc.hash, loc.search]);

  // Ctrl/Cmd+K anywhere, or "/" when not typing in a field
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault();
        setDrawer(false);
        setFinding(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // a wide screen has no drawer
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1000px)");
    const onChange = () => {
      if (mq.matches) setDrawer(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  return (
    <header className="app-nav">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div className="app-nav-inner">
        <Brand />
        <nav className="nav-desktop" aria-label="Site">
          {NAV_GROUPS.map((group) =>
            isSingle(group) && group.items[0] ? (
              <ToolLink key={group.key} item={group.items[0]} className="nav-link">{group.items[0].label} <span aria-hidden="true">↗</span></ToolLink>
            ) : (
              <DropdownGroup key={group.key} group={group} loc={loc} />
            ),
          )}
        </nav>
        <div className="nav-tools">
          <button type="button" className="find-button" onClick={() => setFinding(true)} aria-label="Find a tool" aria-keyshortcuts="Control+K">
            <Icon name="search" />
            <span className="find-button-text">Find a tool</span>
          </button>
          <ThemeToggle />
          <button
            ref={menuBtn}
            type="button"
            className="menu-button"
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={drawer}
            onClick={() => setDrawer(true)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span className="menu-button-text">Menu</span>
          </button>
        </div>
      </div>
      {finding && <QuickFind onClose={() => setFinding(false)} />}
      {drawer && <PhoneDrawer loc={loc} onClose={closeDrawer} />}
    </header>
  );
}
