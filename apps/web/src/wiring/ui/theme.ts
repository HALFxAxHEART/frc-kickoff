// The color theme. 5090: the whole site shares ONE stored choice ("frc-theme", same as the main app, see
// apps/web/src/theme.ts) and the same default: dark until someone picks light. The OS setting is ignored.
// "system" is kept in the type only so the old toolbar button still compiles; it is treated as dark.

export type ThemeChoice = 'system' | 'light' | 'dark';

const KEY = 'frc-theme';
export const THEME_ORDER: ThemeChoice[] = ['dark', 'light'];

export function readTheme(storage: Pick<Storage, 'getItem'> | null = safeStorage()): ThemeChoice {
  try {
    return storage?.getItem(KEY) === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

/** Show the theme now and keep the choice. Anything other than "light" shows dark. */
export function applyTheme(choice: ThemeChoice, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  const shown = choice === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = shown;
  try {
    storage?.setItem(KEY, shown);
  } catch {
    // no storage: the choice lasts until the page closes
  }
}

export const nextTheme = (c: ThemeChoice): ThemeChoice => THEME_ORDER[(THEME_ORDER.indexOf(c) + 1) % THEME_ORDER.length];

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
