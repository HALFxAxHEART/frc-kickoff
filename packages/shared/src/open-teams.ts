// Open Alliance and Robot in 3 Days (Ri3D) teams: what the /open-teams page shows, and the rules that turn forum
// threads into cards. Pure functions only; the server does the fetching (apps/server/src/openteams).

export const LINK_KINDS = ["cad", "code", "video", "photos", "docs"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];

export interface OpenLink {
  kind: LinkKind;
  url: string;
  label: string;
}

export interface OpenThread {
  id: number;
  url: string;
  title: string;
  startedAt: string;
  lastPostAt: string;
  posts: number;
  /** The posts themselves have pictures in them. */
  hasPictures: boolean;
  links: OpenLink[];
}

export interface TeamInfo {
  number: number;
  name: string;
  place: string;
  michigan: boolean;
}

export interface OpenTeam {
  key: string;
  teams: TeamInfo[];
  thread: OpenThread;
  /** "last" = a team with no 2027 thread yet whose thread from last season is still being posted in. */
  season: "2027" | "last";
  /** 2027 repositories on the team's GitHub account that the thread does not link. */
  repos: OpenLink[];
}

/** "repo" = no 2027 thread, but a 2027 code repository on the group's GitHub. */
export type Ri3dStatus = "thread" | "repo" | "waiting";

export interface Ri3dGroup {
  key: string;
  name: string;
  place: string;
  michigan: boolean;
  status: Ri3dStatus;
  thread: OpenThread | null;
  lastThread: OpenThread | null;
  repos: OpenLink[];
}

/** Goes up when threads are read differently, so a saved list made the old way is read again from scratch. */
export const READ_RULES = 3;

export interface OpenTeamsData {
  rules: number;
  /** When the forum was last read without errors (ISO). */
  checkedAt: string;
  teams: OpenTeam[];
  ri3d: Ri3dGroup[];
}

/** The start of a season's worth of threads: anything newer counts as 2027. */
export const SEASON_START = "2026-05-01";

/** Team numbers in a thread title. Years, "26-27" and "in 3 days" are not team numbers. */
export function teamNumbers(title: string): number[] {
  const cleaned = title
    .replace(/\b20\d\d\s*[-–/]\s*(?:20)?\d\d\b/g, " ")
    .replace(/\b\d\d\s*[-–/]\s*\d\d\b/g, " ")
    .replace(/\b20(?:1\d|2[0-9])\b/g, " ")
    .replace(/\b\d+\s*(?:days?|hours?|h)\b/gi, " ");
  const found = [...cleaned.matchAll(/(?<![\d.])(\d{2,5})(?![\d.]|\w*%)/g)].map((m) => Number(m[1]));
  return [...new Set(found)].filter((n) => n >= 10 && n <= 12999).slice(0, 3);
}

