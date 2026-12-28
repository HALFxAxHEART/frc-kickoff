/**
 * The CAM's height map must match the checker's material model of the program AS WRITTEN. A cutout from the 5090 gearbox
 * plate's isogrid where it did not: the map stamped unrounded moves, one rim cell came out cut in the map and uncut in
 * the program, and the planner dropped 17.8 degrees into it ("air"). The whole plate was then refused.
 */
import { describe, expect, test } from "bun:test";
import { MATERIALS } from "../materials";
import { TOOL } from "../machine";
import type { Loop } from "../report";
import { checkDescents, parseGcode } from "../verify/gcode";
import type { ProgramSpec } from "../verify/spec";
import { PathBuilder } from "./builder";
import { tessellateLoop, translate, wound } from "./geom";
import { clearRegion } from "./ops";
import { post } from "./post";

const CUTOUT: Loop = {"segments":[{"kind":"arc","a":[13.5015,3.9971],"b":[13.3773,4.1082],"center":[13.5015,4.1221],"ccw":false},{"kind":"arc","a":[13.3773,4.1082],"b":[13.2464,4.3568],"center":[12.98,4.0577],"ccw":true},{"kind":"arc","a":[13.2464,4.3568],"b":[13.221,4.5129],"center":[13.3292,4.4504],"ccw":false},{"kind":"line","a":[13.221,4.5129],"b":[13.3339,4.7085]},{"kind":"arc","a":[13.3339,4.7085],"b":[13.4417,4.7702],"center":[13.4417,4.6452],"ccw":false},{"kind":"line","a":[13.4417,4.7702],"b":[13.5592,4.7702]},{"kind":"arc","a":[13.5592,4.7702],"b":[13.6665,4.7077],"center":[13.5583,4.6452],"ccw":false},{"kind":"line","a":[13.6665,4.7077],"b":[13.9685,4.1846]},{"kind":"arc","a":[13.9685,4.1846],"b":[13.8703,3.9975],"center":[13.8603,4.1221],"ccw":false},{"kind":"line","a":[13.8703,3.9975],"b":[13.8603,3.9971]},{"kind":"line","a":[13.8603,3.9971],"b":[13.5015,3.9971]}],"area":0.4106,"bbox":[13.2042,3.9971,13.9852,4.7702]};

describe("height map against the written program", () => {
  test("isogrid cutout re-entry never drops steeply into material a rounding left standing", () => {
    const mat = { ...MATERIALS.al6061, doc: 0.03 };
    const b = new PathBuilder(mat.feed, mat.feed);
    // where the bit was after the cutout before this one: it decides where each ring starts
    b.travelTo(15.125, 5.2688);
    const region = wound(translate(tessellateLoop(CUTOUT), 0.645, 0.6462), true);
    expect(clearRegion({ b, mat }, [region], -0.262, "cutout").ok).toBe(true);
    const gcode = post(b.items, { comments: [], rpm: mat.rpm, parkY: 6.25 }).gcode;
    // only the fields the descent check reads
    const spec = { stock: { x: 27.25, y: 6.25 }, toolRadius: TOOL.radius, rampAngleDeg: mat.rampAngleDeg } as ProgramSpec;
    const errors: string[] = [];
    checkDescents(parseGcode(gcode), spec, errors);
    expect(errors).toEqual([]);
  });
});
