import { useEffect } from "react";

/** /cnc pages are dark by default, like the rest of the app, even on a light-mode device. */
export function useDarkTheme(): void {
  useEffect(() => {
    const root = document.documentElement;
    const before = root.getAttribute("data-theme");
    root.setAttribute("data-theme", "dark");
    return () => {
      if (before === null) root.removeAttribute("data-theme");
      else root.setAttribute("data-theme", before);
    };
  }, []);
}
