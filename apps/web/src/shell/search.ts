import { NAV_GROUPS, type NavGroup, type NavItem } from "../nav";

export interface Found {
  item: NavItem;
  group: string;
}

const clean = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Every typed word must appear somewhere. Matches in the name come before matches in the description. */
export function searchPages(query: string, groups: NavGroup[] = NAV_GROUPS): Found[] {
  const all = groups.flatMap((g) => g.items.map((item) => ({ item, group: g.label })));
  const words = clean(query).split(" ").filter(Boolean);
  if (words.length === 0) return all;
  const scored = all.flatMap((f) => {
    const label = clean(f.item.label);
    const rest = clean(`${f.item.words ?? ""} ${f.item.desc} ${f.group}`);
    let score = 0;
    for (const w of words) {
      if (label.startsWith(w)) score += 4;
      else if (label.includes(w)) score += 3;
      else if (rest.includes(w)) score += 1;
      else return [];
    }
    return [{ ...f, score }];
  });
  return scored.sort((a, b) => b.score - a.score).map(({ item, group }) => ({ item, group }));
}
