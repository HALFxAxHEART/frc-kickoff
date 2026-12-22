import { useState } from "react";
import { BUTTONS, type ButtonId, type ControllerId } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { useStrategy, type StrategyApi } from "./useStrategy";

const CONTROLLERS: { id: ControllerId; label: string }[] = [
  { id: "driver", label: "Driver" },
  { id: "operator", label: "Operator" },
];

interface Spot {
  id: ButtonId;
  x: number;
  y: number;
  r: number;
  text: string;
  /** Wide shape (triggers and bumpers) */
  w?: number;
  h?: number;
}

// Xbox-style layout in a 560 x 330 box.
const SPOTS: Spot[] = [
  { id: "lt", x: 110, y: 8, w: 90, h: 34, r: 8, text: "LT" },
  { id: "lb", x: 110, y: 48, w: 90, h: 26, r: 8, text: "LB" },
  { id: "rt", x: 450, y: 8, w: 90, h: 34, r: 8, text: "RT" },
  { id: "rb", x: 450, y: 48, w: 90, h: 26, r: 8, text: "RB" },
  { id: "ls", x: 135, y: 150, r: 34, text: "L" },
  { id: "rs", x: 360, y: 230, r: 34, text: "R" },
  { id: "dup", x: 215, y: 205, r: 14, text: "↑" },
  { id: "ddown", x: 215, y: 265, r: 14, text: "↓" },
  { id: "dleft", x: 185, y: 235, r: 14, text: "←" },
  { id: "dright", x: 245, y: 235, r: 14, text: "→" },
  { id: "y", x: 440, y: 105, r: 18, text: "Y" },
  { id: "x", x: 405, y: 140, r: 18, text: "X" },
  { id: "b", x: 475, y: 140, r: 18, text: "B" },
  { id: "a", x: 440, y: 175, r: 18, text: "A" },
  { id: "back", x: 245, y: 150, r: 13, text: "⧉" },
  { id: "start", x: 315, y: 150, r: 13, text: "≡" },
  { id: "lsb", x: 135, y: 215, r: 15, text: "L3" },
  { id: "rsb", x: 360, y: 295, r: 15, text: "R3" },
];

const labelOf = (id: ButtonId): string => BUTTONS.find((b) => b.id === id)?.label ?? id;

export function ControlsPage() {
  return (
    <Frame
      title="Controller map"
      lede="Pick a button on the picture (or in the list) and type what it does. Blue buttons already have an action. Use Print to put the driver and operator pictures on paper for the drive team."
      footer="Pictures show an Xbox-style controller (the kind most FRC teams use). L3 and R3 mean pressing the stick in."
    >
      {(workspace) => <Controls workspace={workspace} />}
    </Frame>
  );
}

function Controls({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["binding"]);
  const [active, setActive] = useState<ControllerId>("driver");
  return (
    <>
      <div className="st-bar st-noprint">
        <div className="st-tabs-inline" role="tablist">
          {CONTROLLERS.map((c) => (
            <button key={c.id} role="tab" aria-selected={active === c.id} className={active === c.id ? "on" : ""} onClick={() => setActive(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <span className="st-grow" />
        <button onClick={() => window.print()}>Print both</button>
      </div>
      <ApiError api={api} />
      {api.loading && <p className="muted">Loading…</p>}
      {CONTROLLERS.map((c) => (
        <div key={c.id} className={active === c.id ? "" : "st-print-only"}>
          <ControllerPanel controller={c.id} label={c.label} api={api} />
        </div>
      ))}
    </>
  );
}

function ControllerPanel({ controller, label, api }: { controller: ControllerId; label: string; api: StrategyApi }) {
  const bindings = api.of("binding").filter((b) => b.data.controller === controller);
  const byButton = new Map(bindings.map((b) => [b.data.button, b]));
  const [selected, setSelected] = useState<ButtonId | null>(null);

  function save(button: ButtonId, action: string) {
    const existing = byButton.get(button);
    const text = action.trim();
    if (existing) {
      if (!text) api.remove(existing.id);
      else if (text !== existing.data.action) api.update(existing, { action: text });
    } else if (text) {
      void api.create({ kind: "binding", controller, button, action: text });
    }
  }

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>{label} controller</h2>
      <svg className="st-ctl" viewBox="0 0 560 330" role="img" aria-label={`${label} controller`}>
        <path className="st-ctl-body" d="M90 100 C120 90 440 90 470 100 C520 110 550 200 535 290 C528 330 490 335 465 305 C440 275 420 270 280 270 C140 270 120 275 95 305 C70 335 32 330 25 290 C10 200 40 110 90 100 Z" />
        {SPOTS.map((s) => {
          const b = byButton.get(s.id);
          const cls = `st-ctl-btn${b ? " set" : ""}${selected === s.id ? " sel" : ""}`;
          const onPick = () => setSelected(s.id);
          const props = {
            className: cls,
            role: "button",
            tabIndex: 0,
            "aria-label": `${labelOf(s.id)}${b ? `: ${b.data.action}` : ""}`,
            onClick: onPick,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onPick();
              }
            },
          };
          return (
            <g key={s.id}>
              {s.w && s.h ? <rect {...props} x={s.x - s.w / 2} y={s.y} width={s.w} height={s.h} rx={s.r} /> : <circle {...props} cx={s.x} cy={s.y} r={s.r} />}
              <text className="st-ctl-text" x={s.x} y={s.w && s.h ? s.y + s.h / 2 : s.y}>
                {s.text}
              </text>
            </g>
          );
        })}
      </svg>

      {selected && (
        <div className="st-row st-noprint" style={{ marginTop: 10 }}>
          <label htmlFor={`act-${controller}`}>
            <strong>{labelOf(selected)}</strong> does…
          </label>
          <EditText key={`${controller}-${selected}-${byButton.get(selected)?.id ?? "new"}`} value={byButton.get(selected)?.data.action ?? ""} onCommit={(v) => save(selected, v)} placeholder="e.g. Hold to intake" ariaLabel={`${labelOf(selected)} action`} />
          <span className="muted st-small">Saves when you tap away. Clear the box to remove the action.</span>
        </div>
      )}

      <div className="st-table-wrap" style={{ marginTop: 12 }}>
        <table>
          <thead>
            <tr>
              <th style={{ width: "34%" }}>Button</th>
              <th>Does</th>
            </tr>
          </thead>
          <tbody>
            {BUTTONS.map((b) => {
              const bound = byButton.get(b.id);
              return (
                <tr key={b.id} className={bound ? "" : "st-dim st-noprint"}>
                  <td>
                    <button className="st-noprint" style={{ padding: "2px 8px" }} onClick={() => setSelected(b.id)}>
                      {b.label}
                    </button>
                    <span className="st-print-only">{b.label}</span>
                  </td>
                  <td>{bound ? bound.data.action : <span className="muted">not used</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
