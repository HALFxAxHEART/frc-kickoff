import type { CncFinding } from "./types";

const ORDER = { error: 0, warning: 1, info: 2 } as const;
const LABEL = { error: "Error", warning: "Warning", info: "Note" } as const;
const ICON = { error: "✕", warning: "!", info: "i" } as const;

export function FindingsList({ findings }: { findings: CncFinding[] }) {
  if (findings.length === 0) return <p className="muted">No problems found against the 5090 CAD Standards 2027.</p>;
  const sorted = [...findings].sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return (
    <ul className="cnc-findings">
      {sorted.map((f, i) => (
        <li key={`${f.code}-${i}`} className={`cnc-finding cnc-finding-${f.severity}`}>
          <span className="cnc-finding-tag">
            <span aria-hidden="true">{ICON[f.severity]}</span> {LABEL[f.severity]}
          </span>
          <div>
            <p className="cnc-finding-msg">{f.message}</p>
            {f.fix && (
              <p className="cnc-finding-fix">
                <strong>Fix:</strong> {f.fix}
              </p>
            )}
            {f.rule && <p className="cnc-finding-rule">{f.rule}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
