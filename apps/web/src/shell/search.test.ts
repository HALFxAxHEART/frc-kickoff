import { expect, test } from "bun:test";
import { searchPages } from "./search";

const first = (q: string) => searchPages(q)[0]?.item.label;

test("finds pages by name, by nickname and by lab family", () => {
  expect(first("turret")).toBe("Turret");
  expect(first("rps")).toBe("RPM and spin map");
  expect(first("roborio")).toBe("Systemcore");
  expect(first("254")).toBe("Past games and best robots");
  expect(searchPages("shooter").length).toBeGreaterThan(5);
});
test("every word has to match, and nonsense finds nothing", () => {
  expect(searchPages("turret zebra")).toEqual([]);
  expect(searchPages("").length).toBeGreaterThan(40);
});
