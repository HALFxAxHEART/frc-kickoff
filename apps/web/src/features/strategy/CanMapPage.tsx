import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { SC_NATIVE_BUSES, canMapCsv, canMapJava, canMapWarnings, scBusName, type CanDeviceData } from "@frckickoff/shared";
import { EditText } from "../kickoff/EditText";
import { ApiError, Frame } from "./Frame";
import { NumInput, download } from "./fields";
import { useStrategy, type SItem, type StrategyApi } from "./useStrategy";

export function CanMapPage() {
  return (
    <Frame
      title="CAN and power map"
      lede="Every device on the robot: its CAN ID, the PDH channel it is wired to and the breaker. The page warns about doubled-up IDs and breakers that are too big for the channel, and exports the map for the programmers."
      footer="Checks assume a REV PDH: channels 0 to 19 take breakers up to 40 A, channels 20 to 23 up to 20 A (from the 5090 electrical notes in the FRC knowledge base). CAN IDs run 0 to 62. Always check against the real wiring too."
    >
      {(workspace) => <CanMap workspace={workspace} />}
    </Frame>
  );
}

function CanMap({ workspace }: { workspace: string }) {
  const api = useStrategy(workspace, ["canDevice"]);
  const items = api.of("canDevice");
  const devices = items.map((i) => i.data);
  const warnings = useMemo(() => canMapWarnings(devices), [devices]);
  const [showJava, setShowJava] = useState(false);
  const [pkg, setPkg] = useState("frc.robot");
  const flagged = new Map<number, "error" | "warn">();
  for (const w of warnings) for (const i of w.devices) if (flagged.get(i) !== "error") flagged.set(i, w.level);

  const sorted = items
    .map((it, i) => ({ it, i }))
    .sort((a, b) => (a.it.data.subsystem || "~").localeCompare(b.it.data.subsystem || "~") || (a.it.data.canId ?? 999) - (b.it.data.canId ?? 999));

  return (
    <>
      <p className="st-small">
        Systemcore has five CAN buses ({SC_NATIVE_BUSES.map(scBusName).join(", ")}). This map does not record which bus a device is on, so its ID warnings treat everything as one bus. Plan buses and load in the{" "}
        <Link to="/systemcore?tab=can">Systemcore CAN planner</Link>.
      </p>
      <div className="st-bar">
        <button className="primary" onClick={() => api.create({ kind: "canDevice", device: "", type: "", canId: null, pdhChannel: null, breaker: null, subsystem: "" })}>
          Add a device
        </button>
        <button disabled={!items.length} onClick={() => download(`can-map-${workspace}.csv`, canMapCsv(devices), "text/csv")}>
          Download CSV
        </button>
        <button disabled={!items.length} onClick={() => setShowJava((v) => !v)}>
          {showJava ? "Hide" : "Show"} Java constants
        </button>
      </div>

      {warnings.length > 0 && (
        <ul className="st-warnings" aria-label="Warnings">
          {warnings.map((w, i) => (
            <li key={i} className={w.level}>
              <strong>{w.level === "error" ? "Fix: " : "Check: "}</strong>
              {w.message}
            </li>
          ))}
        </ul>
      )}
      {items.length > 0 && warnings.length === 0 && <p className="st-pass">No problems found.</p>}

      {showJava && (
        <div className="card">
          <div className="st-bar">
            <div className="field" style={{ margin: 0, flex: 1 }}>
              <label htmlFor="pkg">Java package</label>
              <input id="pkg" value={pkg} onChange={(e) => setPkg(e.target.value)} />
            </div>
            <button onClick={() => download("RobotMap.java", canMapJava(devices, pkg), "text/x-java-source")}>Download RobotMap.java</button>
          </div>
          <pre className="st-code">{canMapJava(devices, pkg)}</pre>
        </div>
      )}

      <ApiError api={api} />
      {api.loading ? (
        <p className="muted">Loading…</p>
      ) : items.length === 0 ? (
        <div className="card st-empty">No devices yet. Add each motor controller, sensor and the PDH with its CAN ID.</div>
      ) : (
        <div className="st-list">
          {sorted.map(({ it, i }) => (
            <DeviceRow key={it.id} item={it} api={api} level={flagged.get(i)} />
          ))}
        </div>
      )}
    </>
  );
}

function DeviceRow({ item, api, level }: { item: SItem<"canDevice">; api: StrategyApi; level: "error" | "warn" | undefined }) {
  const d: CanDeviceData = item.data;
  return (
    <div className={`st-row ${level === "error" ? "st-bad" : level === "warn" ? "st-warn" : ""}`}>
      <div className="st-head">
        <EditText value={d.device} onCommit={(device) => api.update(item, { device })} placeholder="Device name, e.g. Front left drive" />
        <button className="icon-btn" aria-label="Delete device" onClick={() => api.remove(item.id)}>
          ×
        </button>
      </div>
      <div className="st-grid">
        <div className="field">
          <label>Type</label>
          <EditText value={d.type} onCommit={(type) => api.update(item, { type })} placeholder="Kraken X60, CANcoder…" />
        </div>
        <div className="field">
          <label>CAN ID</label>
          <NumInput integer min={0} max={255} ariaLabel="CAN ID" value={d.canId} onCommit={(canId) => api.update(item, { canId })} />
        </div>
        <div className="field">
          <label>PDH channel</label>
          <NumInput integer min={0} max={255} ariaLabel="PDH channel" value={d.pdhChannel} onCommit={(pdhChannel) => api.update(item, { pdhChannel })} />
        </div>
        <div className="field">
          <label>Breaker (A)</label>
          <NumInput integer min={0} max={500} ariaLabel="Breaker in amps" value={d.breaker} onCommit={(breaker) => api.update(item, { breaker })} />
        </div>
        <div className="field">
          <label>Subsystem</label>
          <EditText value={d.subsystem} onCommit={(subsystem) => api.update(item, { subsystem })} placeholder="Drive, Intake…" />
        </div>
      </div>
    </div>
  );
}
