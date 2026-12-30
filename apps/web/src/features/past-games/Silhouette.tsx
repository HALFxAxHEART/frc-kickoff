import type { ReactNode } from "react";
import type { ArchPatternId } from "@frckickoff/shared";

// Simple side views, one per architecture pattern. Grey = drive base, blue = the mechanism that defines it.
const SHAPES: Record<ArchPatternId, ReactNode> = {
  P1: (
    <>
      <path d="M22 46V30h26v16" />
      <circle cx="56" cy="40" r="6" />
    </>
  ),
  P2: (
    <>
      <path d="M26 46L20 16h36l-4 30" />
      <circle cx="56" cy="14" r="7" />
      <path d="M58 46l12-4" />
      <circle cx="72" cy="41" r="4" />
    </>
  ),
  P3: (
    <>
      <path d="M28 46l8-22" />
      <circle cx="42" cy="20" r="7" />
      <path d="M32 18q8-14 22-3" />
      <circle cx="68" cy="43" r="4" />
    </>
  ),
  P4: (
    <>
      <path d="M18 46V30h44v16M28 30h24" />
      <path d="M32 29v-4h16v4" />
      <circle cx="41" cy="17" r="7" />
      <path d="M31 16q7-14 22-4" />
    </>
  ),
  P5: (
    <>
      <circle cx="68" cy="52" r="3" />
      <path d="M65 49L36 40" />
      <path d="M36 40l-10-22M22 24l12-12" />
      <circle cx="30" cy="16" r="5" />
    </>
  ),
  P6: (
    <>
      <path d="M32 46V6M40 46V6M32 6h8" />
      <path d="M36 22h20" />
      <circle cx="61" cy="22" r="5" />
    </>
  ),
  P7: (
    <>
      <path d="M26 46l8-14 8 14" />
      <path d="M34 32l18-14" strokeWidth="7" />
      <path d="M52 18l14-11" />
      <circle cx="69" cy="6" r="4" />
    </>
  ),
  P8: (
    <>
      <path d="M30 46V28" />
      <path d="M30 28l30-12" />
      <path d="M60 16l8-6M60 16l9 3" />
    </>
  ),
  P9: (
    <>
      <path d="M26 46V30" />
      <path d="M26 30l12-22 26 10" />
      <circle cx="38" cy="8" r="2.5" />
      <circle cx="68" cy="20" r="4" />
    </>
  ),
  P10: (
    <>
      <path d="M32 46V8M38 46V8" />
      <path d="M38 30h12" />
      <path d="M52 46l16 2" />
      <circle cx="71" cy="49" r="4" />
      <path d="M68 38q-2-12-14-10M57 24l-4 4 5 2" />
    </>
  ),
  P11: (
    <>
      <path d="M8 8h64" />
      <path d="M38 46V16q0-8 8-8" />
      <path d="M46 8q4 0 4 6" />
    </>
  ),
  P12: (
    <>
      <path d="M24 46V34h32v12" />
      <path d="M64 56V40" />
      <circle cx="73" cy="52" r="4" />
    </>
  ),
};

export function Silhouette({ pattern }: { pattern: ArchPatternId }) {
  return (
    <svg className="pg-sil" viewBox="0 0 80 64" aria-hidden="true">
      <g className="pg-sil-base">
        <path d="M2 60h76" />
        <rect x="12" y="46" width="52" height="8" rx="2" />
        <circle cx="20" cy="55" r="5" />
        <circle cx="56" cy="55" r="5" />
      </g>
      <g className="pg-sil-mech">{SHAPES[pattern]}</g>
    </svg>
  );
}