/** Is this thread title a team's build thread for the 2027 season? */
export function isBuildThread(title: string): boolean {
  if (/\bFTC\b|biobuzz/i.test(title)) return false;
  if (/^\s*\[|looking for|recommendations?|how to|interesting 2027/i.test(title)) return false;
  return /build|blog|open[ -]?(?:alliance|source)|off-?season/i.test(title);
}

export const isSeasonTitle = (title: string): boolean => /\b2027\b|\b26\s*[-–/]\s*27\b/.test(title);

export function isRi3dThread(title: string): boolean {
  if (/looking (?:for|to)|startup help|showcase|playlist|sponsorship|save the date|needs your help/i.test(title)) return false;
  return /\bri\s?3\s?d|\bri3d|robots? in 3|kitbot in 3|\bki3d|in 3 days/i.test(title);
}

/** GitHub accounts of libraries and vendors: a link to them is not the team's own code. */
const LIBRARY_OWNERS = new Set(
  ["wpilibsuite", "mechanical-advantage", "mjansen4857", "crosstheroadelec", "photonvision", "sleipnirgroup", "revrobotics", "broncbotz3481", "yet-another-software-suite", "limelightvision", "frc-web-components", "gold872", "questnav", "thebluealliance", "tervay", "shenzhen-robotics-alliance", "orgs", "topics", "features", "sponsors", "about"],
);

const onHost = (host: string, name: string): boolean => host === name || host.endsWith(`.${name}`);

/** What a link is, and an id that is the same for two links to the same thing. null = not something to list. */
export function classifyLink(raw: string): { kind: LinkKind; id: string; url: string } | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null; // not a web address
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  const url = u.toString();
  if (onHost(host, "onshape.com")) {
    const doc = /\/documents\/([0-9a-f]{24})/.exec(u.pathname)?.[1];
    return doc ? { kind: "cad", id: `onshape:${doc}`, url } : null;
  }
  if (onHost(host, "grabcad.com")) return parts.length > 1 ? { kind: "cad", id: `${host}${u.pathname}`, url } : null;
  if (host === "a360.co" || onHost(host, "autodesk360.com") || /^(?:\d{4})?cad\./.test(host)) return { kind: "cad", id: `${host}${u.pathname}`, url };
  if (onHost(host, "github.com") || onHost(host, "gitlab.com")) {
    const owner = parts[0]?.toLowerCase();
    if (!owner || LIBRARY_OWNERS.has(owner)) return null;
    return { kind: "code", id: `${host}/${owner}/${parts[1]?.toLowerCase().replace(/\.git$/, "") ?? ""}`, url };
  }
  if (host === "youtu.be") return parts[0] ? { kind: "video", id: `yt:${parts[0]}`, url } : null;
  if (onHost(host, "youtube.com")) {
    if (parts[0]?.startsWith("@")) return { kind: "video", id: `yt:${parts[0].toLowerCase()}`, url }; // a channel, whichever of its tabs
    const id = u.searchParams.get("v") ?? u.searchParams.get("list") ?? parts.at(-1);
    return id ? { kind: "video", id: `yt:${id}`, url } : null;
  }
  if (onHost(host, "twitch.tv") || onHost(host, "vimeo.com")) return parts[0] ? { kind: "video", id: `${host}/${parts[0]}`, url } : null;
  if (onHost(host, "flickr.com") || host === "flic.kr" || host === "photos.google.com" || host === "photos.app.goo.gl" || onHost(host, "smugmug.com") || onHost(host, "instagram.com") || host.startsWith("photos.")) {
    return { kind: "photos", id: `${host}${u.pathname.replace(/\/$/, "")}`, url };
  }
  if ((host === "docs.google.com" && parts[0] !== "forms") || host === "drive.google.com" || onHost(host, "notion.site")) return { kind: "docs", id: `${host}${u.pathname.replace(/\/(?:edit|view|preview).*$/, "")}`, url };
  return null;
}

const DEFAULT_LABEL: Record<LinkKind, string> = { cad: "CAD", code: "Code", video: "Video", photos: "Photos", docs: "Document" };

export function linkLabel(kind: LinkKind, url: string, title: string | null | undefined): string {
  const u = new URL(url);
  const host = u.hostname.replace(/^www\./, "");
  const parts = u.pathname.split("/").filter(Boolean);
  if (kind === "code") return parts.slice(0, 2).join("/") || host;
  const clean = (title ?? "").replace(/\s*[-–|]\s*(?:YouTube|Google (?:Docs|Sheets|Slides|Drive|Photos)|Onshape|Twitch|GrabCAD.*)$/i, "").replace(/^\W+$/, "").trim();
  if (kind === "cad" && host.endsWith("onshape.com") && (!clean || /^onshape$/i.test(clean))) return "Onshape document";
  if (kind === "photos" && host.endsWith("instagram.com")) return parts[0] && !["p", "reel"].includes(parts[0]) ? `Instagram: ${parts[0]}` : "Instagram post";
  if (kind === "video" && !clean) return parts[0] === "shorts" ? "YouTube short" : parts[0]?.startsWith("@") ? `YouTube: ${parts[0]}` : host.includes("twitch") ? `Twitch: ${parts[0] ?? ""}` : "YouTube video";
  const label = clean && !/^(?:onshape|youtube|instagram|google)$/i.test(clean) ? clean : DEFAULT_LABEL[kind];
  return label.length > 70 ? `${label.slice(0, 67).trimEnd()}…` : label;
}

