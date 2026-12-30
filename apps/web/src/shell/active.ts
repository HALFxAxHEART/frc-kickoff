import { activeLab } from "../labs";
import { NAV_GROUPS, itemPath, type NavItem } from "../nav";

interface Where {
  pathname: string;
  hash: string;
  search?: string;
}

const trimSlash = (p: string): string => p.replace(/\/+$/, "") || "/";
const hashOf = (to: string): string => (to.includes("#") ? to.slice(to.indexOf("#")) : "");

/**
 * Is this nav entry the page the visitor is on? An entry with a #section only matches that section.
 * A plain entry gives way to a sibling entry for the same page whose #section is the one in the address.
 */
export function isItemActive(item: NavItem, loc: Where, groups = NAV_GROUPS): boolean {
  if (item.external) return false;
  // Several labs share one page and differ by ?tab= or ?tool=.
  if (item.to.includes("?")) return activeLab(loc)?.tool.to === item.to;
  const path = itemPath(item);
  const here = trimSlash(loc.pathname);
  const target = trimSlash(path);
  const samePath = item.end ? here === target : here === target || here.startsWith(target + "/");
  if (!samePath) return false;
  const itemHash = hashOf(item.to);
  if (itemHash) return loc.hash === itemHash;
  const siblingWins = groups
    .flatMap((g) => g.items)
    .some((other) => other !== item && itemPath(other) === path && hashOf(other.to) !== "" && hashOf(other.to) === loc.hash);
  return !siblingWins;
}
