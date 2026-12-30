import { describe, expect, test } from "bun:test";
import { crawl as realCrawl, readThread, type CrawlOptions, type GetJson, type TeamNames } from "./forum";
import type { OpenTeamsData } from "@frckickoff/shared";

/** Never touches the network: no GitHub, no YouTube. */
const crawl = (get: GetJson, old: OpenTeamsData | null, n: TeamNames, o: CrawlOptions = {}) => realCrawl(get, old, n, { getTitle: async () => null, repos: async () => [], ...o });

const names: TeamNames = { "5090": ["TorqueNados", "Trenton", "Michigan", "USA"], "4322": ["Clockwork", "Orange", "California", "USA"] };
const topic = (id: number, title: string, over: object = {}) => ({ id, title, slug: `t-${id}`, posts_count: 3, created_at: "2026-12-01T00:00:00Z", last_posted_at: "2026-12-20T00:00:00Z", category_id: 89, ...over });
const thread = (id: number, title: string, over: object = {}) => ({
  ...topic(id, title),
  user_id: 1,
  post_stream: {
    stream: [1, 2],
    posts: [
      { id: 1, user_id: 1, cooked: '<p>hi <img src="https://x/uploads/a.jpg"></p>', link_counts: [{ url: "https://cad.onshape.com/documents/363f51f69b0f6094e6657347/w/x", title: "Onshape", clicks: 5 }] },
      { id: 2, user_id: 3, cooked: "", link_counts: [{ url: "https://github.com/stranger/thing", clicks: 90 }] },
    ],
  },
  ...over,
});

/** A pretend forum. Records what was asked for. */
function forum(oa: object[], ri3d: object[], search: object[], threads: Record<number, object>): { get: GetJson; asked: string[] } {
  const asked: string[] = [];
  const get: GetJson = async (url) => {
    asked.push(url);
    if (url.includes("/open-alliance/")) return { topic_list: { topics: url.endsWith("page=0") ? oa : [] } };
    if (url.includes("robot-in-3-days")) return { topic_list: { topics: ri3d } };
    if (url.includes("/search.json")) return { topics: search };
    const id = Number(/\/t\/(\d+)\.json/.exec(url)?.[1]);
    const t = threads[id];
    if (!t) throw new Error("404");
    return t;
  };
  return { get, asked };
}

describe("reading a thread", () => {
  test("keeps links from the starter and regular posters, not from one-off repliers", async () => {
    const long = thread(7, "FRC 5090 2027 Build Thread");
    long.post_stream.stream = [1, 2, 3, 4, 5];
    const later = [3, 4, 5].map((id) => ({ id, user_id: 2, cooked: "", link_counts: id === 5 ? [{ url: "https://github.com/teammate/robot", clicks: 0 }] : [] }));
    const asked: string[] = [];
    const t = await readThread(async (url) => {
      asked.push(url);
      return url.includes("/posts.json") ? { post_stream: { posts: later } } : long;
    }, 7);
    expect(asked[1]).toEndWith("/t/7/posts.json?post_ids[]=3&post_ids[]=4&post_ids[]=5");
    expect(t.links.map((l) => l.label)).toEqual(["Onshape document", "teammate/robot"]);
    expect(t.hasPictures).toBe(true);
    expect(t.url).toBe("https://www.chiefdelphi.com/t/t-7/7");
  });

  test("a link posted just now shows even when many older ones have more clicks", async () => {
    const t = thread(7, "FRC 5090 2027 Build Thread");
    const video = (i: number, clicks: number) => ({ url: `https://youtu.be/v${i}`, title: `Video ${i}`, clicks });
    t.post_stream = { stream: [1, 2], posts: [{ id: 1, user_id: 1, cooked: "", link_counts: Array.from({ length: 30 }, (_, i) => video(i, 100 + i)) }, { id: 2, user_id: 1, cooked: "", link_counts: [video(99, 0)] }] };
    const labels = (await readThread(async () => t, 7)).links.map((l) => l.label);
    expect(labels).toHaveLength(5);
    expect(labels.slice(0, 2)).toEqual(["Video 99", "Video 29"]);
  });
});

