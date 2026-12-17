import { TRPCError } from "@trpc/server";
import { env } from "../config/env";
import { RateLimiter } from "./rate-limit";

export const PIN_MAX_WRONG = 5;
export const PIN_WINDOW_MS = 10 * 60_000;
/** Wrong tries allowed per hour for the whole site, so many IPs together can't brute-force the PIN either. */
export const PIN_SITE_MAX_WRONG_PER_HOUR = 30;
/** argon2 checks running at once: 1 per IP, 2 for the whole site (each check costs ~64 MB of RAM). */
export const PIN_MAX_IN_FLIGHT = 2;
const SITE = "*";

/**
 * The shared mentor PIN that guards the machine settings and "keep forever". The server only knows an argon2id
 * hash of it (CNC_SETTINGS_PIN_HASH). No hash = nobody can change settings (read-only).
 * Wrong tries are counted per IP: 5 in 10 minutes, then 429 until the window passes (even for the right PIN),
 * and 30 an hour for the whole site. Each try is counted BEFORE the slow argon2 check and refunded only when it was
 * right, and only 1 check per IP / 2 per site run at once, so parallel guesses can't skip the count or eat the RAM.
 */
export class PinGuard {
  private readonly wrong: RateLimiter;
  private readonly siteWrong: RateLimiter;
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly hash: string | undefined,
    max = PIN_MAX_WRONG,
    windowMs = PIN_WINDOW_MS,
    now: () => number = Date.now,
  ) {
    this.wrong = new RateLimiter(max, windowMs, now);
    this.siteWrong = new RateLimiter(PIN_SITE_MAX_WRONG_PER_HOUR, 60 * 60_000, now);
  }

  get configured(): boolean {
    return this.hash !== undefined;
  }

  /** Throws a TRPCError unless `pin` is right. */
  async verify(pin: string, ip: string): Promise<void> {
    if (this.hash === undefined) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Settings are read-only: no PIN has been set on the server. Ask a mentor." });
    }
    if (!this.wrong.peek(ip) || !this.siteWrong.peek(SITE)) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many wrong PINs. Wait 10 minutes and try again." });
    }
    if (this.inFlight.has(ip) || this.inFlight.size >= PIN_MAX_IN_FLIGHT) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Busy checking a PIN. Try again in a few seconds." });
    }
    // Reserve the try first (as if wrong); give it back only when the PIN was right.
    this.wrong.hit(ip);
    this.siteWrong.hit(SITE);
    this.inFlight.add(ip);
    let ok = false;
    try {
      ok = await Bun.password.verify(pin, this.hash);
    } catch (err) {
      // A malformed hash in the env is a server setup problem, not a wrong PIN: let it surface as a server error.
      throw new Error(`CNC_SETTINGS_PIN_HASH is not a valid hash: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.inFlight.delete(ip);
    }
    if (!ok) {
      throw new TRPCError({ code: "FORBIDDEN", message: "That PIN is not right." });
    }
    this.wrong.refund(ip);
    this.siteWrong.refund(SITE);
  }
}

export const pinGuard = new PinGuard(env.CNC_SETTINGS_PIN_HASH);
