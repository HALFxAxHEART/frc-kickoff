import { z } from "zod";
import { READ_RULES, SEASON_START, isBuildThread, isRi3dRepo, isRi3dThread, isSeasonTitle, linkLabel, needsVideoTitle, numberRepeats, ownAccounts, pickLinks, takeTurns, teamNumbers, type OpenLink, type OpenTeam, type OpenTeamsData, type OpenThread, type Ri3dGroup, type TeamInfo } from "@frckickoff/shared";
import { findRepos, type FindRepos } from "./github";
import { RI3D_GROUPS } from "./groups";

// Reads the public Chief Delphi forum (Discourse JSON). One request at a time, about one a second; a thread is only
// read again when somebody has posted in it since last time.

const FORUM = "https://www.chiefdelphi.com";
const OPEN_ALLIANCE = `${FORUM}/c/first/open-alliance/89.json`;
const RI3D = `${FORUM}/c/other/robot-in-3-days-ri3d/79.json`;
const FTC_CATEGORIES = new Set([60, 90]); // FTC, FTC Open Alliance

const topicSchema = z.object({
  id: z.number(),
  title: z.string(),
  slug: z.string(),
  posts_count: z.number(),
  created_at: z.string(),
  last_posted_at: z.string().nullish(),
  category_id: z.number().nullish(),
});
type Topic = z.infer<typeof topicSchema>;
const listSchema = z.object({ topic_list: z.object({ topics: z.array(topicSchema) }) });
const searchSchema = z.object({ topics: z.array(topicSchema).default([]) });
const postSchema = z.object({
  id: z.number(),
  user_id: z.number().nullish(),
  cooked: z.string(),
  link_counts: z.array(z.object({ url: z.string(), title: z.string().nullish(), internal: z.boolean().default(false), reflection: z.boolean().default(false), clicks: z.number().default(0) })).default([]),
});
type Post = z.infer<typeof postSchema>;
const postsSchema = z.object({ post_stream: z.object({ posts: z.array(postSchema) }) });
const threadSchema = z.object({
  id: z.number(),
  title: z.string(),
  slug: z.string(),
  posts_count: z.number(),
  created_at: z.string(),
  last_posted_at: z.string().nullish(),
  user_id: z.number().nullish(),
  post_stream: z.object({ posts: z.array(postSchema), stream: z.array(z.number()).default([]) }),
});

/** Fetches one forum address as JSON. Injected so the tests never touch the network. */
export type GetJson = (url: string) => Promise<unknown>;

export function politeGet(gapMs = 1000): GetJson {
  let next = 0;
  return async (url) => {
    const wait = next - Date.now();
    if (wait > 0) await Bun.sleep(wait);
    next = Date.now() + gapMs;
    const res = await fetch(url, { headers: { accept: "application/json", "user-agent": "Mozilla/5.0 (compatible; frc-kickoff-resources/1.0)" }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`forum answered ${res.status} for ${url}`);
    return res.json();
  };
}

const threadUrl = (t: { id: number; slug: string }): string => `${FORUM}/t/${t.slug}/${t.id}`;

/** The first page of a thread has 20 posts. This many of the latest ones are read on top of that. */
const MAX_LATER_POSTS = 400;
const POSTS_PER_REQUEST = 50;

/**
 * Reads a whole thread. The forum's own summary only gives the 50 most clicked links, which would miss a CAD link
 * posted an hour ago, so the links are taken from the posts themselves.
 */
export async function readThread(get: GetJson, id: number): Promise<OpenThread> {
  const t = threadSchema.parse(await get(`${FORUM}/t/${id}.json`));
  const posts: Post[] = [...t.post_stream.posts];
  const have = new Set(posts.map((p) => p.id));
  const later = t.post_stream.stream.filter((x) => !have.has(x)).slice(-MAX_LATER_POSTS);
  for (let i = 0; i < later.length; i += POSTS_PER_REQUEST) {
    const ids = later.slice(i, i + POSTS_PER_REQUEST).map((x) => `post_ids[]=${x}`).join("&");
    posts.push(...postsSchema.parse(await get(`${FORUM}/t/${id}/posts.json?${ids}`)).post_stream.posts);
  }
  // The person who started the thread, plus people who keep posting in it (team mates). One-off repliers are left out.
  const starter = t.user_id ?? posts[0]?.user_id ?? null;
  const count = new Map<number, number>();
  for (const p of posts) if (p.user_id != null) count.set(p.user_id, (count.get(p.user_id) ?? 0) + 1);
  const own = posts.filter((p) => p.user_id != null && (p.user_id === starter || (count.get(p.user_id) ?? 0) >= 3));
  const links = own.flatMap((p) => p.link_counts.filter((l) => !l.internal && !l.reflection));
  const newest = pickLinks([...links].reverse(), Infinity);
  const mostUsed = pickLinks([...links].sort((a, b) => b.clicks - a.clicks), Infinity);
  const titles = new Map(links.map((l) => [l.url, l.title]));
  return {
    id: t.id,
    url: threadUrl(t),
    title: t.title,
    startedAt: t.created_at,
    lastPostAt: t.last_posted_at ?? t.created_at,
    posts: t.posts_count,
    hasPictures: own.some((p) => /<img[^>]+uploads\//.test(p.cooked)),
    links: pickLinks(takeTurns(newest, mostUsed).map((l) => ({ url: l.url, title: titles.get(l.url) }))),
  };
}

const oembedSchema = z.object({ title: z.string().min(1) });

/** The real title of a YouTube video. null when YouTube has none to give (deleted, private, or not answering). */
export async function videoTitle(url: string): Promise<string | null> {
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(8000) });
    return res.ok ? oembedSchema.parse(await res.json()).title : null;
  } catch {
    return null; // only a label: "YouTube video" is shown instead
  }
}
export type GetTitle = (url: string) => Promise<string | null>;

