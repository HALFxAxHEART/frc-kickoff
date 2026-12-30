import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate } from "react-router-dom";
import type { NavItem } from "../nav";
import { Icon } from "./Icon";
import { searchPages } from "./search";

/** Search box over every page and lab. Opens with the header button, Ctrl/Cmd+K or "/". */
export function QuickFind({ onClose }: { onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [at, setAt] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const navigate = useNavigate();
  const found = useMemo(() => searchPages(query), [query]);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [at, found]);

  // close() hands focus back to the button that opened it, then fires onClose
  const close = () => dialog.current?.close();
  const go = (item: NavItem) => {
    close();
    if (item.external) window.open(item.to, "_blank", "noopener");
    else if (item.reload) window.location.assign(item.to);
    else void navigate(item.to);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const pick = found[at];
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (found.length > 0) setAt((at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length);
    } else if (e.key === "Enter" && pick) {
      e.preventDefault();
      go(pick.item);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="find"
      aria-label="Find a tool"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="find-box">
        <div className="find-top">
          <Icon name="search" />
          <input
            type="text"
            autoFocus
            value={query}
            placeholder="Find a tool: turret, battery, field map"
            aria-label="Find a tool"
            role="combobox"
            aria-expanded="true"
            aria-controls="find-list"
            aria-activedescendant={found[at] ? `find-${at}` : undefined}
            onChange={(e) => {
              setQuery(e.target.value);
              setAt(0);
            }}
            onKeyDown={onKey}
          />
          <button type="button" onClick={close}>Close</button>
        </div>
        <ul id="find-list" role="listbox" aria-label="Tools" ref={list}>
          {found.map((f, i) => (
            <li key={f.item.to} id={`find-${i}`} role="option" aria-selected={i === at} onClick={() => go(f.item)} onMouseMove={() => i !== at && setAt(i)}>
              <Icon name={f.item.icon} />
              <span className="find-name">{f.item.label}</span>
              <span className="find-group">{f.group}</span>
            </li>
          ))}
        </ul>
        {found.length === 0 && <p className="muted find-none">Nothing matches "{query}". Try one word, like "arm" or "wiring".</p>}
      </div>
    </dialog>
  );
}
