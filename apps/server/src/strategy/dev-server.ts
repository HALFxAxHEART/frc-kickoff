/**
 * Test server for the season-strategy pages: tRPC + the photo endpoints + the built web app, and none of the CNC
 * background jobs. The local test database (PGlite behind a socket) only allows one connection at a time, and the CNC
 * jobs would take a second one. Run: bun src/strategy/dev-server.ts   (env: DATABASE_URL, PORT, STRATEGY_DATA_DIR)
 */
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "../trpc/router";
import { createContext } from "../trpc/context";
import { handleStrategyApi } from "./http";

const WEB_DIST = new URL("../../../web/dist", import.meta.url).pathname;
const port = Number(process.env.PORT ?? 3143);

/** One request at a time, so the database only ever sees one connection. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

Bun.serve({
  port,
  idleTimeout: 120,
  fetch: (req, srv) => serial(() => handle(req, srv)),
});

async function handle(req: Request, srv: { requestIP(r: Request): { address: string } | null }): Promise<Response> {
  {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/strategy/")) return handleStrategyApi(req, url, srv.requestIP(req)?.address ?? "unknown");
    if (url.pathname.startsWith("/api/trpc")) {
      return fetchRequestHandler({ endpoint: "/api/trpc", req, router: appRouter, createContext: (opts) => createContext(opts, srv.requestIP(req)?.address ?? null), onError: ({ error, path }) => console.error(path, error.cause ?? error) });
    }
    if (url.pathname === "/wiring/") return new Response(Bun.file(`${WEB_DIST}/wiring/index.html`));
    const file = Bun.file(`${WEB_DIST}${url.pathname === "/" ? "/index.html" : url.pathname}`);
    if (await file.exists()) return new Response(file);
    return new Response(Bun.file(`${WEB_DIST}/index.html`));
  }
}
console.log(`dev server on ${port}`);
