const LEFT = [
  { y: 16, name: "Battery, breaker, PDH/PDP", sub: "fused channel", link: "power" },
  { y: 74, name: "CAN buses S0 to S4", sub: "motors, sensors, PDH", link: "2-pin SL" },
  { y: 132, name: "Robot radio", sub: "VH-109", link: "Ethernet" },
  { y: 190, name: "Sensors, switches, LEDs", sub: "6 ports, 3.3 V", link: "Smart I/O" },
  { y: 248, name: "I²C sensors", sub: "2 ports", link: "4-pin SL" },
  { y: 306, name: "Cameras, log USB stick", sub: "4 ports", link: "USB-A" },
  { y: 364, name: "Robot signal light", sub: "10 V", link: "RSL" },
  { y: 422, name: "Laptop (bench only)", sub: "does not power it", link: "USB-C" },
] as const;

export function BlockDiagram() {
  return (
    <figure className="sc-figure">
      <svg viewBox="0 0 360 470" role="img" aria-label="What connects to Systemcore: battery power through the PDH or PDP, five CAN buses, the robot radio over Ethernet, Smart I/O, I²C, USB, the robot signal light, and a laptop over USB-C.">
        <rect className="sc-core" x="262" y="16" width="96" height="452" rx="10" />
        <text className="sc-d-title" x="310" y="240" textAnchor="middle">
          Systemcore
        </text>
        {LEFT.map((b) => (
          <g key={b.name}>
            <rect className="sc-box" x="2" y={b.y} width="180" height="46" rx="8" />
            <text className="sc-d-name" x="10" y={b.y + 20}>
              {b.name}
            </text>
            <text className="sc-d-sub" x="10" y={b.y + 36}>
              {b.sub}
            </text>
            <line className={b.link === "power" ? "sc-wire sc-wire-power" : "sc-wire"} x1="182" y1={b.y + 23} x2="262" y2={b.y + 23} />
            <text className="sc-d-sub" x="222" y={b.y + 18} textAnchor="middle">
              {b.link}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="muted sc-small">Block diagram, not to scale. It shows what connects, not where the ports are on the case.</figcaption>
    </figure>
  );
}
