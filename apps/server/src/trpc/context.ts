import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import { env } from "../config/env";
import { clientIp } from "../cnc/rate-limit";

// No user accounts in this app. The one guarded thing (CNC settings) uses a shared PIN, see cnc/pin.ts.
export interface Context {
  resHeaders: Headers;
  ip: string;
  /** The x-team-code header, for the few actions that need the team code (strategy photos). Tests may leave it out. */
  teamCode?: string | null;
  /** The x-preview-code header, for the mentor preview. */
  previewCode?: string | null;
}

export function createContext({ req, resHeaders }: FetchCreateContextFnOptions, socketIp: string | null = null): Context {
  return { resHeaders, ip: clientIp(req.headers.get("x-forwarded-for"), socketIp, env.CNC_PROXY_HOPS), teamCode: req.headers.get("x-team-code"), previewCode: req.headers.get("x-preview-code") };
}
