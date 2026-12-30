// Makes the built-in list (seed.json) the site starts with. Run: bun apps/server/src/openteams/build-seed.ts
import type { OpenTeamsData } from "@frckickoff/shared";
import { crawl, politeGet, type TeamNames } from "./forum";
import teamNames from "./team-names.json";

const out = `${import.meta.dir}/seed.json`;
const old = (await Bun.file(out).exists()) ? ((await Bun.file(out).json()) as OpenTeamsData) : null;
const next = await crawl(politeGet(), old, teamNames as unknown as TeamNames, { onSkip: (what, err) => console.warn("skipped", what, String(err)) });
await Bun.write(out, `${JSON.stringify(next, null, 1)}\n`);
console.log(`${next.teams.length} teams, ${next.ri3d.length} Ri3D groups`);
