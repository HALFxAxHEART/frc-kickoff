import { useState } from "react";
import {
  SC_ADDRESSES,
  SC_CHANGES,
  SC_CHECKED,
  SC_IMAGING,
  SC_IMPORT,
  SC_INSTALL,
  SC_LINKS,
  SC_RECOVERY,
  SC_VENDORS,
  SC_VENDOR_LABEL,
  SC_VERSIONS,
  SC_VERSION_NOTES,
  scSearch,
  type ScArea,
} from "@frckickoff/shared";
import { Facts, Out, Search, Section, Table, Tag } from "./parts";

const AREAS: (ScArea | "All")[] = ["All", "WPILib", "Phoenix 6", "AdvantageKit"];

function Changes() {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState<ScArea | "All">("All");
  const rows = scSearch(
    SC_CHANGES.filter((c) => area === "All" || c.area === area),
    query,
    (c) => `${c.old} ${c.now} ${c.note ?? ""} ${c.area}`,
  );
  return (
    <>
      <p className="muted sc-small">
        <Tag status="confirmed" /> Java view, from the <Out href={SC_LINKS.changelog}>WPILib changelog</Out> and vendor notes. Includes the alpha and beta changes.
      </p>
      <div className="sc-choice" role="group" aria-label="Library">
        {AREAS.map((a) => (
          <button key={a} type="button" aria-pressed={a === area} onClick={() => setArea(a)}>
            {a}
          </button>
        ))}
      </div>
      <Search label="Search old or new names" value={query} onChange={setQuery} placeholder="robotInit, TalonFX, chooser…" count={rows.length} />
      <Table
        caption="Old name or behaviour and what replaces it"
        head={["Old", "New", "Library"]}
        rows={rows.map((c) => ({
          key: c.area + c.old,
          cells: [
            <code>{c.old}</code>,
            <>
              <code>{c.now}</code>
              {c.note && <div className="muted sc-small">{c.note}</div>}
            </>,
            c.area,
          ],
        }))}
      />
    </>
  );
}

export function SoftwareTab() {
  return (
    <>
      <Section title="These three versions must match">
        <Table
          caption="Current versions"
          head={["Piece", "Version", "Date"]}
          rows={SC_VERSIONS.map((v) => ({ key: v.piece, cells: [<Out href={v.link}>{v.piece}</Out>, <code>{v.version}</code>, v.date] }))}
        />
        <Facts facts={SC_VERSION_NOTES} />
      </Section>

      <Section title="Image or update the Systemcore">
        <p className="muted sc-small">
          <Tag status="confirmed" /> Full steps: <Out href={SC_LINKS.imaging}>WPILib imaging page</Out>.
        </p>
        <ol className="sc-steps">
          {SC_IMAGING.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p>{SC_RECOVERY}</p>
        <Table caption="Addresses" head={["Connection", "Address"]} rows={SC_ADDRESSES.map((a) => ({ key: a.how, cells: [a.how, <code>{a.address}</code>] }))} />
        <p className="muted sc-small">
          Default Linux login is <code>systemcore</code> / <code>systemcore</code>.
        </p>
      </Section>

      <Section title="Install WPILib 2027">
        <Facts facts={SC_INSTALL} />
        <p>
          <Out href={SC_LINKS.install}>WPILib install guide</Out>
        </p>
      </Section>

      <Section title="Import our project">
        <p className="muted sc-small">
          <Tag status="confirmed" /> From the <Out href={SC_LINKS.importGuide}>import guide</Out>. Do it on a new branch.
        </p>
        <ol className="sc-steps">
          {SC_IMPORT.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <p>Every Phoenix 6 device now needs a bus:</p>
        <pre className="sc-code">{`private final CANBus swerveBus = new CANBus(CANPort.CAN_S2);
private final CANBus canivore = new CANBus("canivore");
private final TalonFX motor = new TalonFX(20, swerveBus);`}</pre>
      </Section>

      <Section title="Breaking changes: old to new">
        <Changes />
      </Section>

      <Section title={`Vendor libraries on ${SC_CHECKED}`}>
        <p className="muted sc-small">
          For WPILib 2027.1-1 beta. A star marks what we use. <Out href={SC_LINKS.compatibility}>Live compatibility table</Out>.
        </p>
        <Table
          caption="Vendor library status"
          head={["Library", "Status", "Version", "Notes"]}
          rows={SC_VENDORS.map((v) => ({
            key: v.name,
            cells: [
              <strong>
                {v.ours ? "★ " : ""}
                {v.name}
              </strong>,
              <span className={`sc-state sc-state-${v.state}`}>{SC_VENDOR_LABEL[v.state]}</span>,
              v.version,
              v.note,
            ],
          }))}
        />
      </Section>
    </>
  );
}
