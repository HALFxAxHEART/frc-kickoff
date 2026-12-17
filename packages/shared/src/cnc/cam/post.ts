/**
 * Redline (RealTime RTS-X) post processor. The dialect is exactly the one verified in
 * .cnc-build/research.md section A:
 *  - `%` first and last line; parenthesis comments only, uppercase, safe characters, <= 80 chars
 *    (vendor Fusion post: https://realtimecnc.com/assets/postp/fusion/RealTimeCNC-RTSX_V2.cps)
 *  - header `G17 G20 G90`, `G54`, `G53 G0 Z0` (vendor Vectric post: https://realtimecnc.com/assets/postp/vectric/RealTimeCNC_in.pp)
 *  - `M3 S18000`, no G4 (the controller waits for the VFD: https://docs.realtimecnc.com/spindle/)
 *  - M7 (vacuum) then M8 (air) after the spindle, M9 at the end (/workspace/onefinity-frc/README.md section 6)
 *  - arcs as incremental IJ from the arc start; a helix is split into half-circle blocks by the caller
 *  - F on the first cutting move after any rapid; no N numbers, no T/M6, no G28/G30/G40-43/G64/G94, no canned cycles
 *  - extension .ngc
 */
import { MACHINE } from "../machine";
import type { CamProgram } from "../types";
import type { Item, Move } from "./builder";

export const GCODE_EXTENSION = "ngc";

const SAFE_COMMENT_CHARS = /[^A-Z0-9 .,=_:-]/g;

/** Uppercase, only the safe set (` a-z 0-9 . , = _ - : ( )` minus the parentheses we need ourselves), max 80 chars with parentheses. */
export function comment(text: string): string {
  const clean = text.toUpperCase().replace(SAFE_COMMENT_CHARS, " ").replace(/\s+/g, " ").trim();
  return `(${clean.slice(0, 78)})`;
}

function num(v: number): string {
  const s = v.toFixed(4);
  return s === "-0.0000" ? "0.0000" : s;
}

export interface PostHeader {
  /** comment lines, in order */
  comments: string[];
  rpm: number;
  /** stock Y, for the park move at the end */
  parkY: number;
  /** added to every Z written (tube programs are zeroed on the tube board; the CAM works in the face frame). Default 0. */
  zOffset?: number;
}

export interface PostResult {
  gcode: string;
  stats: CamProgram["stats"];
  /** minutes per kind of move (for the time breakdown in results.md) */
  breakdown: Record<string, number>;
}

function moveLength(prev: { x: number; y: number; z: number }, m: Move): number {
  if (m.code === "G2" || m.code === "G3") {
    const cx = prev.x + (m.i ?? 0);
    const cy = prev.y + (m.j ?? 0);
    const r = Math.hypot(prev.x - cx, prev.y - cy);
    const a0 = Math.atan2(prev.y - cy, prev.x - cx);
    const a1 = Math.atan2(m.y - cy, m.x - cx);
    let sweep = m.code === "G3" ? a1 - a0 : a0 - a1;
    while (sweep < 1e-9) sweep += 2 * Math.PI;
    const arc = r * sweep;
    return Math.hypot(arc, m.z - prev.z);
  }
  return Math.hypot(m.x - prev.x, m.y - prev.y, m.z - prev.z);
}

