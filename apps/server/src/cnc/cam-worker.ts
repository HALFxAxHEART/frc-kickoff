/**
 * Runs the G-code generator off the main thread: a slow or runaway CAM can only stall this worker (the server
 * terminates it after 60 s), never the whole kickoff site. One request per worker, then it is thrown away.
 */
import { generateCam } from "./engine";
import { buildTestCoupons } from "./coupon";
import type { CamReply, CamRequest } from "./cam-protocol";

declare const self: Worker;

self.onmessage = (event: MessageEvent<CamRequest>) => {
  let reply: CamReply;
  try {
    const req = event.data;
    reply = req.kind === "cam" ? { ok: true, cam: generateCam(req.report, req.options) } : { ok: true, coupons: buildTestCoupons() };
  } catch (err) {
    reply = { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};
