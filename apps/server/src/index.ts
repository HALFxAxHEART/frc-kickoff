import { env } from "./config/env";
import { createLogger } from "./lib/logger";
import { fetchRequestHandler } from "@trpc/server/adapters/fetch";
import { appRouter } from "./trpc/router";
import { createContext } from "./trpc/context";
import { setAdmissionDeps } from "./cnc/admission";
import { handleUpload, defaultUploadDeps } from "./cnc/upload";
import { handleCoupon, handleJobFile } from "./cnc/files";
import { basicHealth, cncHealth } from "./cnc/health";
import { runSelftest, selftestLimiter, selftestTokenOk } from "./cnc/selftest";
import { installProcessHandlers, reporter } from "./cnc/glitchtip";
import { warmCoupons } from "./cnc/cam-runner";
import { clientIp } from "./cnc/rate-limit";
import { startRetentionTimer } from "./cnc/retention";
import { handleStrategyApi } from "./strategy/http";
import { startOpenTeams } from "./openteams/service";
import { jobQueue, startCnc, unfinishedByIp } from "./cnc/service";

const logger = createLogger("server");

const WEB_DIST = new URL("../../web/dist", import.meta.url).pathname;

// The 5090 Wiring editor is its own page under /wiring/ (wiring/index.html). Its icons are fetched
// by relative URL, so the page must be opened with the trailing slash.
async function serveWiring(pathname: string): Promise<Response> {
  const file = Bun.file(`${WEB_DIST}${pathname}`);
  if (pathname !== "/wiring/" && (await file.exists())) return new Response(file);
  // A missing file (an icon, the catalog) is a real 404, never the HTML page.
  if (/\.[a-z0-9]+$/i.test(pathname)) return new Response("Not found", { status: 404 });
  const page = Bun.file(`${WEB_DIST}/wiring/index.html`);
  if (await page.exists()) return new Response(page);
  return new Response("Not found", { status: 404 });
}

async function serveStatic(pathname: string): Promise<Response> {
  const filePath = pathname === "/" ? "/index.html" : pathname;
  const file = Bun.file(`${WEB_DIST}${filePath}`);
  if (await file.exists()) return new Response(file);

  // SPA fallback: unknown non-asset paths resolve to index.html so client-side routing takes over.
  const indexFile = Bun.file(`${WEB_DIST}/index.html`);
  if (await indexFile.exists()) return new Response(indexFile);

  return new Response("Not found", { status: 404 });
}

installProcessHandlers();
const uploadDeps = defaultUploadDeps(jobQueue, unfinishedByIp);
// The generate routes (lightened plates, tubes) count against the very same limits as uploads.
setAdmissionDeps(uploadDeps);

let proxyChainLogged = false;
/** Once, on the first API request: what the proxy chain looks like, so the real hop count can be checked (CNC_PROXY_HOPS). */
function logProxyChainOnce(req: Request, socketIp: string | null): void {
  if (proxyChainLogged) return;
  proxyChainLogged = true;
  logger.info("first API request: proxy chain", {
    xForwardedFor: req.headers.get("x-forwarded-for") ?? "(none)",
    xRealIp: req.headers.get("x-real-ip") ?? "(none)",
    cfConnectingIp: req.headers.get("cf-connecting-ip") ?? "(none)",
    socketIp: socketIp ?? "(none)",
    proxyHops: env.CNC_PROXY_HOPS,
    clientIpUsed: clientIp(req.headers.get("x-forwarded-for"), socketIp, env.CNC_PROXY_HOPS),
  });
}

