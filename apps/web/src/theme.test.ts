import { describe, expect, test } from "bun:test";
import { THEME_KEY, parseTheme, readTheme } from "./theme";

const store = (value: string | null) => ({ getItem: (k: string) => (k === THEME_KEY ? value : null) });

describe("theme choice", () => {
  test("dark unless light was picked", () => {
    expect(parseTheme(null)).toBe("dark");
    expect(parseTheme(undefined)).toBe("dark");
    expect(parseTheme("")).toBe("dark");
    expect(parseTheme("system")).toBe("dark");
    expect(parseTheme("nonsense")).toBe("dark");
    expect(parseTheme("dark")).toBe("dark");
    expect(parseTheme("light")).toBe("light");
  });
  test("reads the stored choice", () => {
    expect(readTheme(store("light"))).toBe("light");
    expect(readTheme(store("dark"))).toBe("dark");
    expect(readTheme(store(null))).toBe("dark");
  });
  test("no storage, or storage that throws, means dark", () => {
    expect(readTheme(null)).toBe("dark");
    expect(
      readTheme({
        getItem: () => {
          throw new Error("blocked");
        },
      }),
    ).toBe("dark");
  });
  test("the key matches the one in the inline scripts", async () => {
    const html = await Bun.file(new URL("../index.html", import.meta.url)).text();
    const wiring = await Bun.file(new URL("../wiring/index.html", import.meta.url)).text();
    const wiringTheme = await Bun.file(new URL("./wiring/ui/theme.ts", import.meta.url)).text();
    expect(html).toContain(`"${THEME_KEY}"`);
    expect(wiring).toContain(`"${THEME_KEY}"`);
    expect(wiringTheme).toContain(`'${THEME_KEY}'`);
  });
});
