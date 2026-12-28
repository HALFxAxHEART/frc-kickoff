import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useLocation, type Location } from "react-router-dom";
import { NAV_GROUPS, isSingle, type NavGroup, type NavItem } from "../nav";
import { isItemActive } from "./active";
import { ThemeToggle } from "./ThemeToggle";
import { PREVIEW_NAV_GROUP, usePreviewAccess } from "../features/preview/access";

/** The menu: the normal groups, plus the preview group only while it is unlocked. */
function useNavGroups(): NavGroup[] {
  return usePreviewAccess().status === "unlocked" ? [...NAV_GROUPS, PREVIEW_NAV_GROUP] : NAV_GROUPS;
}

const isGroupActive = (g: NavGroup, loc: Pick<Location, "pathname" | "hash">): boolean => g.items.some((i) => isItemActive(i, loc));

function ItemLink({ item, active, className, onNavigate, role }: { item: NavItem; active: boolean; className?: string; onNavigate?: () => void; role?: string }) {
  const cls = [className, active ? "active" : ""].filter(Boolean).join(" ");
  if (item.external) {
    return (
      <a href={item.to} target="_blank" rel="noreferrer" className={cls} role={role} onClick={onNavigate}>
        {item.label} <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link to={item.to} reloadDocument={item.reload} className={cls} role={role} aria-current={active ? "page" : undefined} onClick={onNavigate}>
      {item.label}
    </Link>
  );
}

/** One dropdown group on the desktop bar. Click or Enter opens it; arrows move; Escape closes. */
function DropdownGroup({ group, loc }: { group: NavGroup; loc: Location }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const active = isGroupActive(group, loc);

  // close on navigation
  useEffect(() => setOpen(false), [loc.pathname, loc.hash]);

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
        <div className="nav-menu" onKeyDown={onMenuKey}>
          {group.items.map((item) => (
            <ItemLink key={item.to} item={item} active={isItemActive(item, loc)} className="nav-menu-link" onNavigate={() => setOpen(false)} />
          ))}
        </div>
      )}
    </div>
  );
}

function PhoneDrawer({ loc, onClose }: { loc: Location; onClose: () => void }) {
  const groups = useNavGroups();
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
    const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled])"));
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
          {groups.map((group) => (
            <div key={group.key} className="drawer-group">
              {!isSingle(group) && <div className="drawer-heading">{group.label}</div>}
              {group.items.map((item) => (
                <ItemLink key={item.to} item={item} active={isItemActive(item, loc)} className="drawer-link" onNavigate={onClose} />
              ))}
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
  const groups = useNavGroups();
  const [drawer, setDrawer] = useState(false);
  const menuBtn = useRef<HTMLButtonElement>(null);

  const closeDrawer = useCallback(() => {
    setDrawer(false);
    menuBtn.current?.focus();
  }, []);

  // close the drawer when the page changes
  useEffect(() => setDrawer(false), [loc.pathname, loc.hash]);

  // a wide screen has no drawer
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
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
          {groups.map((group) =>
            isSingle(group) && group.items[0] ? (
              <ItemLink key={group.key} item={group.items[0]} active={isItemActive(group.items[0], loc)} className="nav-link" />
            ) : (
              <DropdownGroup key={group.key} group={group} loc={loc} />
            ),
          )}
        </nav>
        <div className="nav-tools">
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
      {drawer && <PhoneDrawer loc={loc} onClose={closeDrawer} />}
    </header>
  );
}
