import { describe, expect, test } from "bun:test";
import { NAV_GROUPS } from "./nav";

describe("nav config", () => {
  test("every entry has a label, a path and a description, and no path appears twice", () => {
    const seen = new Set<string>();
    for (const g of NAV_GROUPS) {
      expect(g.items.length).toBeGreaterThan(0);
      for (const i of g.items) {
        expect(i.label.length).toBeGreaterThan(0);
        expect(i.desc.length).toBeGreaterThan(0);
        expect(seen.has(i.to)).toBe(false);
        seen.add(i.to);
      }
    }
  });
  test("the groups are in the order the season uses them (the Team Hub appears only with VITE_HUB_URL)", () => {
    const keys = NAV_GROUPS.map((g) => g.key);
    expect(keys.slice(0, 6)).toEqual(["home", "plan", "learn", "labs", "build", "software"]);
    expect(keys.includes("hub")).toBe(Boolean(process.env.VITE_HUB_URL?.trim()));
  });
  test("the wiring editor is a full page load", () => {
    const wiring = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.to === "/wiring/");
    expect(wiring?.reload).toBe(true);
  });
});
