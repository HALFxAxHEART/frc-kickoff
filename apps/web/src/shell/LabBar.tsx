import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import { activeLab } from "../labs";
import { Icon } from "./Icon";
import { ToolLink } from "./ToolLink";

/** The strip above every lab: which family it is in, and the other labs of that family one tap away. */
export function LabBar() {
  const loc = useLocation();
  const open = activeLab(loc);
  const strip = useRef<HTMLDivElement>(null);
  const current = open?.tool.to;

  // On a phone the strip scrolls sideways: keep the open lab in view without moving the page itself.
  useEffect(() => {
    const box = strip.current;
    const link = box?.querySelector<HTMLElement>('[aria-current="page"]');
    if (box && link) box.scrollLeft = link.offsetLeft - (box.clientWidth - link.offsetWidth) / 2;
  }, [current]);

  if (!open) return null;
  return (
    <nav className="lab-bar" aria-label={`${open.family.label} labs`}>
      <div className="lab-bar-inner">
        <Link to={`/labs#${open.family.key}`} className="lab-bar-family">
          <Icon name={open.family.icon} size={18} />
          {open.family.label}
        </Link>
        <div className="lab-bar-tools" ref={strip}>
          {open.family.tools.map((t) => (
            <ToolLink key={t.to} item={t} active={t.to === current} className="lab-bar-tool">
              {t.label}
            </ToolLink>
          ))}
        </div>
      </div>
    </nav>
  );
}
