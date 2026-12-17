/** Sliding-window limiter, in memory (resets on restart, which is fine for abuse control). */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly max: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Records an attempt and returns true when it is allowed. */
  allow(key: string): boolean {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((x) => t - x < this.windowMs);
    if (recent.length >= this.max) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(t);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) this.prune(t);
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
 * RIGHT of X-Forwarded-For (everything left of that is client-supplied and can be forged). Falls back to
 * the socket address when there is no header.
 */
export function clientIp(forwardedFor: string | null, socketIp: string | null, proxyHops: number): string {
  if (proxyHops > 0 && forwardedFor) {
    const parts = forwardedFor.split(",").map((p) => p.trim()).filter((p) => p.length > 0);
    const pick = parts[parts.length - proxyHops];
    if (pick) return pick;
    if (parts[0]) return parts[0];
  }
  return socketIp ?? "unknown";
}
