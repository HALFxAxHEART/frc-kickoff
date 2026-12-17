import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";

/** Total bytes of the files under `dir` (symlinks are counted as themselves, never followed). A missing folder is 0. */
export async function dirSizeBytes(dir: string): Promise<number> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return 0;
    throw err;
  }
  let total = 0;
  for (const e of entries) {
    const path = join(dir, e.name);
    if (e.isDirectory()) total += await dirSizeBytes(path);
    else {
      try {
        total += (await lstat(path)).size;
      } catch (err) {
        // The file vanished while we were counting (a job being deleted): it no longer takes space.
        if (!(err instanceof Error && "code" in err && err.code === "ENOENT")) throw err;
      }
    }
  }
  return total;
}
