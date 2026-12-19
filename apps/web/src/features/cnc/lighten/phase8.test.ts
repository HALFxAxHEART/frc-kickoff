import { describe, expect, test } from "bun:test";
import { DEFAULT_FONT, TEXT_CLEAR_DEFAULT, textMinHeight, VENDOR_TUBES } from "@frckickoff/shared";
import { newText, withFont, withMode } from "./TextEditor";
import { textZonePath } from "./textSpot";

describe("phase 8 text editor helpers", () => {
  test("new text: default font, default clear zone, a tube text reads along the tube", () => {
    const plate = newText([5, 2], "through");
    expect(plate.font).toBe(DEFAULT_FONT);
    expect(plate.clearMargin).toBe(TEXT_CLEAR_DEFAULT);
    expect(plate.orientation).toBeUndefined();
    const tube = newText([15, 1], "through", true);
    expect(tube.orientation).toBe("along");
    expect(tube.at).toEqual([15, 1]);
  });

  test("a new text starts above the minimum for its font and mode", () => {
    for (const mode of ["engraved", "through"] as const) {
      const t = newText([0, 0], mode);
      expect(t.height).toBeGreaterThanOrEqual(textMinHeight(t.font, mode));
    }
  });

  test("picking a stencil font lifts a too-small height to that font's minimum, a big one stays", () => {
    const t = newText([0, 0], "through");
    const lifted = withFont(t, "big_shoulders_stencil");
    expect(lifted.font).toBe("big_shoulders_stencil");
    expect(lifted.height).toBeGreaterThanOrEqual(textMinHeight("big_shoulders_stencil", "through"));
    expect(withFont({ ...t, height: 5 }, "big_shoulders_stencil").height).toBe(5);
    // and switching mode on that font uses that font's numbers
    expect(withMode({ ...lifted, mode: "engraved", height: 2.1 }, "through").height).toBeGreaterThanOrEqual(textMinHeight("big_shoulders_stencil", "through"));
  });

  test("the clear zone is drawn: a path, wider when the margin is bigger, tall when the text is across the tube", () => {
    const box = (d: string): { w: number; h: number } => {
      const nums = [...d.matchAll(/(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)/g)].map((m) => [Number(m[1]), Number(m[2])] as const);
      const xs = nums.map((p) => p[0]);
      const ys = nums.map((p) => p[1]);
      return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const t = { ...newText([15, 1], "through", true), text: "50", height: 1 };
    const along = textZonePath({ ...t, orientation: "along", clearMargin: 0.25 }, 2, true)!;
    const wide = textZonePath({ ...t, orientation: "along", clearMargin: 1 }, 2, true)!;
    const across = textZonePath({ ...t, orientation: "across", clearMargin: 0.25 }, 2, true)!;
    expect(along.startsWith("M")).toBe(true);
    expect(box(wide).w - box(along).w).toBeCloseTo(1.5, 1);
    expect(box(along).w).toBeGreaterThan(box(along).h);
    expect(box(across).h).toBeGreaterThan(box(across).w);
    // text that cannot be built has no zone
    expect(textZonePath({ ...t, height: 0.3 }, 2, true)).toBeNull();
  });

  test("two vendors, in the order WCP then SWYFT", () => {
    expect(VENDOR_TUBES.map((v) => v.id)).toEqual(["wcp_punched", "swyft_grid_bearing"]);
  });
});
