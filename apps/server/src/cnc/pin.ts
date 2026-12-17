import { TRPCError } from "@trpc/server";
import { env } from "../config/env";
import { RateLimiter } from "./rate-limit";

export const PIN_MAX_WRONG = 5;
export const PIN_WINDOW_MS = 10 * 60_000;

/**
 * The shared mentor PIN that guards the machine settings and "keep forever". The server only knows an argon2id
 * hash of it (CNC_SETTINGS_PIN_HASH). No hash = nobody can change settings (read-only).
 * Wrong tries are counted per IP: 5 in 10 minutes, then 429 until the window passes (even for the right PIN).
 */
export class PinGuard {
  private readonly wrong: RateLimiter;

  constructor(
    private readonly hash: string | undefined,
    max = PIN_MAX_WRONG,
    windowMs = PIN_WINDOW_MS,
    now: () => number = Date.now,
  ) {
    this.wrong = new RateLimiter(max, windowMs, now);
  }

  get configured(): boolean {
    return this.hash !== undefined;
  }

  /** Throws a TRPCError unless `pin` is right. */
  async verify(pin: string, ip: string): Promise<void> {
    if (this.hash === undefined) {
      throw new TRPCError({ code: "FORBIDDEN", message: "Settings are read-only: no PIN has been set on the server. Ask a mentor." });
    }
    if (!this.wrong.peek(ip)) {
      throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many wrong PINs. Wait 10 minutes and try again." });
    }
    let ok = false;
    try {
      ok = await Bun.password.verify(pin, this.hash);
    } catch (err) {
      // A malformed hash in the env is a server setup problem, not a wrong PIN: let it surface as a server error.
      throw new Error(`CNC_SETTINGS_PIN_HASH is not a valid hash: ${err instanceof Error ? err.message : String(err)}`);
    }
    if (!ok) {
      this.wrong.hit(ip);
      throw new TRPCError({ code: "FORBIDDEN", message: "That PIN is not right." });
    }
  }
}

export const pinGuard = new PinGuard(env.CNC_SETTINGS_PIN_HASH);
