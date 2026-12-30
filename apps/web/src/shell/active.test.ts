import { describe, expect, test } from "bun:test";
import type { NavGroup, NavItem } from "../nav";
import { isItemActive } from "./active";

const item = (to: string, extra: Partial<NavItem> = {}): NavItem => ({ to, label: to, desc: "", icon: "gear", ...extra });
const home = item("/", { end: true });
const playbook = item("/playbook");
const objective = item("/playbook#objective-table");
const cnc = item("/cnc");
const hub = item("https://example.org/hub", { external: true });
const groups: NavGroup[] = [{ key: "g", label: "G", items: [home, playbook, objective, cnc, hub] }];
const at = (pathname: string, hash = "") => ({ pathname, hash });

describe("isItemActive", () => {
  test("Home matches only the exact path", () => {
    expect(isItemActive(home, at("/"), groups)).toBe(true);
    expect(isItemActive(home, at("/game"), groups)).toBe(false);
  });
  test("a page matches itself and its sub-pages, not others", () => {
    expect(isItemActive(cnc, at("/cnc"), groups)).toBe(true);
    expect(isItemActive(cnc, at("/cnc/tube"), groups)).toBe(true);
    expect(isItemActive(cnc, at("/cnc/job/5"), groups)).toBe(true);
    expect(isItemActive(cnc, at("/cncx"), groups)).toBe(false);
  });
  test("a trailing slash does not matter", () => {
    expect(isItemActive(cnc, at("/cnc/"), groups)).toBe(true);
  });
  test("playbook vs its objective-table section", () => {
    expect(isItemActive(playbook, at("/playbook"), groups)).toBe(true);
    expect(isItemActive(objective, at("/playbook"), groups)).toBe(false);
    expect(isItemActive(playbook, at("/playbook", "#objective-table"), groups)).toBe(false);
    expect(isItemActive(objective, at("/playbook", "#objective-table"), groups)).toBe(true);
    // some other section hash: the plain Playbook entry stays active
    expect(isItemActive(playbook, at("/playbook", "#scouting"), groups)).toBe(true);
  });
  test("labs on one page are told apart by the address", () => {
    const linear = item("/simulate?tool=linear");
    expect(isItemActive(linear, { pathname: "/simulate", hash: "", search: "?tool=linear" }, groups)).toBe(true);
    expect(isItemActive(linear, { pathname: "/simulate", hash: "", search: "?tool=arm" }, groups)).toBe(false);
  });
  test("external links are never the current page", () => {
    expect(isItemActive(hub, at("/hub"), groups)).toBe(false);
  });
});
