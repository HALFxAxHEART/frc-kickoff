/**
 * The team's own brand font (phase 8). The 5090 wordmark is a commercial font that cannot be in git. If a mentor drops the
 * file at <CNC_DATA_DIR>/fonts/brand.ttf on the server, the "5090 brand" entry of the text tool is cut with that font instead
 * of the free lookalike. Server side only: no upload page, no download, the browser never sees the file (its preview keeps
 * the lookalike). The file is untrusted, so it is checked before use (setBrandFont does the parsing checks) and nothing here throws.
 */
import { lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { clearBrandFont, setBrandFont } from "@frckickoff/shared";

const MAX_BYTES = 4 * 1024 * 1024;

export type BrandFontStatus = { status: "absent" } | { status: "loaded"; bytes: number } | { status: "rejected"; error: string };

export function brandFontPath(root: string = process.env.CNC_DATA_DIR ?? "/data/cnc"): string {
  return join(resolve(root), "fonts", "brand.ttf");
}

let signature = "";
/** What the last call for `signature` answered, so a repeat call (same path, size and mtime) gives the same answer, rejection included. */
let lastResult: BrandFontStatus = { status: "absent" };

/** Read the file (if any) and install it; call before building text. Cheap when nothing changed (one stat). */
export function loadBrandFont(root?: string, warn: (message: string) => void = (m) => console.warn(m)): BrandFontStatus {
  const path = brandFontPath(root);
  let st;
  try {
    st = lstatSync(path);
  } catch {
    // no file is the normal case
    if (signature !== "absent") {
      clearBrandFont();
      signature = "absent";
      lastResult = { status: "absent" };
    }
    return lastResult;
  }
  const sig = `${path}:${st.size}:${st.mtimeMs}`;
  if (sig === signature) return lastResult;
  clearBrandFont();
  signature = sig;
  lastResult = loadFresh(path, st, warn);
  return lastResult;
}

function loadFresh(path: string, st: { isFile(): boolean; size: number }, warn: (message: string) => void): BrandFontStatus {
  if (!st.isFile()) {
    warn(`brand font ignored: ${path} is not a regular file`);
    return { status: "rejected", error: "not a regular file" };
  }
  if (st.size > MAX_BYTES) {
    warn(`brand font ignored: ${path} is ${st.size} bytes (limit ${MAX_BYTES})`);
    return { status: "rejected", error: "file too big" };
  }
  try {
    const bytes = readFileSync(path);
    const r = setBrandFont(bytes);
    if (!r.ok) {
      warn(`brand font ignored (the lookalike is used): ${r.error}`);
      return { status: "rejected", error: r.error };
    }
    return { status: "loaded", bytes: st.size };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    warn(`brand font could not be read (the lookalike is used): ${error}`);
    return { status: "rejected", error };
  }
}

/** Test hook: forget what was loaded. */
export function resetBrandFontForTests(): void {
  signature = "";
  lastResult = { status: "absent" };
  clearBrandFont();
}