describe("crawl", () => {
  test("finds teams in the section and by title search, once each, and skips FTC and chatter", async () => {
    const f = forum(
      [topic(1, "FRC 5090 | 2027 Build Thread"), topic(2, "FRC Bumper Mounting Recommendations")],
      [topic(5, "Ri3D at LSSU 2027 Build Thread"), topic(6, "Ri3D at UF – Looking to Borrow or Purchase a SystemCore"), topic(8, "Brand New Ri3D 2027")],
      [topic(1, "FRC 5090 | 2027 Build Thread"), topic(3, "FRC 4322 2027 Build Thread", { category_id: 22 }), topic(4, "999 2027 Build Thread", { category_id: 90 })],
      { 1: thread(1, "FRC 5090 | 2027 Build Thread"), 3: thread(3, "FRC 4322 2027 Build Thread"), 5: thread(5, "Ri3D at LSSU 2027 Build Thread"), 8: thread(8, "Brand New Ri3D 2027") },
    );
    const d = await crawl(f.get, null, names);
    expect(d.teams.map((t) => t.teams[0]?.number).sort()).toEqual([4322, 5090]);
    expect(d.teams.find((t) => t.teams[0]?.number === 5090)?.teams[0]).toEqual({ number: 5090, name: "TorqueNados", place: "Trenton, Michigan", michigan: true });
    expect(d.ri3d.find((g) => g.key === "lssu")?.status).toBe("thread");
    expect(d.ri3d.find((g) => g.key === "uf")?.status).toBe("waiting");
    expect(d.ri3d.find((g) => g.name === "Brand New Ri3D 2027")?.status).toBe("thread");
  });

  test("an unchanged thread is not read again, a changed one is", async () => {
    const threads = { 1: thread(1, "FRC 5090 | 2027 Build Thread"), 3: thread(3, "FRC 4322 2027 Build Thread") };
    const first = await crawl(forum([topic(1, "FRC 5090 | 2027 Build Thread"), topic(3, "FRC 4322 2027 Build Thread")], [], [], threads).get, null, names);
    const again = forum([topic(1, "FRC 5090 | 2027 Build Thread"), topic(3, "FRC 4322 2027 Build Thread", { posts_count: 9 })], [], [], threads);
    await crawl(again.get, first, names);
    expect(again.asked.some((u) => u.endsWith("/t/1.json"))).toBe(false);
    expect(again.asked.some((u) => u.endsWith("/t/3.json"))).toBe(true);
  });

  test("a thread that fails to load keeps its old card", async () => {
    const list = [topic(1, "FRC 5090 | 2027 Build Thread")];
    const first = await crawl(forum(list, [], [], { 1: thread(1, "FRC 5090 | 2027 Build Thread") }).get, null, names);
    const skipped: string[] = [];
    const d = await crawl(forum([topic(1, "FRC 5090 | 2027 Build Thread", { posts_count: 8 })], [], [], {}).get, first, names, { onSkip: (w) => skipped.push(w) });
    expect(d.teams).toHaveLength(1);
    expect(skipped).toContain("thread 1");
  });

  test("last season's thread shows only while the team has no 2027 one", async () => {
    const old = topic(9, "FRC 5090 2026 Build Thread", { created_at: "2026-01-05T00:00:00Z", posts_count: 50 });
    const threads = { 9: thread(9, "FRC 5090 2026 Build Thread"), 1: thread(1, "FRC 5090 | 2027 Build Thread") };
    expect((await crawl(forum([old], [], [], threads).get, null, names)).teams.map((t) => t.season)).toEqual(["last"]);
    expect((await crawl(forum([old, topic(1, "FRC 5090 | 2027 Build Thread")], [], [], threads).get, null, names)).teams.map((t) => t.season)).toEqual(["2027"]);
  });

  test("a 2027 repository on the team's GitHub is added, and stays when GitHub is down", async () => {
    const own = thread(1, "FRC 5090 | 2027 Build Thread");
    own.post_stream.posts[0]!.link_counts = [{ url: "https://github.com/TorqueNados/old-robot", clicks: 1 }];
    const f = () => forum([topic(1, "FRC 5090 | 2027 Build Thread")], [topic(5, "Ri3D at LSSU 2027 Build Thread")], [], { 1: own, 509400: { ...thread(509400, "Ri3D @ Purdue 2026 Thread"), post_stream: { stream: [1], posts: [{ id: 1, user_id: 1, cooked: "", link_counts: [{ url: "https://github.com/Ri3DPurdue/Robot_2026", clicks: 1 }] }] } } }).get;
    const asked: string[][] = [];
    const d = await crawl(f(), null, names, {
      repos: async (a) => {
        asked.push(a);
        return [{ fullName: "TorqueNados/2027-robot", url: "https://github.com/TorqueNados/2027-robot" }, { fullName: "Ri3DPurdue/Robot_2027", url: "https://github.com/Ri3DPurdue/Robot_2027" }];
      },
    });
    expect(asked).toEqual([["TorqueNados", "Ri3DPurdue"]]);
    expect(d.teams[0]?.repos.map((r) => r.label)).toEqual(["TorqueNados/2027-robot"]);
    expect(d.ri3d.find((g) => g.key === "purdue")?.status).toBe("repo");
    const down = await crawl(f(), d, names, { repos: async () => Promise.reject(new Error("403")) });
    expect(down.teams[0]?.repos).toHaveLength(1);
    expect(down.ri3d.find((g) => g.key === "purdue")?.status).toBe("repo");
  });
});
