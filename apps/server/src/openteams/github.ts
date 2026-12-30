import { z } from "zod";

// Finds this season's repositories on GitHub's public search. No account needed: ten searches a minute are allowed,
// so many accounts go into one search and the searches are spaced out.

export interface Repo {
  fullName: string;
  url: string;
}
export type FindRepos = (accounts: string[]) => Promise<Repo[]>;

const ACCOUNTS_PER_SEARCH = 8;
const GAP_MS = 7000;
const searchSchema = z.object({
  items: z.array(z.object({ full_name: z.string(), html_url: z.url({ protocol: /^https$/ }), size: z.number(), pushed_at: z.string() })),
});

/** 2027 repositories with something in them, most recently worked on first. Throws when GitHub does not answer. */
export const findRepos: FindRepos = async (accounts) => {
  const found: Array<Repo & { pushedAt: string }> = [];
  for (let i = 0; i < accounts.length; i += ACCOUNTS_PER_SEARCH) {
    if (i > 0) await Bun.sleep(GAP_MS);
    const q = ["2027 in:name", ...accounts.slice(i, i + ACCOUNTS_PER_SEARCH).map((a) => `user:${a}`)].join(" ");
    const res = await fetch(`https://api.github.com/search/repositories?per_page=100&q=${encodeURIComponent(q)}`, {
      headers: { accept: "application/vnd.github+json", "user-agent": "frc-kickoff-resources" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    for (const r of searchSchema.parse(await res.json()).items) if (r.size > 0) found.push({ fullName: r.full_name, url: r.html_url, pushedAt: r.pushed_at });
  }
  return found.sort((a, b) => b.pushedAt.localeCompare(a.pushedAt)).map(({ fullName, url }) => ({ fullName, url }));
};
