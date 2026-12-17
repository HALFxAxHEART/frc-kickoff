import { useEffect, useRef, useState } from "react";

/** Attach `ref` to an <svg>; `u` = viewBox units per screen pixel (so strokes and text can be a fixed pixel size). */
export function useSvgUnit(viewBoxWidth: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600));
    ro.observe(el);
    setW(el.clientWidth || 600);
    return () => ro.disconnect();
  }, []);
  return { ref, u: viewBoxWidth / w, pxWidth: w };
}
