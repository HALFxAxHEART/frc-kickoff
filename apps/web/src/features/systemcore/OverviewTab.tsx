import { SC_FOR_US, SC_KIT, SC_PRICES, SC_CHECKED, SC_LINKS, SC_RULES, SC_SPECS, SC_STATUS_MEANING, SC_WHAT, type ScStatus } from "@frckickoff/shared";
import { Facts, Out, Section, Table, Tag } from "./parts";

const HEADLINES = [
  { value: "5", label: "CAN buses (roboRIO 2: 1)" },
  { value: "4 GB", label: "RAM (roboRIO 2: 512 MB)" },
  { value: "6", label: "Smart I/O ports, 3.3 V" },
  { value: "$550", label: "for a spare, one per team" },
];

const GROUPS: ScStatus[] = ["confirmed", "preview", "unknown"];

export function OverviewTab() {
  return (
    <>
      <div className="sc-headlines">
        {HEADLINES.map((h) => (
          <div key={h.label} className="card">
            <div className="sc-big">{h.value}</div>
            <div className="muted sc-small">{h.label}</div>
          </div>
        ))}
      </div>

      <Section title="What it is">
        <Facts facts={SC_WHAT} />
      </Section>

      <Section title="What changes for us (Java, AdvantageKit swerve, CTRE, from a roboRIO 2)">
        <Facts facts={SC_FOR_US} />
      </Section>

      <Section title="Systemcore compared with roboRIO 2">
        <p className="muted sc-small">
          Figures checked {SC_CHECKED} <Tag status="confirmed" /> unless marked. Tester and older figures are noted in the row.
        </p>
        <Table caption="roboRIO 2 and Systemcore specifications" head={["Item", "roboRIO 2", "Systemcore"]} rows={SC_SPECS.map((r) => ({ key: r.item, cells: [<strong>{r.item}</strong>, r.rio, r.core] }))} />
      </Section>

      <Section title="What is in the kit">
        <Facts facts={SC_KIT} />
      </Section>

      <Section title={`Price and stock on ${SC_CHECKED}`}>
        <Table caption="Prices and stock" head={["Seller", "Item", "Price", "Stock"]} rows={SC_PRICES.map((r) => ({ key: r.seller + r.item, cells: [r.seller, r.item, r.price, r.stock] }))} />
        <p className="muted sc-small">Prices and stock change. Check the seller before ordering.</p>
      </Section>

      <Section title="Rules for 2027">
        <p className="muted sc-small">
          None of these are rule numbers. The manual comes out at kickoff. Rule previews: <Out href={SC_LINKS.preview1}>part 1</Out>, <Out href={SC_LINKS.preview2}>part 2</Out>.
        </p>
        {GROUPS.map((g) => (
          <div key={g}>
            <h3 className="sc-group">
              <Tag status={g} /> <span className="muted">{SC_STATUS_MEANING[g]}</span>
            </h3>
            <ul>
              {SC_RULES.filter((r) => r.status === g).map((r) => (
                <li key={r.text}>{r.text}</li>
              ))}
            </ul>
          </div>
        ))}
      </Section>
    </>
  );
}
