/**
 * The mentor preview lock. The code arrives in the x-preview-code header and is compared with PREVIEW_CODE.
 * It fails CLOSED: with no PREVIEW_CODE on the server nobody gets in.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { env } from "../config/env";
import { RateLimiter } from "../cnc/rate-limit";
import type { Context } from "../trpc/context";

export const MAX_WRONG_PREVIEW_CODES = 10;
export const PREVIEW_WINDOW_MS = 10 * 60 * 1000;

let wrong = new RateLimiter(MAX_WRONG_PREVIEW_CODES, PREVIEW_WINDOW_MS);

/** Test hook: forget all failed attempts (optionally with a fake clock). */
export function resetPreviewAttempts(now?: () => number): void {
  wrong = new RateLimiter(MAX_WRONG_PREVIEW_CODES, PREVIEW_WINDOW_MS, now);
}

const digest = (s: string): Buffer => createHash("sha256").update(s).digest();

export type PreviewVerdict = "ok" | "closed" | "missing" | "wrong" | "limited";

/** Checks one attempt. Only a wrong (non-empty) code counts against the limit. The code is never logged. */
export function checkPreviewCode(sent: string | null | undefined, ip: string): PreviewVerdict {
  const expected = env.PREVIEW_CODE;
  if (expected === undefined || !env.PREVIEW_PIECE) return "closed";
  if (!sent) return "missing";
  if (!wrong.peek(ip)) return "limited";
  // Hash both sides so the compare always sees equal-length input.
  if (timingSafeEqual(digest(sent), digest(expected))) return "ok";
  wrong.hit(ip);
  return "wrong";
}

export function hasPreview(ctx: Context): boolean {
  return checkPreviewCode(ctx.previewCode, ctx.ip) === "ok";
}

export const closedError = (): TRPCError => new TRPCError({ code: "FORBIDDEN", message: "The mentor preview is not turned on for this site." });

export function requirePreview(ctx: Context): void {
  const verdict = checkPreviewCode(ctx.previewCode, ctx.ip);
  if (verdict === "ok") return;
  if (verdict === "limited") throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many wrong codes. Wait a few minutes and try again." });
  if (verdict === "missing") throw new TRPCError({ code: "UNAUTHORIZED", message: "Type the preview code." });
  if (verdict === "closed") throw closedError();
  throw new TRPCError({ code: "FORBIDDEN", message: "That code is not right." });
}
