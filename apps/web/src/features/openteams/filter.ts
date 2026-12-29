import type { LinkKind, OpenTeam, OpenThread, Ri3dGroup } from "@frckickoff/shared";

export interface Filters {
  text: string;
  michigan: boolean;
  kinds: LinkKind[];
}

const threadHas = (threads: Array<OpenThread | null>, kinds: LinkKind[]): boolean =>
  kinds.every((k) => threads.some((t) => t !== null && (t.links.some((l) => l.kind === k) || (k === "photos" && t.hasPictures))));

/** Every word has to appear somewhere; a number matches the start of a team number. */
function textMatches(text: string, hay: string, numbers: number[]): boolean {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => (/^\d+$/.test(w) ? numbers.some((n) => String(n).startsWith(w)) : hay.toLowerCase().includes(w)));
}

export function filterTeams(teams: OpenTeam[], f: Filters): OpenTeam[] {
  return teams.filter(
    (t) =>
      (!f.michigan || t.teams.some((x) => x.michigan)) &&
      threadHas([t.thread], f.kinds) &&
      textMatches(f.text, [t.thread.title, ...t.teams.map((x) => `${x.name} ${x.place}`)].join(" "), t.teams.map((x) => x.number)),
  );
}

export function filterGroups(groups: Ri3dGroup[], f: Filters): Ri3dGroup[] {
  return groups.filter((g) => (!f.michigan || g.michigan) && threadHas([g.thread, g.lastThread], f.kinds) && textMatches(f.text, `${g.name} ${g.place} ${g.thread?.title ?? ""}`, []));
}

export const groupStatusText = (g: Ri3dGroup): string => (g.status === "announced" ? "no forum thread yet" : "");

export function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (minutes < 60) return minutes <= 1 ? "just now" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return `${Math.round(days / 30.4)} months ago`;
}
