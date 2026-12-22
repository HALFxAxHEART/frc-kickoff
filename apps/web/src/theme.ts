// One stored theme choice for the whole site (main app and /wiring/). Dark unless someone picked light.
// The tiny inline script in index.html and wiring/index.html applies it before first paint.
// Keep THEME_KEY in sync with src/wiring/ui/theme.ts and those two scripts.

export type Theme = "dark" | "light";

export const THEME_KEY = "frc-theme";

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function parseTheme(value: string | null | undefined): Theme {
  return value === "light" ? "light" : "dark";
}

export function readTheme(storage: Pick<Storage, "getItem"> | null = safeStorage()): Theme {
  try {
    return parseTheme(storage?.getItem(THEME_KEY));
  } catch {
    return "dark";
  }
}

const THEME_COLOR: Record<Theme, string> = { dark: "#101728", light: "#ffffff" };

/** Show the theme now and remember it. Without storage the choice lasts until the page closes. */
export function applyTheme(theme: Theme, storage: Pick<Storage, "setItem"> | null = safeStorage()): void {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[theme]);
  try {
    storage?.setItem(THEME_KEY, theme);
  } catch {
    // storage is full or blocked: the choice lasts until the page closes
  }
}
