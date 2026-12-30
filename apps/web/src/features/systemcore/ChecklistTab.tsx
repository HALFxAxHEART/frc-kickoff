import { SC_CHECKLIST, scProgress, scStoredTicks } from "@frckickoff/shared";
import { useStored } from "./useStored";
import { Tag } from "./parts";

const ALL = SC_CHECKLIST.flatMap((g) => g.tasks);

function readTicks(raw: string): string[] | null {
  try {
    const parsed = scStoredTicks.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
}

export function ChecklistTab() {
  const [ticks, setTicks, error] = useStored("frc5090.systemcore.checklist.v1", readTicks, () => []);
  const done = new Set(ticks);
  const total = scProgress(ALL, done);

  return (
    <>
      <div className="card">
        <div className="sc-big">
          {total.done} of {total.total} done
        </div>
        <progress className="sc-progress" value={total.done} max={total.total} aria-label="Overall progress" />
        <p className="muted sc-small">
          <Tag status="advice" /> Ticks are saved in this browser only.
        </p>
        <button type="button" disabled={ticks.length === 0} onClick={() => window.confirm("Clear every tick?") && setTicks([])}>
          Clear all ticks
        </button>
        {error && <p className="error">{error}</p>}
      </div>

      {SC_CHECKLIST.map((g) => {
        const progress = scProgress(g.tasks, done);
        return (
          <section key={g.id} className="card">
            <h2>{g.title}</h2>
            <progress className="sc-progress" value={progress.done} max={progress.total} aria-label={`${g.title} progress`} />
            <div className="muted sc-small">
              {progress.done} of {progress.total}
            </div>
            <ul className="sc-checks">
              {g.tasks.map((t) => (
                <li key={t.id}>
                  <label className={done.has(t.id) ? "sc-done" : undefined}>
                    <input
                      type="checkbox"
                      checked={done.has(t.id)}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setTicks((prev) => (on ? [...prev.filter((x) => x !== t.id), t.id] : prev.filter((x) => x !== t.id)));
                      }}
                    />
                    <span>{t.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
