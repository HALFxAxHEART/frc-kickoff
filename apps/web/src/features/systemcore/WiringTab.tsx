import { useState } from "react";
import { Link } from "react-router-dom";
import { SC_CONNECTORS, SC_CONNECTOR_NOTES, SC_IO_LIMITS, SC_LEDS, SC_LED_NAMES, SC_LINKS, SC_MOUNTING, SC_POWER, type ScLed } from "@frckickoff/shared";
import { Facts, Out, Section, Table, Tag } from "./parts";
import { BlockDiagram } from "./BlockDiagram";

const LEDS: ScLed[] = ["power", "mode", "status"];

function LedLookup() {
  const [led, setLed] = useState<ScLed>("status");
  const states = SC_LEDS.filter((s) => s.led === led);
  const [state, setState] = useState("Blinking red");
  const picked = states.find((s) => s.state === state) ?? states[0];
  const colour = picked?.state.includes("green") ? "good" : picked?.state.includes("red") ? "bad" : picked?.state === "Off" ? "off" : "on";

  return (
    <>
      <p className="muted sc-small">
        Pick the light and what it is doing. <Tag status="confirmed" /> from the <Out href={SC_LINKS.statusLights}>FRC Docs status light page</Out>.
      </p>
      <div className="sc-choice" role="group" aria-label="Which light">
        {LEDS.map((l) => (
          <button key={l} type="button" aria-pressed={l === led} onClick={() => setLed(l)}>
            {SC_LED_NAMES[l]} light
          </button>
        ))}
      </div>
      <div className="sc-choice" role="group" aria-label="What it is doing">
        {states.map((s) => (
          <button key={s.state} type="button" aria-pressed={s === picked} onClick={() => setState(s.state)}>
            {s.state}
          </button>
        ))}
      </div>
      {picked && (
        <div className="sc-led-result" role="status">
          <span className={`sc-led sc-led-${colour}${picked.state.startsWith("Blinking") ? " sc-blink" : ""}`} aria-hidden="true" />
          <strong>{picked.meaning}</strong>
        </div>
      )}
    </>
  );
}

export function WiringTab() {
  return (
    <>
      <Section title="Block diagram">
        <BlockDiagram />
        <p>
          Draw the real robot in the <a href="/wiring/">wiring editor</a>, list IDs and breakers on the <Link to="/can-map">CAN and power map</Link>, and plan bus load in the <Link to="/systemcore?tab=can">CAN planner</Link>.
        </p>
      </Section>

      <Section title="Status lights">
        <LedLookup />
      </Section>

      <Section title="Power">
        <Facts facts={SC_POWER} />
      </Section>

      <Section title="Connectors">
        <Table caption="Connector part numbers" head={["Used for", "Part"]} rows={SC_CONNECTORS.map((c) => ({ key: c.use, cells: [<strong>{c.use}</strong>, c.part] }))} />
        <Facts facts={SC_CONNECTOR_NOTES} />
      </Section>

      <Section title="Smart I/O and sensor limits">
        <p className="muted sc-small">
          <Tag status="confirmed" /> Electrical figures come from Limelight's alpha spec sheet and the WPILib hardware pages.
        </p>
        <Table caption="Smart I/O limits" head={["Item", "Limit"]} rows={SC_IO_LIMITS.map((r) => ({ key: r.item, cells: [<strong>{r.item}</strong>, r.value] }))} />
      </Section>

      <Section title="Mounting and cooling">
        <Facts facts={SC_MOUNTING} />
        <p>
          <Out href={SC_LINKS.step}>Official CAD (STEP file)</Out>
        </p>
      </Section>
    </>
  );
}
