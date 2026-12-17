import { mkdir, statfs } from "node:fs/promises";

/** Percent of the volume holding `dir` that is used (0-100). Creates the folder if it is missing. */
export async function diskUsedPct(dir: string): Promise<number> {
  await mkdir(dir, { recursive: true });
  const s = await statfs(dir);
  if (s.blocks === 0) return 0;
  return Math.round(((s.blocks - s.bavail) / s.blocks) * 1000) / 10;
}