// /api/cnc/* is plain HTTP (files in, files out); everything else CNC goes through tRPC.
async function handleCncApi(req: Request, pathname: string, socketIp: string | null): Promise<Response> {
  if (pathname === "/api/cnc/upload") return handleUpload(req, socketIp, uploadDeps);
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
  if (pathname === "/api/cnc/selftest") {
    // Off unless CNC_SELFTEST_TOKEN is set, and then only for the monitor that knows it.
    if (!env.CNC_SELFTEST_TOKEN) return new Response("Not found", { status: 404 });
    if (!selftestTokenOk(req.headers.get("x-cnc-selftest-token"))) return new Response("Not found", { status: 404 });
    if (!selftestLimiter.allow("selftest")) return new Response(JSON.stringify({ ok: false, error: "rate limited" }), { status: 429, headers: { "content-type": "application/json" } });
    const result = await runSelftest();
    if (!result.ok) {
      logger.error("self-test failed", { diff: result.diff });
      void reporter.captureThrottled("selftest", 3_600_000, new Error(`CNC self-test failed: ${result.diff.join("; ").slice(0, 500)}`), { tags: { kind: "selftest" } });
    }
    logger.info("self-test finished", { ok: result.ok, timingsMs: result.timings ?? {} });
    return new Response(JSON.stringify(result.ok ? { ok: true } : { ok: false, error: "self-test failed" }), { status: result.ok ? 200 : 500, headers: { "content-type": "application/json" } });
  }
  const coupon = /^\/api\/cnc\/test-coupon\/([^/]+)$/.exec(pathname);
  if (coupon?.[1]) return handleCoupon(coupon[1]);
  const file = /^\/api\/cnc\/jobs\/([^/]+)\/([^/]+)$/.exec(pathname);
  if (file?.[1] && file[2]) return handleJobFile(file[1], file[2]);
  return new Response("Not found", { status: 404 });
}

const server = Bun.serve({
  port: env.PORT,
  // uploads are up to 50 MB; give a slow school connection time to finish
  idleTimeout: 120,
  maxRequestBodySize: Math.floor(env.CNC_MAX_UPLOAD_MB * 1024 * 1024) + 256 * 1024,
  async fetch(req, srv) {
    const url = new URL(req.url);

    if (url.pathname === "/health") {
      return (await basicHealth()) ? new Response("ok", { status: 200 }) : new Response("database down", { status: 503 });
    }

    if (url.pathname === "/health/cnc") {
      const report = await cncHealth(jobQueue.length);
      return new Response(JSON.stringify(report), { status: report.ok ? 200 : 503, headers: { "content-type": "application/json" } });
    }

    if (url.pathname.startsWith("/api/")) logProxyChainOnce(req, srv.requestIP(req)?.address ?? null);

    if (url.pathname.startsWith("/api/cnc/")) {
      return handleCncApi(req, url.pathname, srv.requestIP(req)?.address ?? null);
    }

    if (url.pathname.startsWith("/api/strategy/")) return handleStrategyApi(req, url, clientIp(req.headers.get("x-forwarded-for"), srv.requestIP(req)?.address ?? null, env.CNC_PROXY_HOPS));

    if (url.pathname.startsWith("/api/trpc")) {
      return fetchRequestHandler({
        endpoint: "/api/trpc",
        req,
        router: appRouter,
        createContext: (opts) => createContext(opts, srv.requestIP(req)?.address ?? null),
        onError({ error, path }) {
          if (error.code !== "INTERNAL_SERVER_ERROR") return;
          const real = error.cause instanceof Error ? error.cause : error;
          logger.error("tRPC call failed", { path: path ?? "", error: real.message });
          void reporter.capture(real, { tags: { kind: "trpc", path: path ?? "" } });
        },
      });
    }

    if (url.pathname === "/wiring") {
      // relative Location: behind the HTTPS proxy, url.origin is http://
      return new Response(null, { status: 301, headers: { Location: `/wiring/${url.search}` } });
    }
    if (url.pathname.startsWith("/wiring/")) {
      return serveWiring(url.pathname);
    }

    return serveStatic(url.pathname);
  },
});

startCnc();
startRetentionTimer();
void startOpenTeams();
void warmCoupons();

logger.info("server listening", { port: server.port, env: env.NODE_ENV });
