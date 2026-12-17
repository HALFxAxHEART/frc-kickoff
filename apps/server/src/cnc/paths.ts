import { join, resolve, sep } from "node:path";
import { env } from "../config/env";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isJobId(value: string): boolean {
  return UUID_RE.test(value);
}

/** Server-chosen file names inside a job folder. */
export const FIXED_FILES = {
  input: "input.step",
  report: "report.json",
  iso: "iso.png",
  top: "top.png",
  spec: "spec.pdf",
  /** phase 6: the request for the worker (generated jobs), the copy of the source plate it cuts, and the DXF it makes */
  build: "build.json",
  base: "base.step",
  dxf: "lightened.dxf",
} as const;

/** Program file names come from the CAM; accept only a plain name ending in .ngc. */
const PROGRAM_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}\.ngc$/;
export function isSafeProgramName(name: string): boolean {
  return PROGRAM_NAME_RE.test(name);
}

export function dataRoot(): string {
  return resolve(env.CNC_DATA_DIR);
}

/** Folder for one job. Throws for anything that is not a UUID, so a path can never escape the data dir. */
export function jobDir(id: string, root: string = dataRoot()): string {
  if (!isJobId(id)) throw new Error("Invalid job id");
  const jobsRoot = join(root, "jobs");
  const dir = join(jobsRoot, id.toLowerCase());
  if (!dir.startsWith(jobsRoot + sep)) throw new Error("Invalid job path");
  return dir;
}

/** A path inside a job folder for a name already checked against the allow-list. */
export function jobFile(id: string, name: string, root: string = dataRoot()): string {
  const allowed =
    (Object.values(FIXED_FILES) as string[]).includes(name) || isSafeProgramName(name);
  if (!allowed) throw new Error("Invalid file name");
  return join(jobDir(id, root), name);
}

/** Display text for the DB: no path parts, no control characters, bounded length. */
export function sanitizeDisplay(raw: string, max = 120): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>"|?*]/g, "").replace(/\s+/g, " ").trim();
  return cleaned.slice(0, max);
}

/** Program/job name for G-code comments and file names: [A-Za-z0-9_-] only. */
export function sanitizeJobName(raw: string, fallback = "part"): string {
  const cleaned = raw
    .replace(/\.(step|stp)$/i, "")
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return cleaned.length > 0 ? cleaned : fallback;
}

/** A safe name for Content-Disposition. */
export function safeDownloadName(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9._-]+/g, "_");
  return cleaned.length > 0 ? cleaned : "download";
}
