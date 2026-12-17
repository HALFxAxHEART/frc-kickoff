/**
 * Runs the plate / tube generators off the main thread. The generators are pure CPU, and a hostile or just huge layout can
 * make them slow; here that only stalls this thread, which the server terminates after a few seconds.
 */
import { BuildRequestError } from "@frckickoff/shared";
import { runGeneratorHere } from "./generate-here";
import type { GenReply, GenRequest } from "./generate-protocol";

declare const self: Worker;

self.onmessage = (event: MessageEvent<GenRequest>) => {
  let reply: GenReply;
  try {
    reply = { ok: true, output: runGeneratorHere(event.data) };
  } catch (err) {
    reply = { ok: false, user: err instanceof BuildRequestError, error: err instanceof Error ? err.message : String(err) };
  }
  self.postMessage(reply);
};
