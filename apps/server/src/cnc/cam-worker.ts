/**
 * Runs the G-code generator and the spec sheet PDF off the main thread: a slow or runaway CAM can only stall this worker (the server
 * terminates it after 60 s), never the whole kickoff site. One request per worker, then it is thrown away.
 */
import { generateCam } from "./engine";
import { buildTestCoupons } from "./coupon";
import { buildSpecPdf } from "./spec-pdf";
import type { CamReply, CamRequest } from "./cam-protocol";

declare const self: Worker;

async function handle(req: CamRequest): Promise<CamReply> {
  switch (req.kind) {
    case "cam":
      return { ok: true, cam: generateCam(req.report, req.options) };
    case "pdf":
      return { ok: true, pdf: await buildSpecPdf(req.input) };
    case "coupons":
      return { ok: true, coupons: buildTestCoupons() };
  }
}

self.onmessage = (event: MessageEvent<CamRequest>) => {
  handle(event.data)
    .catch((err: unknown): CamReply => ({ ok: false, error: err instanceof Error ? err.message : String(err) }))
    .then((reply) => self.postMessage(reply));
};
