import { useId, type ReactNode } from "react";
import { SC_STATUS_LABEL, type ScFact, type ScStatus } from "@frckickoff/shared";

export function Tag({ status }: { status: ScStatus }) {
  return <span className={`sc-tag sc-tag-${status}`}>{SC_STATUS_LABEL[status]}</span>;
}

export function Facts({ facts }: { facts: readonly ScFact[] }) {
  return (
    <ul className="sc-facts">
      {facts.map((f) => (
        <li key={f.text}>
          <Tag status={f.status} />
          <span>{f.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {children}
    </section>
  );
}

/** A table that turns into stacked cards on a phone, so nothing scrolls sideways. */
export function Table({ head, rows, caption }: { head: string[]; rows: { key: string; cells: ReactNode[] }[]; caption: string }) {
  return (
    <table className="sc-table">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            {r.cells.map((c, i) => (
              <td key={i} data-label={head[i]}>
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Search({ label, value, onChange, placeholder, count }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; count: number }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="search" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      <div className="muted sc-small" role="status">
        {count === 0 ? "Nothing matches." : `${count} shown`}
      </div>
    </div>
  );
}

export function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  );
}
