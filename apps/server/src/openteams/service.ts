import { mkdir, rename } from "node:fs/promises";
import { READ_RULES, type OpenTeamsData } from "@frckickoff/shared";
import { env } from "../config/env";
import { createLogger } from "../lib/logger";
import { crawl, politeGet, type GetJson, type TeamNames } from "./forum";
import seed from "./seed.json";
import teamNames from "./team-names.json";

const logger = createLogger("open-teams");
const HOUR = 3_600_000;
const file = (): string => `${env.STRATEGY_DATA_DIR}/open-teams.json`;

/** Hourly around kickoff, when everything gets posted; every six hours the rest of the season. */
export function refreshEvery(now: Date): number {
  const day = now.toISOString().slice(0, 10);
  return day >= "2027-01-08" && day <= "2027-01-24" ? HOUR : 6 * HOUR;
}

let data: OpenTeamsData = seed as OpenTeamsData;
let running: Promise<void> | null = null;

export const openTeams = (): OpenTeamsData => data;

/** Reads the forum again. If that fails the last good list stays up and the next timer tick tries again. */
export function refresh(get: GetJson = politeGet()): Promise<void> {
  running ??= (async () => {
    try {
      const next = await crawl(get, data, teamNames as unknown as TeamNames, { onSkip: (what, err) => logger.warn(`skipped ${what}`, { error: String(err) }) });
      if (next.teams.length === 0) throw new Error("the forum answered but no build threads were found");
      data = next;
      await mkdir(env.STRATEGY_DATA_DIR, { recursive: true });
      await Bun.write(`${file()}.tmp`, JSON.stringify(next));
      await rename(`${file()}.tmp`, file());
      logger.info("list refreshed", { teams: next.teams.length, ri3d: next.ri3d.length });
    } catch (err) {
      logger.error("could not refresh the list, keeping the last one", { error: err instanceof Error ? err.message : String(err), checkedAt: data.checkedAt });
    } finally {
      running = null;
    }
  })();
  return running;
}

export async function startOpenTeams(): Promise<void> {
  const saved = Bun.file(file());
  if (await saved.exists()) {
    try {
      const old = (await saved.json()) as OpenTeamsData;
      if (old.rules === READ_RULES && old.checkedAt > data.checkedAt) data = old;
    } catch (err) {
      logger.warn("saved list is unreadable, starting from the built-in one", { error: String(err) });
    }
  }
  const tick = (): void => {
    if (Date.now() - Date.parse(data.checkedAt) >= refreshEvery(new Date())) void refresh();
  };
  tick();
  setInterval(tick, 10 * 60_000).unref();
}