async function withVideoTitles(t: OpenThread, getTitle: GetTitle): Promise<OpenThread> {
  const links = await Promise.all(t.links.map(async (l) => {
    const title = needsVideoTitle(l) ? await getTitle(l.url) : null;
    return title ? { ...l, label: linkLabel("video", l.url, title) } : l;
  }));
  return { ...t, links: numberRepeats(links) };
}

export type TeamNames = Record<string, readonly [name: string, city: string, state: string, country: string]>;

export function teamInfo(n: number, names: TeamNames): TeamInfo {
  const row = names[String(n)];
  if (!row) return { number: n, name: "", place: "", michigan: false };
  const [name, city, state, country] = row;
  return { number: n, name, place: [city, state, country === "USA" ? "" : country].filter(Boolean).join(", "), michigan: state === "Michigan" };
}

const LAST_SEASON_FROM = "2025-08-01";
const LAST_SEASON_ACTIVE = "2026-10-01";

export interface CrawlOptions {
  onSkip?: (what: string, err: unknown) => void;
  getTitle?: GetTitle;
  repos?: FindRepos;
}

/** Reads the forum. `old` is the previous result: unchanged threads are taken from it instead of being read again. */
export async function crawl(get: GetJson, old: OpenTeamsData | null, names: TeamNames, { onSkip = () => undefined, getTitle = videoTitle, repos = findRepos }: CrawlOptions = {}): Promise<OpenTeamsData> {
  const known = new Map<number, OpenThread>();
  const usable = old?.rules === READ_RULES ? old : null;
  for (const t of usable?.teams ?? []) known.set(t.thread.id, t.thread);
  for (const g of usable?.ri3d ?? []) for (const t of [g.thread, g.lastThread]) if (t) known.set(t.id, t);

  const topics = new Map<number, Topic>();
  for (const page of [0, 1, 2]) for (const t of listSchema.parse(await get(`${OPEN_ALLIANCE}?page=${page}`)).topic_list.topics) topics.set(t.id, t);
  // Many teams post their build thread outside the Open Alliance section, so look for it by title too.
  for (const q of ["2027 build thread", "2027 build blog", "2027 open alliance"]) {
    const found = searchSchema.parse(await get(`${FORUM}/search.json?q=${encodeURIComponent(`${q} in:title after:${SEASON_START}`)}`));
    for (const t of found.topics) if (isSeasonTitle(t.title) && !FTC_CATEGORIES.has(t.category_id ?? 0)) topics.set(t.id, t);
  }

  const read = async (t: { id: number; last_posted_at?: string | null; posts_count?: number }): Promise<OpenThread | null> => {
    const have = known.get(t.id);
    if (have && (t.posts_count === undefined || (have.posts === t.posts_count && have.lastPostAt === (t.last_posted_at ?? have.lastPostAt)))) return have;
    try {
      return await withVideoTitles(await readThread(get, t.id), getTitle);
    } catch (err) {
      onSkip(`thread ${t.id}`, err);
      return have ?? null; // one bad thread must not lose the rest
    }
  };

  const candidates = [...topics.values()].filter((t) => isBuildThread(t.title) && teamNumbers(t.title).length > 0 && !isRi3dOnly(t.title));
  const current = candidates.filter((t) => t.created_at >= SEASON_START);
  const taken = new Set(current.flatMap((t) => teamNumbers(t.title)));
  const last = candidates.filter((t) => t.created_at < SEASON_START && t.created_at >= LAST_SEASON_FROM && (t.last_posted_at ?? "") >= LAST_SEASON_ACTIVE && t.posts_count >= 10 && !teamNumbers(t.title).some((n) => taken.has(n)));
  const teams: OpenTeam[] = [];
  for (const [list, season] of [[current, "2027"], [last, "last"]] as const) {
    for (const t of list) {
      const thread = await read(t);
      if (thread) teams.push({ key: `t${t.id}`, teams: teamNumbers(t.title).map((n) => teamInfo(n, names)), thread, season, repos: [] });
    }
  }
  teams.sort((a, b) => b.thread.lastPostAt.localeCompare(a.thread.lastPostAt));

  const ri3dTopics = listSchema.parse(await get(`${RI3D}?order=created`)).topic_list.topics.filter((t) => t.created_at >= SEASON_START && isRi3dThread(t.title));
  const claimed = new Set<number>();
  const ri3d: Ri3dGroup[] = [];
  for (const g of RI3D_GROUPS) {
    const topic = ri3dTopics.find((t) => !claimed.has(t.id) && g.match.test(t.title));
    if (topic) claimed.add(topic.id);
    const thread = topic ? await read(topic) : null;
    const lastThread = g.lastThread ? await read({ id: g.lastThread }) : null;
    ri3d.push({ key: g.key, name: g.name, place: g.place, michigan: g.michigan ?? false, status: thread ? "thread" : "waiting", thread, lastThread, repos: [] });
  }
  for (const t of ri3dTopics) {
    if (claimed.has(t.id)) continue;
    const thread = await read(t);
    if (thread) ri3d.push({ key: `t${t.id}`, name: t.title, place: "", michigan: false, status: "thread", thread, lastThread: null, repos: [] });
  }
  await addRepos(teams, ri3d, usable, repos, onSkip);
  return { rules: READ_RULES, checkedAt: new Date().toISOString(), teams, ri3d };
}

