/**
 * Toolpath recorder. CAM operations talk to a PathBuilder; the Redline post (post.ts) turns the
 * recorded items into text. Coordinates are the stock frame (zero = front-left, top of stock).
 */
import { HEIGHTS } from "../machine";
import { HeightMap } from "./heightmap";

export type CutTag = "profile" | "hole" | "pocket" | "cutout" | "tab" | "spot";

export type MoveCode = "G0" | "G1" | "G2" | "G3";

export interface Move {
  type: "move";
  code: MoveCode;
  x: number;
  y: number;
  z: number;
  /** arc centre offset from the arc START (incremental IJ, Redline default) */
  i?: number;
  j?: number;
  /** feed, ipm (G1/G2/G3 only) */
  f?: number;
  tag?: CutTag;
}

export interface Comment {
  type: "comment";
  text: string;
}

export type Item = Move | Comment;

/** Machine-top marker: after `G53 G0 Z0` the work-Z is above anything we do. */
export const AT_TOP = Number.POSITIVE_INFINITY;

export class PathBuilder {
  readonly items: Item[] = [];
  x = 0;
  y = 0;
  z = AT_TOP;
  /** what the bit has removed so far (every cutting move is stamped); the operations read it before they descend */
  readonly hm = new HeightMap();

  constructor(
    /** feed used when retracting out of a cut, ipm */
    private readonly retractFeed: number,
    /** feed for the first straight drop into the air above the stock, ipm */
    private readonly entryFeed: number,
  ) {}

  comment(text: string): void {
    this.items.push({ type: "comment", text });
  }

  /** Rapid across the work at safe Z. Retracts first when the tool is down in the work. */
  travelTo(x: number, y: number): void {
    if (this.z !== AT_TOP && this.z < HEIGHTS.safeZ - 1e-9) this.retract();
    if (Math.hypot(x - this.x, y - this.y) > 1e-9 || this.z === AT_TOP) {
      this.items.push({ type: "move", code: "G0", x, y, z: this.z });
      this.x = x;
      this.y = y;
    }
    if (this.z === AT_TOP) this.rapidZ(HEIGHTS.safeZ);
  }

  private rapidZ(z: number): void {
    this.items.push({ type: "move", code: "G0", x: this.x, y: this.y, z });
    this.z = z;
  }

  /** Straight up out of the work: G1 to the approach height, then rapid to safe Z (only over empty air). */
  retract(): void {
    if (this.z === AT_TOP || this.z >= HEIGHTS.safeZ - 1e-9) return;
    if (this.z < HEIGHTS.approachZ - 1e-9) this.line(this.x, this.y, HEIGHTS.approachZ, this.retractFeed);
    this.rapidZ(HEIGHTS.safeZ);
  }

  /** From safe Z: rapid down to the approach height (0.10 in above the stock), then G1 to the entry height. */
  dropToEntry(): void {
    this.rapidZ(HEIGHTS.approachZ);
    this.line(this.x, this.y, HEIGHTS.entryZ, this.entryFeed);
  }

  line(x: number, y: number, z: number, f: number, tag?: CutTag): void {
    if (Math.hypot(x - this.x, y - this.y) < 1e-9 && Math.abs(z - this.z) < 1e-9) return;
    this.hm.stampLine(this.x, this.y, this.z === AT_TOP ? 1 : this.z, x, y, z);
    this.items.push({ type: "move", code: "G1", x, y, z, f, ...(tag ? { tag } : {}) });
    this.x = x;
    this.y = y;
    this.z = z;
  }

  /** Arc around (cx, cy) to (x, y, z); cw = G2. A z change makes it a helix. */
  arc(x: number, y: number, z: number, cx: number, cy: number, cw: boolean, f: number, tag?: CutTag): void {
    this.hm.stampArc(this.x, this.y, this.z === AT_TOP ? 1 : this.z, x, y, z, cx, cy, !cw);
    this.items.push({ type: "move", code: cw ? "G2" : "G3", x, y, z, i: cx - this.x, j: cy - this.y, f, ...(tag ? { tag } : {}) });
    this.x = x;
    this.y = y;
    this.z = z;
  }
}
