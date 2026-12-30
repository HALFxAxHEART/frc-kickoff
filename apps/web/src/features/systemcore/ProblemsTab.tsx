import { useState } from "react";
import { Link } from "react-router-dom";
import { SC_PROBLEMS, scSearch } from "@frckickoff/shared";
import { Search, Tag } from "./parts";

export function ProblemsTab() {
  const [query, setQuery] = useState("");
  const rows = scSearch(SC_PROBLEMS, query, (p) => `${p.symptom} ${p.fix}`);
  return (
    <>
      <p>
        Search by what you see. For the lights, use the <Link to="/systemcore?tab=wiring">status light lookup</Link>. None of the hardware faults FIRST lists for early test units are listed for production units.
      </p>
      <Search label="Symptom" value={query} onChange={setQuery} placeholder="CAN, deploy, USB, hot…" count={rows.length} />
      {rows.map((p) => (
        <article key={p.symptom} className="card">
          <h3>{p.symptom}</h3>
          <p className="sc-fix">
            <Tag status={p.status} /> {p.fix}
          </p>
        </article>
      ))}
    </>
  );
}
