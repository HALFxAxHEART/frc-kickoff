import { useId, useState } from "react";
import { Link } from "react-router-dom";
import {
  SC_BASIS_LABEL,
  SC_BUSES,
  SC_DEVICES,
  SC_DEVICE_TYPES,
  SC_LINKS,
  SC_LOAD_MAX,
  SC_LOAD_WARN,
  SC_MODES,
  SC_MODE_LABEL,
  SC_MOTOR_LIMIT,
  SC_NATIVE_BUSES,
  SC_SPI_PARTNER,
  scBusIsFd,
  scBusName,
  scBusReports,
  scClassicFrameBits,
  scDevice,
  scDeviceLoad,
  scEmptyPlan,
  scFdFrameMicros,
  scMotorCount,
  scNextId,
  scParsePlan,
  scPlanIssues,
  scSwervePlan,
  type ScBus,
  type ScBusReport,
  type ScDevice,
  type ScDeviceType,
  type ScNativeBus,
  type ScPlan,
} from "@frckickoff/shared";
import { Num } from "../intake-lab/Num";
import { Facts, Out, Tag } from "./parts";
import { useStored } from "./useStored";

const busLabel = (bus: ScBus) => (bus === "canivore" ? "CANivore" : `${scBusName(bus)} (${bus})`);
const clampId = (n: number) => Math.min(255, Math.max(0, Math.round(n)));

function BusCard({ report, plan, onMode }: { report: ScBusReport; plan: ScPlan; onMode: (bus: ScNativeBus, mode: ScPlan["modes"][ScNativeBus]) => void }) {
  const { bus, devices, pct, level } = report;
  const id = useId();
  const partner = bus === "canivore" ? null : SC_SPI_PARTNER[bus];
  return (
    <div className={`card sc-bus sc-bus-${level}`}>
      <div className="sc-bus-head">
        <h3>{busLabel(bus)}</h3>
        <div className="sc-bus-load">
          <span className="sc-big">{pct.toFixed(1)} %</span>
          <span className="muted sc-small"> load, estimate{level === "ok" ? "" : level === "warn" ? " (high)" : " (over limit)"}</span>
        </div>
      </div>
      <div className="sc-meter" role="img" aria-label={`${scBusName(bus)} load ${pct.toFixed(0)} percent. Warning line at ${SC_LOAD_WARN}, limit at ${SC_LOAD_MAX}.`}>
        <div className="sc-meter-fill" style={{ width: `${Math.min(100, pct)}%` }} />
        <span style={{ left: `${SC_LOAD_WARN}%` }} />
        <span style={{ left: `${SC_LOAD_MAX}%` }} />
      </div>
      <div className="sc-scale muted" aria-hidden="true">
        <span style={{ left: `${SC_LOAD_WARN}%` }}>{SC_LOAD_WARN} %</span>
        <span style={{ left: `${SC_LOAD_MAX}%` }}>{SC_LOAD_MAX}</span>
      </div>
      <ol className="sc-chain">
        <li className="sc-chain-end">{bus === "canivore" ? "CANivore" : "Systemcore"}</li>
        {devices.map((d) => (
          <li key={d.id}>
            {d.name || scDevice(d.type).label} <b>{d.canId}</b>
          </li>
        ))}
        <li className="sc-chain-end">120 Ω at this end</li>
      </ol>
      {bus !== "canivore" && (
        <div className="field">
          <label htmlFor={id}>Bus mode</label>
          <select
            id={id}
            value={plan.modes[bus]}
            onChange={(e) => {
              const mode = SC_MODES.find((m) => m === e.target.value);
              if (mode) onMode(bus, mode);
            }}
          >
            {SC_MODES.map((m) => (
              <option key={m} value={m}>
                {SC_MODE_LABEL[m]}
              </option>
            ))}
          </select>
        </div>
      )}
      {partner && <div className="muted sc-small">Shares an internal link with {scBusName(partner)}.</div>}
      {bus === "S0" && <div className="muted sc-small">The CAN pins in the power connector are this same bus.</div>}
    </div>
  );
}

