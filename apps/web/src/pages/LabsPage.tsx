import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { LAB_FAMILIES } from "../labs";
import { Icon } from "../shell/Icon";
import { ToolLink } from "../shell/ToolLink";

export function LabsPage() {
  const { hash } = useLocation();
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [hash]);

  return (
    <div>
      <h1>Labs</h1>
      <p className="lede">Size it here before cutting metal. Everything runs in your browser as you type, and most labs can save a setup for the whole team.</p>
      {LAB_FAMILIES.map((f) => (
        <section key={f.key} id={f.key} className="lab-family" aria-labelledby={`fam-${f.key}`}>
          <header>
            <h2 id={`fam-${f.key}`}>{f.label}</h2>
            <p>{f.desc}</p>
          </header>
          <div className="tool-list">
            {f.tools.map((t) => (
              <ToolLink key={t.to} item={t} className="tool-row">
                <Icon name={t.icon} size={22} />
                <span>
                  <strong>{t.label}</strong>
                  <span className="tool-row-desc">{t.desc}</span>
                </span>
              </ToolLink>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
