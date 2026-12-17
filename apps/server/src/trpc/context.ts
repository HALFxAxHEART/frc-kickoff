import type { FetchCreateContextFnOptions } from "@trpc/server/adapters/fetch";
import { env } from "../config/env";
import { clientIp } from "../cnc/rate-limit";

// No user accounts in this app. The one guarded thing (CNC settings) uses a shared PIN, see cnc/pin.ts.
export function createContext({ req, resHeaders }: FetchCreateContextFnOptions, socketIp: string | null = null) {
  return { resHeaders, ip: clientIp(req.headers.get("x-forwarded-for"), socketIp, env.CNC_PROXY_HOPS) };
}

export type Context = ReturnType<typeof createContext>;
