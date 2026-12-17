import { env } from "../config/env";
import { createLogger } from "../lib/logger";

const logger = createLogger("glitchtip");

/**
 * Zero-dependency GlitchTip/Sentry reporter (store endpoint, Sentry protocol v7). No-op when
 * GLITCHTIP_DSN is unset. Capped at 20 events a minute. Never pass upload contents in here.
 */
interface Dsn {
  key: string;
  url: string;
}

export function parseDsn(dsn: string): Dsn | null {
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+|\/+$/g, "");
    if (!u.username || !projectId) return null;
    return { key: u.username, url: `${u.protocol}//${u.host}/api/${projectId}/store/` };
  } catch {
    return null;
  }
}

export class Reporter {
  private readonly dsn: Dsn | null;
  private sent: number[] = [];
  private readonly lastByKey = new Map<string, number>();

  constructor(
    dsn: string | undefined,
    private readonly cap = 20,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {
    this.dsn = dsn ? parseDsn(dsn) : null;
    if (dsn && !this.dsn) logger.warn("GLITCHTIP_DSN is set but is not a valid DSN; error reporting is off");
  }

  get enabled(): boolean {
    return this.dsn !== null;
  }

  /** Returns true when an event was actually sent (false: off, capped, or the POST failed). */
  async capture(error: unknown, context: { message?: string; tags?: Record<string, string> } = {}): Promise<boolean> {
    const err = error instanceof Error ? error : new Error(String(error));
    return this.send({
      message: context.message ?? err.message,
      exception: { values: [{ type: err.name, value: err.message, stacktrace: { frames: stackFrames(err.stack) } }] },
      tags: context.tags ?? {},
    });
  }

  /** A plain message (no stack), for things a mentor should know about, like a settings change. */
  async captureMessage(message: string, tags: Record<string, string> = {}): Promise<boolean> {
    return this.send({ message, tags });
  }

  /** Like capture, but at most once per `everyMs` for the same key (a refused upload would otherwise use the whole budget). */
  async captureThrottled(key: string, everyMs: number, error: unknown, context: { message?: string; tags?: Record<string, string> } = {}): Promise<boolean> {
    const t = this.now();
    const last = this.lastByKey.get(key);
    if (last !== undefined && t - last < everyMs) return false;
    this.lastByKey.set(key, t);
    return this.capture(error, context);
  }

  private async send(body: { message: string; exception?: unknown; tags: Record<string, string> }): Promise<boolean> {
    if (!this.dsn) return false;
    const t = this.now();
    this.sent = this.sent.filter((x) => t - x < 60_000);
    if (this.sent.length >= this.cap) return false;
    this.sent.push(t);
    const event = {
      event_id: crypto.randomUUID().replace(/-/g, ""),
      timestamp: new Date(t).toISOString(),
      level: "error",
      platform: "node",
      logger: "frc-kickoff-cnc",
      server_name: "frc-kickoff",
      ...body,
    };
    try {
      const res = await this.fetchImpl(this.dsn.url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_client=frc-kickoff-cnc/1.0, sentry_key=${this.dsn.key}`,
        },
        body: JSON.stringify(event),
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) {
        logger.warn("GlitchTip rejected an event", { status: res.status });
        return false;
      }
      return true;
    } catch (sendErr) {
      logger.warn("could not reach GlitchTip", { error: sendErr instanceof Error ? sendErr.message : String(sendErr) });
      return false;
    }
  }
}

function stackFrames(stack: string | undefined): { function: string; filename: string; lineno?: number }[] {
  if (!stack) return [];
  const frames: { function: string; filename: string; lineno?: number }[] = [];
  for (const line of stack.split("\n").slice(1)) {
    const m = /^\s*at (?:(.+?) \()?(.+?):(\d+):\d+\)?$/.exec(line);
    if (m) frames.push({ function: m[1] ?? "<anonymous>", filename: m[2] ?? "", lineno: Number(m[3]) });
  }
  // Sentry wants the oldest frame first.
  return frames.reverse();
}

export const reporter = new Reporter(env.GLITCHTIP_DSN);

let installed = false;
/** Report uncaught errors. An uncaught exception exits afterwards so Coolify restarts a clean process. */
export function installProcessHandlers(): void {
  if (installed) return;
  installed = true;
  process.on("unhandledRejection", (reason) => {
    logger.error("unhandled rejection", { error: reason instanceof Error ? reason.message : String(reason) });
    void reporter.capture(reason, { tags: { kind: "unhandledRejection" } });
  });
  process.on("uncaughtException", (err) => {
    logger.error("uncaught exception", { error: err.message, stack: err.stack });
    void reporter.capture(err, { tags: { kind: "uncaughtException" } }).finally(() => process.exit(1));
    setTimeout(() => process.exit(1), 3000).unref();
  });
}
