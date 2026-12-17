/**
 * Sliding-window limiter, in memory (resets on restart, which is fine for abuse control).
 * `allow` checks and records in one go; `peek` only checks; `hit` only records. Uploads use peek first and hit
 * only once the upload was accepted, so a rejected drop never uses up the allowance.
 */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  private recent(key: string, t: number): number[] {
    const list = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    this.hits.set(key, list);
    return list;
  }

  /** True when one more attempt would be allowed. Records nothing. */
  peek(key: string): boolean {
    return this.recent(key, this.now()).length < this.max;
  }

  /** Records an attempt. */
  hit(key: string): void {
    const t = this.now();
    this.recent(key, t).push(t);
    if (this.hits.size > 5000) this.prune(t);
  }

  /** Takes back the newest recorded attempt (used when a reserved attempt turned out fine). */
  refund(key: string): void {
    const list = this.hits.get(key);
    if (list && list.length > 0) list.pop();
  }

  /** Records an attempt and returns true when it is allowed. */
  allow(key: string): boolean {
    if (!this.peek(key)) return false;
    this.hit(key);
    return true;
  }

  private prune(t: number): void {
    for (const [key, list] of this.hits) {
      if (list.every((x) => t - x >= this.windowMs)) this.hits.delete(key);
    }
  }
}

/**
 * The client IP behind the reverse proxy: with N trusted proxies, the client is the Nth entry from the
 * RIGHT of X-Forwarded-For (everything left of that is client-supplied and can be forged). With no header, or a
 * header with fewer entries than proxies, it falls back to the socket address (never to a client-chosen entry).
 */
export function clientIp(forwardedFor: string | null, socketIp: string | null, proxyHops: number): string {
  if (proxyHops > 0 && forwardedFor) {
    const parts = forwardedFor.split(",").map((p) => p.trim()).filter((p) => p.length > 0);
    const pick = parts[parts.length - proxyHops];
    if (pick) return pick;
  }
  return socketIp ?? "unknown";
}