function DeviceRow({ device, plan, bad, onChange, onRemove }: { device: ScDevice; plan: ScPlan; bad: "error" | "warn" | undefined; onChange: (patch: Partial<ScDevice>) => void; onRemove: () => void }) {
  const uid = useId();
  const spec = scDevice(device.type);
  const load = scDeviceLoad(device, scBusIsFd(plan, device.bus));
  const name = device.name || spec.label;
  return (
    <li className={`sc-device${bad ? ` sc-device-${bad}` : ""}`}>
      <details>
        <summary>
          <span>
            <strong>{name}</strong>
            <span className="muted sc-small">
              {" "}
              ID {device.canId}, {scBusName(device.bus)}, {load.pct.toFixed(1)} %{bad ? (bad === "error" ? ", fix" : ", check") : ""}
            </span>
          </span>
        </summary>
        <div className="sc-device-fields">
          <div className="field">
            <label htmlFor={`${uid}n`}>Name</label>
            <input id={`${uid}n`} value={device.name} maxLength={80} onChange={(e) => onChange({ name: e.target.value })} />
          </div>
          <div className="field">
            <label htmlFor={`${uid}t`}>Type</label>
            <select
              id={`${uid}t`}
              value={device.type}
              onChange={(e) => {
                const type = SC_DEVICE_TYPES.find((t) => t === e.target.value);
                if (type) onChange({ type, fps: null, follows: null });
              }}
            >
              {SC_DEVICE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {SC_DEVICES[t].label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${uid}b`}>Bus</label>
            <select
              id={`${uid}b`}
              value={device.bus}
              onChange={(e) => {
                const bus = SC_BUSES.find((b) => b === e.target.value);
                if (bus) onChange({ bus });
              }}
            >
              {SC_BUSES.map((b) => (
                <option key={b} value={b}>
                  {busLabel(b)}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>
              CAN ID
              <Num value={device.canId} step={1} min={0} max={62} onChange={(v) => onChange({ canId: clampId(v) })} />
            </label>
          </div>
          <div className="field">
            <label htmlFor={`${uid}r`}>Frames per second (optional)</label>
            <input
              id={`${uid}r`}
              type="number"
              min={0}
              max={100000}
              step={10}
              value={device.fps ?? ""}
              placeholder={spec.ctre ? "CTRE default" : String(spec.fps ?? "")}
              onChange={(e) => onChange({ fps: e.target.value === "" ? null : Math.min(100000, Math.max(0, Number(e.target.value) || 0)) })}
            />
            <div className="muted sc-small">Using {SC_BASIS_LABEL[load.basis]}.</div>
          </div>
          {spec.motor && (
            <div className="field">
              <label htmlFor={`${uid}f`}>Follows</label>
              <select id={`${uid}f`} value={device.follows ?? ""} onChange={(e) => onChange({ follows: e.target.value || null })}>
                <option value="">No leader</option>
                {plan.devices
                  .filter((d) => d.id !== device.id && d.type === device.type)
                  .map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name || `ID ${d.canId}`} ({scBusName(d.bus)})
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>
        <button type="button" className="danger" aria-label={`Remove ${name}`} onClick={onRemove}>
          Remove
        </button>
      </details>
    </li>
  );
}

export function CanPlannerTab() {
  const [plan, setPlan, error] = useStored<ScPlan>("frc5090.systemcore.can.v1", scParsePlan, () => scSwervePlan());
  const [type, setType] = useState<ScDeviceType>("talonfx");
  const [bus, setBus] = useState<ScBus>("S1");
  const uid = useId();

  const reports = scBusReports(plan);
  const issues = scPlanIssues(plan);
  const motors = scMotorCount(plan);
  const worst = reports.reduce((a, b) => (b.pct > a.pct ? b : a));
  const errors = issues.filter((i) => i.level === "error").length;
  const flagged = new Map<string, "error" | "warn">();
  for (const i of issues) for (const d of i.devices) if (flagged.get(d) !== "error") flagged.set(d, i.level);
  const used = reports.filter((r) => r.devices.length > 0);
  const usedNative = SC_NATIVE_BUSES.filter((b) => used.some((r) => r.bus === b));
  // S0 and S2 always show: they are where the suggested layout puts things.
  const shown = reports.filter((r) => r.devices.length > 0 || r.bus === "S0" || r.bus === "S2" || (r.bus !== "canivore" && plan.modes[r.bus] !== "classic"));
  const idle = reports.filter((r) => !shown.includes(r)).map((r) => scBusName(r.bus));

  const add = () => {
    const canId = scNextId(plan, type, bus);
    const id = `d${Date.now().toString(36)}${plan.devices.length}`;
    setPlan({ ...plan, devices: [...plan.devices, { id, name: "", type, canId, bus, fps: null, follows: null }] });
  };
  const change = (id: string, patch: Partial<ScDevice>) => setPlan((p) => ({ ...p, devices: p.devices.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  const remove = (id: string) =>
    setPlan((p) => ({ ...p, devices: p.devices.filter((d) => d.id !== id).map((d) => (d.follows === id ? { ...d, follows: null } : d)) }));
  const replace = (next: ScPlan) => {
    if (plan.devices.length === 0 || window.confirm("Replace the current plan?")) setPlan(next);
  };

  return (
    <>
      <div className="sc-headlines" aria-live="polite">
        <div className="card">
          <div className="sc-big">{plan.devices.length}</div>
          <div className="muted sc-small">CAN devices</div>
        </div>
        <div className="card">
          <div className={`sc-big${motors > SC_MOTOR_LIMIT ? " sc-warn-text" : ""}`}>{motors}</div>
          <div className="muted sc-small">
            CAN motor controllers (preview limit: {SC_MOTOR_LIMIT} motors) <Tag status="preview" />
          </div>
        </div>
        <div className="card">
          <div className="sc-big">{worst.pct.toFixed(0)} %</div>
          <div className="muted sc-small">busiest bus: {worst.devices.length ? scBusName(worst.bus) : "none"}</div>
        </div>
        <div className="card">
          <div className={`sc-big${errors ? " sc-bad-text" : issues.length ? " sc-warn-text" : " sc-good-text"}`}>{issues.length}</div>
          <div className="muted sc-small">{issues.length ? `problems, ${errors} to fix` : "problems found"}</div>
        </div>
      </div>

      <div className="sc-planner">
        <div>
          <div className="card">
            <h2>Devices</h2>
            <div className="sc-choice">
              <button type="button" onClick={() => replace(scSwervePlan())}>
                Suggested swerve layout
              </button>
              <button type="button" onClick={() => replace(scSwervePlan("canivore"))}>
                Swerve on a CANivore
              </button>
              <button type="button" disabled={plan.devices.length === 0} onClick={() => replace(scEmptyPlan())}>
                Clear
              </button>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor={`${uid}t`}>Device to add</label>
                <select id={`${uid}t`} value={type} onChange={(e) => setType(SC_DEVICE_TYPES.find((t) => t === e.target.value) ?? "talonfx")}>
                  {SC_DEVICE_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {SC_DEVICES[t].label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${uid}b`}>On bus</label>
                <select id={`${uid}b`} value={bus} onChange={(e) => setBus(SC_BUSES.find((b) => b === e.target.value) ?? "S1")}>
                  {SC_BUSES.map((b) => (
                    <option key={b} value={b}>
                      {busLabel(b)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button type="button" className="primary" disabled={plan.devices.length >= 100} onClick={add}>
              Add device
            </button>
            <p className="muted sc-small">Open a device to rename it, move it or change its ID. Saved in this browser only.</p>
            {error && <p className="error">{error}</p>}
            {plan.devices.length === 0 ? (
              <p className="muted">No devices yet.</p>
            ) : (
              <ul className="sc-devices">
                {plan.devices.map((d) => (
                  <DeviceRow key={d.id} device={d} plan={plan} bad={flagged.get(d.id)} onChange={(patch) => change(d.id, patch)} onRemove={() => remove(d.id)} />
                ))}
              </ul>
            )}
          </div>
        </div>

        <div>
          {issues.length === 0 ? (
            <p className="sc-good-text">No doubled IDs, overloaded buses or unsupported combinations found.</p>
          ) : (
            <ul className="sc-issues" aria-label="Problems">
              {issues.map((i) => (
                <li key={i.message} className={`sc-issue-${i.level}`}>
                  <strong>{i.level === "error" ? "Fix: " : "Check: "}</strong>
                  {i.message}
                </li>
              ))}
            </ul>
          )}
          {shown.map((r) => (
            <BusCard key={r.bus} report={r} plan={plan} onMode={(b, mode) => setPlan((p) => ({ ...p, modes: { ...p.modes, [b]: mode } }))} />
          ))}
          {idle.length > 0 && <p className="muted sc-small">Empty: {idle.join(", ")}. Add a device to one to see it here.</p>}
        </div>
      </div>

      {usedNative.length > 0 && (
        <div className="card">
          <h2>Java bus objects</h2>
          <pre className="sc-code">{usedNative.map((b) => `private final CANBus bus${b} = new CANBus(CANPort.CAN_${b});`).join("\n")}</pre>
          {usedNative.some((b) => plan.modes[b] === "fd5") && (
            <pre className="sc-code">{usedNative.filter((b) => plan.modes[b] === "fd5").map((b) => `RobotController.setCANBusMode(CANPort.CAN_${b}, CANBusMode.FD_5M);`).join("\n")}</pre>
          )}
          {usedNative.includes("S2") && plan.modes.S2 === "ctrefd" && <pre className="sc-code">CANBus.setSystemcoreCANSpeed(CANPort.CAN_S2, CANSpeed.CANFD_CTRE); // before any device is made</pre>}
          <p>
            Record channels and breakers on the <Link to="/can-map">CAN and power map</Link>.
          </p>
        </div>
      )}

      <div className="card">
        <h2>Bus rules</h2>
        <Facts
          facts={[
            { status: "confirmed", text: "Five separate buses, can_s0 to can_s4. All start as classic CAN at 1 Mbps. FD is turned on per bus." },
            { status: "confirmed", text: "An FD frame on a bus with a CAN 2.0-only device (PDH, PCM, older parts) takes the whole bus down." },
            { status: "confirmed", text: "Each bus has 120 Ω built in at Systemcore. Add a terminator at the far end; the PDH or PDP can do that for only one bus." },
            { status: "confirmed", text: "CTRE CAN FD on a native bus is experimental, on can_s2 only, with an add-on package." },
            { status: "preview", text: "A CANivore is still legal in 2027 to add buses." },
            { status: "advice", text: "Swerve on can_s2 (or the CANivore), PDH on can_s0, mechanisms on can_s1, can_s3 and can_s4. Our November wiring notes put swerve on can_s0; use this newer layout." },
          ]}
        />
        <p className="muted sc-small">
          <Out href={SC_LINKS.canWiring}>CAN wiring basics</Out>
        </p>
      </div>

      <details className="card">
        <summary>How the load is estimated</summary>
        <ul>
          <li>CTRE devices use CTRE's published Phoenix 6 default share of a bus, classic or FD. Those figures predate the 2027 beta, and CANrange, CANdle and other traffic vary.</li>
          <li>
            A typed rate, and every non-CTRE device, uses 8 byte frames: {scClassicFrameBits()} bits each on classic (worst-case stuffing, so {scClassicFrameBits()} µs), or about {scFdFrameMicros().toFixed(1)} µs
            on 5 Mbps FD.
          </li>
          <li>SPARK uses REV's default status periods (about 200 frames a second, community figure). PDH, PDP, pneumatics, Redux and other devices use a placeholder of 100 frames a second that we picked. Type the real rate if you know it.</li>
          <li>
            Over {SC_LOAD_WARN} % is a warning (community rule of thumb), over {SC_LOAD_MAX} % is over CTRE's limit. Diagnostic traffic can add up to about 5 % more.
          </li>
          <li>Treat every number here as an estimate. Check the real bus use in the Systemcore web dashboard (System page).</li>
        </ul>
      </details>
    </>
  );
}