/** Run-time estimate: feed moves at their F, rapids at the rapid speed, plus a fixed time per direction change. */
export function estimate(items: Item[], rampOnly = -1): CamProgram["stats"] & { rapidIn: number; breakdown: Record<string, number> } {
  const bd: Record<string, number> = {};
  const add = (k: string, sec: number): void => {
    bd[k] = (bd[k] ?? 0) + sec / 60;
  };
  let prev = { x: 0, y: 0, z: 0 };
  let started = false;
  let seconds = 0;
  let cut = 0;
  let rapid = 0;
  let minZ = 0;
  let maxF = 0;
  let lines = 0;
  let lastDir: number | null = null;
  for (const it of items) {
    if (it.type !== "move") continue;
    lines++;
    if (!started) {
      prev = { x: it.x, y: it.y, z: Number.isFinite(it.z) ? it.z : 0 };
      started = true;
      continue;
    }
    const len = moveLength(prev, it);
    if (it.code === "G0") {
      rapid += len;
      seconds += (len / MACHINE.rapidIpm) * 60;
      add("rapids", (len / MACHINE.rapidIpm) * 60);
      lastDir = null;
    } else {
      cut += len;
      const f = it.f ?? 1;
      seconds += (len / f) * 60;
      const above = it.z >= -1e-9 && prev.z >= -1e-9;
      const retract = it.code === "G1" && Math.hypot(it.x - prev.x, it.y - prev.y) < 1e-9 && it.z > prev.z;
      const tag = it.tag ?? "other";
      const key = above ? "air feed (above Z0)" : retract ? "retract out of cut" : it.code !== "G1" ? (tag === "hole" || tag === "spot" ? "hole bore: helix + circles" : `${tag} arcs`) : tag === "hole" ? "hole profile (big holes)" : tag === "tab" ? "profile: tab passes" : `${tag}: ${f === rampOnly ? "ramp feed" : "cut feed"}`;
      add(key, (len / f) * 60);
      maxF = Math.max(maxF, f);
      minZ = Math.min(minZ, it.z);
      // DERIVED (lead's rule): the Redline planner blends shallow turns, so a turn of more than 30 deg costs the
      // full secondsPerDirectionChange, 10-30 deg costs secondsPerMildTurn, and under 10 deg costs nothing.
      if (it.code === "G1") {
        const dx = it.x - prev.x;
        const dy = it.y - prev.y;
        if (Math.hypot(dx, dy) > 1e-6) {
          const dir = Math.atan2(dy, dx);
          if (lastDir !== null) {
            let d = Math.abs(dir - lastDir);
            if (d > Math.PI) d = 2 * Math.PI - d;
            const deg = (d * 180) / Math.PI;
            const cost = deg > 30 ? MACHINE.secondsPerDirectionChange : deg >= 10 ? MACHINE.secondsPerMildTurn : 0;
            if (cost > 0) {
              seconds += cost;
              add("direction changes", cost);
            }
          }
          lastDir = dir;
        }
      } else lastDir = null;
    }
    prev = { x: it.x, y: it.y, z: it.z };
  }
  return { minutes: seconds / 60, cutLengthIn: cut, minZ, maxFeedIpm: maxF, lines, rapidIn: rapid, breakdown: bd };
}

/** Format items into a complete Redline program. */
export function post(itemsIn: Item[], header: PostHeader, rampFeed = -1): PostResult {
  const zo = header.zOffset ?? 0;
  const items: Item[] = zo === 0 ? itemsIn : itemsIn.map((it) => (it.type === "move" && Number.isFinite(it.z) ? { ...it, z: it.z + zo } : it));
  const out: string[] = ["%"];
  for (const c of header.comments) out.push(comment(c));
  out.push("G17 G20 G90", "G54", "G53 G0 Z0", `M3 S${header.rpm}`, "M7", "M8");

  let lastF: number | null = null;
  let needF = true;
  let cx = Number.NaN;
  let cy = Number.NaN;
  let cz = Number.NaN;
  for (const it of items) {
    if (it.type === "comment") {
      out.push(comment(it.text));
      continue;
    }
    const parts: string[] = [it.code];
    if (it.code === "G0") {
      needF = true;
      if (Number.isFinite(it.z)) {
        // first rapid after machine top has only XY (z is the machine-top marker)
        if (it.x !== cx || it.y !== cy) {
          parts.push(`X${num(it.x)}`, `Y${num(it.y)}`);
        }
        if (it.z !== cz) parts.push(`Z${num(it.z)}`);
      } else {
        parts.push(`X${num(it.x)}`, `Y${num(it.y)}`);
      }
      if (parts.length === 1) continue;
    } else {
      const isArc = it.code !== "G1";
      if (isArc || it.x !== cx) parts.push(`X${num(it.x)}`);
      if (isArc || it.y !== cy) parts.push(`Y${num(it.y)}`);
      if (it.z !== cz) parts.push(`Z${num(it.z)}`);
      if (isArc) parts.push(`I${num(it.i ?? 0)}`, `J${num(it.j ?? 0)}`);
      const f: number = it.f ?? lastF ?? 0;
      if (needF || f !== lastF) {
        parts.push(`F${num(f).replace(/0+$/, "").replace(/\.$/, "")}`);
        lastF = f;
        needF = false;
      }
      if (parts.length === 1) continue;
    }
    cx = it.x;
    cy = it.y;
    cz = it.z;
    out.push(parts.join(" "));
  }
  out.push("G53 G0 Z0", "M9", "M5", `G0 X0 Y${num(header.parkY)}`, "M30", "%");
  const stats = estimate(itemsIn, rampFeed);
  return {
    breakdown: stats.breakdown,
    gcode: `${out.join("\n")}\n`,
    stats: { minutes: stats.minutes, cutLengthIn: stats.cutLengthIn, minZ: stats.minZ + zo, maxFeedIpm: stats.maxFeedIpm, lines: out.length },
  };
}
