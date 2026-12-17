/**
 * The one place the server picks up the rules + CAM. Today: the stub. When the real
 * `checkPart` / `generateCam` from @frckickoff/shared (branch cnc-cam) land, replace this import with
 *   export { checkPart, generateCam } from "@frckickoff/shared";
 * and delete stub-cam.ts.
 */
export { checkPart, generateCam } from "./stub-cam";
export { testCoupons } from "./stub-coupon";
export type { TestCoupon } from "./stub-coupon";
