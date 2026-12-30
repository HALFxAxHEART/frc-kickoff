import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { NavItem } from "../nav";

/** One link that handles all three kinds of entry: a page here, the separate wiring page, and another site. */
export function ToolLink({ item, active, className, onNavigate, children }: { item: Pick<NavItem, "to" | "reload" | "external">; active?: boolean; className?: string; onNavigate?: () => void; children: ReactNode }) {
  const cls = [className, active ? "active" : ""].filter(Boolean).join(" ");
  if (item.external) {
    return (
      <a href={item.to} target="_blank" rel="noreferrer" className={cls} onClick={onNavigate}>
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return (
    <Link to={item.to} reloadDocument={item.reload} className={cls} aria-current={active ? "page" : undefined} onClick={onNavigate}>
      {children}
    </Link>
  );
}