export const MAX_LINKS_PER_KIND = 5;

/** Takes turns between two lists: the newest link, the most used one, the next newest, and so on. */
export function takeTurns<T>(a: readonly T[], b: readonly T[]): T[] {
  const out: T[] = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i];
    const y = b[i];
    if (x !== undefined) out.push(x);
    if (y !== undefined) out.push(y);
  }
  return out;
}

/** Keeps the useful links once each, in the order given, a few of each kind. */
export function pickLinks(raw: ReadonlyArray<{ url: string; title?: string | null }>, maxPerKind = MAX_LINKS_PER_KIND): OpenLink[] {
  const seen = new Set<string>();
  const count = new Map<LinkKind, number>();
  const out: OpenLink[] = [];
  for (const r of raw) {
    const c = classifyLink(r.url);
    if (!c || seen.has(c.id)) continue;
    const n = count.get(c.kind) ?? 0;
    if (n >= maxPerKind) continue;
    seen.add(c.id);
    count.set(c.kind, n + 1);
    out.push({ kind: c.kind, url: c.url, label: linkLabel(c.kind, c.url, r.title) });
  }
  return numberRepeats(out.sort((a, b) => LINK_KINDS.indexOf(a.kind) - LINK_KINDS.indexOf(b.kind)));
}

/** "Onshape document" three times becomes "Onshape document 1", "2" and "3". */
export function numberRepeats(links: OpenLink[]): OpenLink[] {
  const base = (l: OpenLink): string => l.label.replace(/ #\d+$/, "");
  const total = new Map<string, number>();
  for (const l of links) total.set(`${l.kind}|${base(l)}`, (total.get(`${l.kind}|${base(l)}`) ?? 0) + 1);
  const n = new Map<string, number>();
  return links.map((l) => {
    const key = `${l.kind}|${base(l)}`;
    if ((total.get(key) ?? 0) < 2) return { ...l, label: base(l) };
    n.set(key, (n.get(key) ?? 0) + 1);
    return { ...l, label: `${base(l)} #${n.get(key)}` };
  });
}

/** A video link that still has a made-up label, so its real title is worth looking up. */
export const needsVideoTitle = (l: OpenLink): boolean => l.kind === "video" && /^YouTube (?:video|short)(?: #\d+)?$/.test(l.label);

/** GitHub accounts a card's threads link to that can be its own: an account with another team's number in it is not. */
export function ownAccounts(links: readonly OpenLink[], numbers: readonly number[]): string[] {
  const owners = links.map((l) => /^https?:\/\/(?:www\.)?github\.com\/([a-z\d-]+)/i.exec(l.url)?.[1]).filter((o) => o !== undefined);
  const unique = [...new Map(owners.map((o) => [o.toLowerCase(), o])).values()];
  return unique.filter((o) => (o.match(/\d{2,5}/g) ?? []).every((n) => numbers.includes(Number(n)) || /r[i1]3d/i.test(o)));
}

/** A university club's account holds other projects too, so there the account or the repository has to say Ri3D. */
export const isRi3dRepo = (fullName: string): boolean => /r[i1]3d|robot[-_ ]?in[-_ ]?3/i.test(fullName);

/** Ri3D groups we know about. `match` finds their new thread by title; `lastThread` is their 2026 build thread. */
export interface Ri3dSeed {
  key: string;
  name: string;
  place: string;
  michigan?: boolean;
  match: RegExp;
  lastThread?: number;
}