/** Looks on the GitHub accounts the threads link to for 2027 repositories nobody has posted yet. */
async function addRepos(teams: OpenTeam[], ri3d: Ri3dGroup[], old: OpenTeamsData | null, find: FindRepos, onSkip: NonNullable<CrawlOptions["onSkip"]>): Promise<void> {
  const cards = [
    ...teams.map((card) => ({ card, linked: card.thread.links, accounts: ownAccounts(card.thread.links, card.teams.map((x) => x.number)), group: false })),
    ...ri3d.map((card) => ({ card, linked: card.thread?.links ?? [], accounts: ownAccounts([...(card.thread?.links ?? []), ...(card.lastThread?.links ?? [])], []), group: true })),
  ];
  let found: Awaited<ReturnType<FindRepos>>;
  try {
    found = await find([...new Set(cards.flatMap((c) => c.accounts))]);
  } catch (err) {
    onSkip("GitHub search", err);
    const before = new Map([...(old?.teams ?? []), ...(old?.ri3d ?? [])].map((c) => [c.key, c.repos]));
    for (const { card } of cards) card.repos = before.get(card.key) ?? [];
    markRepoOnly(ri3d);
    return;
  }
  for (const { card, linked, accounts, group } of cards) {
    const mine = new Set(accounts.map((a) => a.toLowerCase()));
    const known = new Set(linked.map((l) => l.label.toLowerCase()));
    card.repos = found
      .filter((r) => mine.has((r.fullName.split("/")[0] ?? "").toLowerCase()) && !known.has(r.fullName.toLowerCase()) && (!group || isRi3dRepo(r.fullName)))
      .slice(0, 5)
      .map((r): OpenLink => ({ kind: "code", url: r.url, label: r.fullName }));
  }
  markRepoOnly(ri3d);
}

function markRepoOnly(ri3d: Ri3dGroup[]): void {
  for (const g of ri3d) if (g.status === "waiting" && g.repos.length > 0) g.status = "repo";
}

/** "Robot in 3 days" threads belong on the Ri3D list, unless a team number says it is a team's build thread. */
const isRi3dOnly = (title: string): boolean => isRi3dThread(title) && teamNumbers(title).length === 0;
