import { describe, expect, test } from "bun:test";
import { LAB_FAMILIES, activeLab } from "./labs";

const label = (pathname: string, search = "") => activeLab({ pathname, search })?.tool.label ?? null;

describe("lab families", () => {
  test("no lab is listed twice", () => {
    const all = LAB_FAMILIES.flatMap((f) => f.tools.map((t) => t.to));
    expect(new Set(all).size).toBe(all.length);
  });
  test("every listed address opens itself", () => {
    for (const f of LAB_FAMILIES)
      for (const t of f.tools) {
        const [path = "", q = ""] = t.to.split("?");
        expect(activeLab({ pathname: path, search: q ? `?${q}` : "" })?.tool.to).toBe(t.to);
      }
  });
  test("addresses without a view fall back to what the page shows", () => {
    expect(label("/simulate")).toBe("4-bar");
    expect(label("/intake-lab")).toBe("Rollers");
    expect(label("/shooter-lab")).toBe("Flight");
    expect(label("/shooter-lab", "?setup=abc")).toBe("Wheels and test log");
    expect(label("/elevator/", "?s=abc")).toBe("Elevator");
    expect(label("/game")).toBeNull();
  });
});
