import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "../config/env";

/** Wrong codes allowed per IP in a window before it is told to wait. */
export const MAX_WRONG_CODES = 10;
export const WRONG_CODE_WINDOW_MS = 10 * 60 * 1000;

const wrong = new Map<string, { count: number; resetAt: number }>();

export const teamCodeRequired = (): boolean => env.TEAM_EDIT_CODE !== undefined;

const digest = (s: string): Buffer => createHash("sha256").update(s).digest();

export interface Denied {
  status: 401 | 403 | 429;
  message: string;
}

/** Test hook: forget all failed attempts. */
export function resetWrongCodes(): void {
  wrong.clear();
}

/**
 * Checks the code a visitor sent in the x-team-code header against TEAM_EDIT_CODE.
 * Returns null when allowed (or when no code is configured), else why not.
 * The code is compared in constant time and is never logged or put in a URL.
 */
export function checkTeamCode(sent: string | null, ip: string, now: number = Date.now()): Denied | null {
  const expected = env.TEAM_EDIT_CODE;
  if (expected === undefined) return null;

  const entry = wrong.get(ip);
  if (entry && entry.resetAt > now && entry.count >= MAX_WRONG_CODES) {
    return { status: 429, message: "Too many wrong codes. Wait a few minutes and try again." };
  }
  if (sent === null || sent === "") return { status: 401, message: "Type the team code to change photos." };
  // Hash both sides so the compare always sees equal-length input.
  if (timingSafeEqual(digest(sent), digest(expected))) return null;

  const fresh = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + WRONG_CODE_WINDOW_MS };
  fresh.count += 1;
  wrong.set(ip, fresh);
  return { status: 403, message: "That team code is not right." };
}
