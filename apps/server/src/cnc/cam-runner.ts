import type { CamOptions, CamResult, GeometryReport } from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import type { CamReply, CamRequest } from "./cam-protocol";
import { GeometryError } from "./geometry";
import { setCouponMemo, type TestCoupon } from "./coupon";
import type { SpecInput } from "./spec-pdf";

const logger = createLogger("cnc-cam");

export const CAM_TIMEOUT_MS = 60_000;

function runOnce(req: CamRequest, timeoutMs: number): Promise<CamReply> {
  return new Promise<CamReply>((resolve, reject) => {
    const worker = new Worker(new URL("./cam-worker.ts", import.meta.url).href);
    const done = (fn: () => void) => {
      clearTimeout(timer);
      worker.terminate();
      fn();
    };
    const timer = setTimeout(
      () =>
        done(() =>
          reject(
            new GeometryError(
              `Making the G-code for this part took longer than ${Math.round(timeoutMs / 1000)} seconds, so we stopped. Try a simpler part, or ask a mentor.`,
              `CAM worker timed out after ${timeoutMs} ms`,
            ),
          ),
        ),
      timeoutMs,
    );
    worker.onmessage = (e: MessageEvent<CamReply>) => done(() => resolve(e.data));
    worker.onerror = (e: ErrorEvent) => done(() => reject(new Error(`CAM worker crashed: ${e.message}`)));
    worker.postMessage(req);
  });
}

/** generateCam in a worker thread with a time limit. */
export async function generateCamInWorker(report: GeometryReport, options: CamOptions, timeoutMs: number = CAM_TIMEOUT_MS): Promise<CamResult> {
  const reply = await runOnce({ kind: "cam", report, options }, timeoutMs);
  if (!reply.ok) throw new Error(`G-code generator failed: ${reply.error}`);
  if (!("cam" in reply)) throw new Error("CAM worker sent the wrong kind of answer");
  return reply.cam;
}

/** The spec sheet PDF in a worker thread with a time limit (a 300-hole part takes seconds of pure CPU in pdf-lib). */
export async function buildSpecPdfInWorker(input: SpecInput, timeoutMs: number = CAM_TIMEOUT_MS): Promise<Uint8Array> {
  const reply = await runOnce({ kind: "pdf", input }, timeoutMs);
  if (!reply.ok) throw new Error(`Spec sheet failed: ${reply.error}`);
  if (!("pdf" in reply)) throw new Error("CAM worker sent the wrong kind of answer");
  return reply.pdf;
}

/** Build the test coupons once, off the main thread, so the first /cnc visit after boot doesn't stall the site. */
export async function warmCoupons(timeoutMs: number = CAM_TIMEOUT_MS): Promise<void> {
  try {
    const reply = await runOnce({ kind: "coupons" }, timeoutMs);
    if (!reply.ok || !("coupons" in reply)) throw new Error(reply.ok ? "wrong kind of answer" : reply.error);
    setCouponMemo(reply.coupons as TestCoupon[]);
    logger.info("test coupons ready", { count: reply.coupons.length });
  } catch (err) {
    // Not fatal: the first request builds them on the main thread instead.
    logger.error("could not pre-build the test coupons", { error: err instanceof Error ? err.message : String(err) });
  }
}
