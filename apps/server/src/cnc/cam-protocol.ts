import type { CamOptions, CamResult, GeometryReport } from "@frckickoff/shared";
import type { TestCoupon } from "./coupon";
import type { SpecInput } from "./spec-pdf";

/** Messages between the server and the CAM worker thread (plain data only: it is structured-cloned). */
export type CamRequest =
  | { kind: "cam"; report: GeometryReport; options: CamOptions }
  | { kind: "pdf"; input: SpecInput }
  | { kind: "coupons" };
export type CamReply = { ok: true; cam: CamResult } | { ok: true; pdf: Uint8Array } | { ok: true; coupons: TestCoupon[] } | { ok: false; error: string };
