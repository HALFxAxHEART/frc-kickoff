/**
 * The 5090 CAD Standards turned into checks: GeometryReport (facts) + material -> findings + verdict.
 * Rule text comes from /workspace/frc-2027/cad-standards/cad-standards.html (section numbers there).
 * Every threshold lives here. error = can't be machined as drawn (always with a fix).
 */
import { CLAMPS as C, MACHINE, MIN_HOLE_DIAMETER, TOOL } from "./machine";
import { MATERIALS } from "./materials";
import type { Blocker, Cutout, Features, GeometryReport, Hole, Point2, Web } from "./report";
import type { CheckPart, CheckResult, Finding, MaterialId, Severity, Verdict } from "./types";

const S2 = "CAD Standards §2 Hardware & holes";
const S3 = "CAD Standards §3 Stock material";
const S4 = "CAD Standards §4 Pocketing";

/** Bearing bore (FR8) diameter and tolerance for recognising it. Standards §2: 1.125". */
const BEARING_DIA = 1.125;
const BEARING_TOL = 0.01;

/** Standard free-fit / rivet diameters, ±0.003. Standards §2 table. */
const STANDARD_HOLES: { d: number; name: string }[] = [
  { d: 0.201, name: "0.201 (#7: free fit for 10-32, tap drill for 1/4-20)" },
  { d: 0.266, name: "0.266 (H, 1/4-20 clearance)" },
  { d: 0.177, name: "0.177 (#16, 8-32 clearance)" },
  { d: 0.196, name: "0.196 (#9, 3/16 rivet)" },
  { d: 0.166, name: "0.166 (#19, 5/32 rivet)" },
];
const TAP_DRILLS: { d: number; name: string }[] = [{ d: 0.159, name: "10-32 tap drill (#21)" }];
const HOLE_TOL = 0.003;
/** The 8-32 tap drill: smaller than the bit can cut, so it is always a hand-drilled hole, which is a normal thing to want (info, not an error). */
const TAP_8_32 = { d: 0.136, name: "8-32 tap drill (#29)" } as const;
/** Holes at or above this are shafts / bearings / motors, not bolt sizes, so no standard-size warning. DERIVED: the table only lists fasteners up to 1/4-20. */
const BOLT_SIZE_MAX = 0.3;

/** Web minimums, Standards §4. */
const WEB_MIN = { rib: 0.14, border: 0.125, ring: 0.2, boss: 0.3 } as const;
/** Anything thinner than this tears or snaps (DERIVED: lead's brief, "any web < 0.06 -> error"). */
const WEB_BREAK = 0.06;
const WEB_EPS = 0.0005;
/** tolerance on the web between two bolt holes (see classifyWeb) */
const BOLT_PITCH_TOL = 0.005;

const FLOOR_MIN = 0.03;

function f(
  code: string,
  severity: Severity,
  message: string,
  fix: string | null,
  rule: string | null,
  at: Point2 | null = null,
  featureId: string | null = null,
): Finding {
  return { code, severity, message, fix, rule, at, featureId };
}

const n3 = (x: number): string => x.toFixed(3);
const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol;

function blockerFinding(b: Blocker): Finding {
  const at: Point2 | null = b.at ? [b.at[0], b.at[1]] : null;
  const code = `not_machinable_${b.code}`;
  const rule = "CAD Standards §4 (2.5D: all features cut from the top face)";
  switch (b.code) {
    case "side_feature":
      return f(code, "error", `Can't machine this: ${b.detail}. The router only cuts straight down from the top.`, "Drill it by hand after cutting, or make it a separate bracket.", rule, at);
    case "non_planar_face": {
      const conical = /conical|countersink/.test(b.detail);
      const blind = /blind or tapered/.test(b.detail);
      const engrave = /blind pocket/.test(b.detail);
      const fix = engrave
        ? "Engrave only on the OUTSIDE of a tube wall, 0.01 to 0.03 in deep (and at least 0.03 in less than the wall), away from the edge of the face. Or cut it all the way through the wall."
        : conical
        ? "Make it a plain straight hole with no countersink, and countersink it by hand after cutting."
        : blind
          ? "Make it a through hole or cutout in the tube wall (the router cuts the whole wall), a shallow engraving (0.01 to 0.03 in deep) on the outside, or leave it off and do it by hand."
          : "Remove the 3D fillet/chamfer from the model, or deburr the edge by hand after cutting.";
      return f(code, "error", `Can't machine this: ${b.detail}. The router can't cut curved 3D surfaces such as fillets, cones or domes.`, fix, rule, at);
    }
    case "angled_face": {
      const angledHole = /hole or round at an angle/.test(b.detail);
      return f(code, "error", `Can't machine this: ${b.detail}. The router only cuts walls that go straight down.`, angledHole ? "Make the hole go straight in, square to the face, or drill it at an angle by hand after cutting." : "Remove the chamfer or draft, or deburr the edge by hand after cutting.", rule, at);
    }
    case "undercut":
      return f(code, "error", `Can't machine this: ${b.detail}. The bit can't reach material hidden under an overhang.`, "Remove the undercut, or split the part in two so each piece is open from the top.", rule, at);
    case "two_sided":
      return f(code, "error", `Can't machine this: ${b.detail}. Features open to both the top and the bottom need the plate flipped.`, "Split it into two parts, or move all the pockets to one side.", rule, at);
    case "multiple_bodies":
      return f(code, "error", `The file has more than one body (${b.detail}).`, "Export one part at a time (one solid per STEP file).", rule, at);
    case "no_solid":
      return f(code, "error", `The file has no solid body (${b.detail}).`, "Export a solid part (not just surfaces or sketches) as a STEP file from Onshape.", rule, at);
    case "not_plate_or_tube":
      return f(code, "error", `This isn't a flat plate or a box tube (${b.detail}).`, "Make it from flat plate or 2x1 / 1x1 tube, or split it into flat parts.", rule, at);
  }
}

interface FeatureScope {
  features: Features;
  /** "" for a plate, "top face: " etc. for tube faces */
  prefix: string;
  thickness: number;
}

function cutoutById(features: Features, id: string): Cutout | undefined {
  return features.cutouts.find((c) => c.id === id);
}

function holeById(features: Features, id: string): Hole | undefined {
  return features.holes.find((h) => h.id === id);
}

function checkHoles(scope: FeatureScope, spot: boolean, out: Finding[]): void {
  for (const h of scope.features.holes) {
    const d = h.diameter;
    const p = scope.prefix;
    if (h.bottomDepth > scope.thickness + 0.002) {
      out.push(f("hole_deeper_than_part", "error", `${p}Hole ${h.id} is ${n3(h.bottomDepth)} in deep but the part is only ${n3(scope.thickness)} in thick.`, "Make the hole no deeper than the part is thick.", S2, h.center, h.id));
    }
    if (d < MIN_HOLE_DIAMETER && near(d, TAP_8_32.d, HOLE_TOL)) {
      out.push(f("hole_tap_drill", "info", `${p}Hole ${h.id} is Ø${n3(d)} in, the ${TAP_8_32.name}. The 1/8 in bit can't cut a hole that small (smallest Ø${MIN_HOLE_DIAMETER}), so it is drilled by hand.`, spot ? "Drill and tap it by hand. The G-code marks the spot with a shallow mark." : "Drill and tap it by hand after cutting.", S2, h.center, h.id));
      continue;
    }
    if (d < MIN_HOLE_DIAMETER) {
      out.push(
        f("hole_too_small", "error", `${p}Hole ${h.id} is Ø${n3(d)} in, too small for the 1/8 in bit (smallest hole is Ø${MIN_HOLE_DIAMETER}).`,
          spot ? "Drill it by hand. The G-code spots the position with a shallow mark so you can start the drill there." : "Drill it by hand after cutting (turn on 'spot small holes' to have the G-code mark the spot).",
          S2, h.center, h.id),
      );
      continue;
    }
    if (near(d, BEARING_DIA, BEARING_TOL)) continue;
    if (d >= BOLT_SIZE_MAX) continue;
    const std = STANDARD_HOLES.find((s) => near(d, s.d, HOLE_TOL));
    if (std) continue;
    const tap = TAP_DRILLS.find((s) => near(d, s.d, HOLE_TOL));
    if (tap) {
      out.push(f("hole_tap_drill", "info", `${p}Hole ${h.id} is Ø${n3(d)} in, a ${tap.name}.`, "Tap it after cutting.", S2, h.center, h.id));
      continue;
    }
    if (d >= 0.1465 && d <= 0.1525) {
      out.push(f("hole_10_24", "warning", `${p}Hole ${h.id} is Ø${n3(d)} in, the 10-24 tap drill. We don't use 10-24.`, "Use 10-32: Ø0.159 to tap, or Ø0.201 for a free fit.", S2, h.center, h.id));
      continue;
    }
    if (d >= 0.186 && d <= 0.1945) {
      out.push(f("hole_close_fit", "warning", `${p}Hole ${h.id} is Ø${n3(d)} in, a close-fit hole. Standards say always use free-fit holes.`, "Use Ø0.201 free fit and add a dowel, slot or tab if you need alignment.", S2, h.center, h.id));
      continue;
    }
    // only suggest sizes the bit can actually cut
    const closest = [...STANDARD_HOLES, ...TAP_DRILLS].filter((c) => c.d >= MIN_HOLE_DIAMETER).reduce((best, s) => (Math.abs(s.d - d) < Math.abs(best.d - d) ? s : best));
    out.push(f("hole_nonstandard", "warning", `${p}Hole ${h.id} is Ø${n3(d)} in, not a standard size. The closest standard is ${closest.name}.`, `Change it to Ø${n3(closest.d)}, or ask a mentor if you really need this size.`, S2, h.center, h.id));
  }
}

/** A sharp corner with a void angle above this still lets a mating part seat (the bit leaves < ~0.01 in). Lead's rule. */
const SQUARE_CORNER_MAX_ANGLE = 100;
/** Material the bit leaves at a sharp corner is e = r (1 / sin(a/2) - 1); below this it is not worth mentioning. */
const ROUNDING_INFO_MIN = 0.003;

/** Depth of material left in a sharp corner of void angle `angleDeg` by a bit of radius `TOOL.radius`. */
export function cornerLeftDepth(angleDeg: number): number {
  return TOOL.radius * (1 / Math.sin((angleDeg * Math.PI) / 360) - 1);
}

function checkCorners(scope: FeatureScope, out: Finding[]): void {
  type Worst = { count: number; radius: number; at: Point2; e: number };
  type Group = { error?: Worst; rounded?: Worst; small?: Worst };
  const groups = new Map<string, Group>();
  const bump = (g: Group, key: keyof Group, radius: number, at: Point2, e: number): void => {
    const cur = g[key];
    if (!cur) g[key] = { count: 1, radius, at, e };
    else {
      cur.count++;
      if (radius < cur.radius || e > cur.e) {
        cur.radius = Math.min(cur.radius, radius);
        if (e >= cur.e) {
          cur.e = e;
          cur.at = at;
        }
      }
    }
  };
  for (const c of scope.features.insideCorners) {
    const g = groups.get(c.featureId) ?? {};
    groups.set(c.featureId, g);
    if (c.radius < TOOL.radius - 1e-6) {
      if (c.angleDeg <= SQUARE_CORNER_MAX_ANGLE) bump(g, "error", c.radius, c.at, 0);
      else {
        const e = cornerLeftDepth(c.angleDeg);
        if (e >= ROUNDING_INFO_MIN) bump(g, "rounded", c.radius, c.at, e);
      }
    } else if (c.radius < 0.1 - 1e-6) bump(g, "small", c.radius, c.at, 0);
  }
  for (const [id, g] of groups) {
    const cut = cutoutById(scope.features, id);
    const router = cut && (cut.hint === "hex" || cut.hint === "rounded_hex" || cut.hint === "spline");
    const what = id === "outline" ? "the outline" : id;
    const many = (n: number): string => (n > 1 ? ` (${n} corners, worst shown)` : "");
    if (g.error) {
      if (router) {
        out.push(f("router_fit_corners", "info", `${scope.prefix}${what}: corners come out R${TOOL.radius} (the bit radius). Check the fit on the test coupon.`, null, S2, g.error.at, id));
      } else {
        out.push(f("inside_corner_too_sharp", "error", `${scope.prefix}Inside corner in ${what} has radius ${n3(g.error.radius)} in${many(g.error.count)}. The 1/8 in bit leaves R${TOOL.radius} at least, so this can't be cut as drawn.`, "Fillet it to at least 0.10 in. If a square part has to fit in the corner, add a dog-bone relief instead.", S4, g.error.at, id));
      }
    }
    if (g.rounded && !router) {
      out.push(f("inside_corner_rounded", "info", `${scope.prefix}Corner in ${what} comes out slightly rounded (leaves about ${g.rounded.e.toFixed(3)} in)${many(g.rounded.count)}.`, null, S4, g.rounded.at, id));
    }
    if (g.small) {
      out.push(f("inside_corner_small", "warning", `${scope.prefix}Inside corner in ${what} has radius ${n3(g.small.radius)} in${many(g.small.count)}. The standard is 0.10 in or more (the bit's own radius, ${TOOL.radius}, is the hard limit).`, "Fillet it to 0.10 in or more: stronger and faster to cut.", S4, g.small.at, id));
    }
  }
}

type WebClass = "border" | "ring" | "boss" | "rib";
const WEB_NAME: Record<WebClass, string> = { border: "border around the edge", ring: "ring around a bearing bore", boss: "boss around a bolt hole", rib: "rib" };

/**
 * Classify one web. A web can fall under several rules (a bolt hole close to the edge is both a
 * border and a boss): we apply the strictest that applies. DERIVED: the standards list the numbers
 * separately; a boss exists so the head/washer sits on metal, which is the harder requirement.
 */
function classifyWeb(features: Features, w: Web): { cls: WebClass; need: number; tol: number } {
  const hits: WebClass[] = [];
  const [a, b] = w.between;
  const ids = [a, b];
  if (ids.includes("outline")) hits.push("border");
  for (const id of ids) {
    const h = holeById(features, id);
    if (!h) continue;
    if (near(h.diameter, BEARING_DIA, BEARING_TOL)) hits.push("ring");
    else if (h.diameter >= 0.16 && h.diameter <= 0.27) hits.push("boss");
  }
  if (hits.length === 0) hits.push("rib");
  let best: WebClass = hits[0] as WebClass;
  for (const c of hits) if (WEB_MIN[c] > WEB_MIN[best]) best = c;
  // Two 0.201 holes on the 1/2 in grid leave 0.299 between them: exactly what the standards ask for the hole pitch, so a
  // web between two bolt holes gets 0.005 of tolerance (review M5).
  const bothBolt = ids.every((id) => {
    const h = holeById(features, id);
    return h !== undefined && h.diameter >= 0.16 && h.diameter <= 0.27;
  });
  return { cls: best, need: WEB_MIN[best], tol: bothBolt ? BOLT_PITCH_TOL : WEB_EPS };
}

function checkWebs(scope: FeatureScope, out: Finding[]): void {
  for (const w of scope.features.webs) {
    const { cls, need, tol } = classifyWeb(scope.features, w);
    const at: Point2 = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
    const between = `${w.between[0]} and ${w.between[1]}`;
    const id = w.between[0] === "outline" ? w.between[1] : w.between[0];
    if (w.width < WEB_BREAK) {
      out.push(f("web_breaks", "error", `${scope.prefix}The ${WEB_NAME[cls]} between ${between} is only ${n3(w.width)} in thick. It will tear or snap when cut.`, `Move the features apart or remove the wall (need at least ${need} in; ${WEB_BREAK} in is the absolute floor).`, S4, at, id));
    } else if (w.width < need - tol) {
      out.push(f(`web_${cls}_thin`, "warning", `${scope.prefix}The ${WEB_NAME[cls]} between ${between} is ${n3(w.width)} in thick; the standard is at least ${need} in.`, `Move the features apart or enlarge the ${cls === "border" ? "border" : cls} to ${need} in.`, S4, at, id));
    }
  }
}

function checkPockets(scope: FeatureScope, material: MaterialId, out: Finding[]): void {
  for (const p of scope.features.pockets) {
    const at: Point2 = [(p.boundary.bbox[0] + p.boundary.bbox[2]) / 2, (p.boundary.bbox[1] + p.boundary.bbox[3]) / 2];
    if (material === "polycarbonate") {
      out.push(f("pocket_in_polycarbonate", "warning", `${scope.prefix}Pocket ${p.id} is cut in polycarbonate. The standards say don't pocket polycarb.`, "Make it a through cutout, or leave the polycarbonate solid.", S4, at, p.id));
    }
    if (p.depth > TOOL.maxCutDepth) {
      out.push(f("pocket_too_deep", "error", `${scope.prefix}Pocket ${p.id} is ${n3(p.depth)} in deep. The bit's cutting length limits depth to ${TOOL.maxCutDepth} in.`, "Make the pocket shallower, or cut the part from thinner stock.", S4, at, p.id));
    }
    if (p.depth > scope.thickness + 0.002) {
      out.push(f("pocket_deeper_than_part", "error", `${scope.prefix}Pocket ${p.id} is ${n3(p.depth)} in deep but the part is only ${n3(scope.thickness)} in thick.`, "Make the pocket shallower than the part is thick.", S4, at, p.id));
    }
    const floor = scope.thickness - p.depth;
    if (floor < FLOOR_MIN - WEB_EPS && floor >= 0) {
      out.push(f("pocket_floor_thin", "warning", `${scope.prefix}Pocket ${p.id} leaves a floor of only ${n3(floor)} in.`, `Make the pocket shallower (floor of ${FLOOR_MIN} in or more) or cut it all the way through.`, S4, at, p.id));
    }
  }
}

function plateStockThickness(material: MaterialId, t: number, out: Finding[]): void {
  const spec = MATERIALS[material];
  const ok = spec.stockThicknesses.some((s) => near(t, s, spec.thicknessTolerance));
  if (!ok) {
    const list = spec.stockThicknesses.map((s) => s.toString()).join(", ");
    out.push(f("thickness_nonstock", "warning", `Thickness ${n3(t)} in is not a stock size for ${spec.label} (stock: ${list} in).`, "Design for a stock thickness, or check with a mentor that we can get this one.", S3));
  }
}

function checkPlate(report: GeometryReport, material: MaterialId, spot: boolean, out: Finding[]): void {
  const plate = report.plate;
  if (!plate) return;
  if (MATERIALS[material].form !== "plate") {
    out.push(f("material_mismatch", "error", `This is a flat plate, but the material is ${MATERIALS[material].label}.`, "Pick a plate material (6061 plate, polycarbonate, HDPE/UHMW, Delrin or plywood/MDF), or upload a box-tube part.", S3));
    return;
  }
  const t = plate.thickness;
  if (t > TOOL.maxCutDepth) {
    out.push(f("thickness_too_thick", "error", `Thickness ${n3(t)} in is more than the ${TOOL.maxCutDepth} in the bit can cut (3/4 in flute).`, "Use thinner stock.", S3));
  }
  plateStockThickness(material, t, out);

  // size: part + clamp band + gap must fit the 46 x 48 wasteboard
  const [x0, y0, x1, y1] = plate.outline.bbox;
  const w = x1 - x0;
  const h = y1 - y0;
  const margin = 2 * (C.band + C.partGap);
  const maxW = MACHINE.maxStockX - margin;
  const maxH = MACHINE.maxStockY - margin;
  if (w > maxW + 1e-9 || h > maxH + 1e-9) {
    const rotated = h <= maxW + 1e-9 && w <= maxH + 1e-9;
    out.push(f("part_too_big", "error", `The part is ${n3(w)} x ${n3(h)} in. With the clamp band it needs a ${n3(w + margin)} x ${n3(h + margin)} in sheet, but the machine takes ${MACHINE.maxStockX} x ${MACHINE.maxStockY} in (largest part ${maxW} x ${maxH} in).`,
      rotated ? "Rotate the part 90° in the sketch so the long side runs along the 48 in direction." : `Split it into two parts that each fit in ${maxW} x ${maxH} in.`, "CAD Standards §7 (fits our machines)", null));
  }
  const f1: Features = plate.features;
  const scope: FeatureScope = { features: f1, prefix: "", thickness: t };
  checkHoles(scope, spot, out);
  checkCorners(scope, out);
  checkWebs(scope, out);
  checkPockets(scope, material, out);
}

function checkTube(report: GeometryReport, material: MaterialId, spot: boolean, out: Finding[]): void {
  const tube = report.tube;
  if (!tube) return;
  if (material !== "al6061_tube") {
    out.push(f("material_mismatch", "error", `This is a box tube, but the material is ${MATERIALS[material].label}.`, "Pick '6061 box tube' as the material, or upload a flat plate part.", S3));
    return;
  }
  const dims = [tube.width, tube.height].sort((a, b) => b - a);
  const is2x1 = near(dims[0] as number, 2, 0.02) && near(dims[1] as number, 1, 0.02);
  const is1x1 = near(dims[0] as number, 1, 0.02) && near(dims[1] as number, 1, 0.02);
  if (!is2x1 && !is1x1) {
    out.push(f("tube_profile", "warning", `Tube profile is ${n3(tube.width)} x ${n3(tube.height)} in. We stock 2x1 and 1x1 6061 tube.`, "Use 2x1 or 1x1 tube, or ask a mentor on day 1 about off-standard stock.", S3));
  }
  if (tube.wall > 0.125 + 0.002) {
    out.push(f("tube_wall_thick", "warning", `Tube wall is ${n3(tube.wall)} in. The standards use 1/16 or 1/8 in wall.`, "Use 1/16 or 1/8 in wall tube.", S3));
  }
  if (tube.length > MACHINE.maxTubeLength) {
    out.push(f("part_too_big", "error", `Tube is ${n3(tube.length)} in long. The tube jig holds at most ${MACHINE.maxTubeLength} in in one setup.`, "Cut the tube shorter, or split the part into two tubes.", "CAD Standards §7 (fits our machines)"));
  }
  if (tube.ends !== "square" || tube.endFeatures > 0) {
    out.push(f("tube_ends", "warning", tube.ends !== "square" ? "The tube has angled or non-square ends." : `The tube has ${tube.endFeatures} feature(s) on its end faces.`, "Saw the ends square / drill end features by hand. The router only cuts the faces.", S3));
  }
  if (tube.faces.length > 1) {
    const names = tube.faces.map((fc) => fc.face).join(", ");
    out.push(f("tube_multi_face", "info", `Features on ${tube.faces.length} faces (${names}). The G-code has one program per face; flip the tube between them (zero stays on the tube board, no re-zero).`, null, S3));
  }
  for (const face of tube.faces) {
    const scope: FeatureScope = { features: face.features, prefix: `${face.face} face: `, thickness: tube.wall };
    checkHoles(scope, spot, out);
    checkCorners(scope, out);
    checkWebs(scope, out);
    checkPockets(scope, material, out);
    for (const h of face.features.holes) {
      // Only bolt-size holes need the 1/2 in grid (pre-drilled tube); lightening holes can sit anywhere.
      if (h.diameter >= BOLT_SIZE_MAX) continue;
      const k = h.center[0] / 0.5;
      if (Math.abs(k - Math.round(k)) * 0.5 > 0.01) {
        out.push(f("tube_off_grid", "warning", `${face.face} face: hole ${h.id} is at ${n3(h.center[0])} in along the tube, off the 1/2 in grid.`, "Move it onto the 1/2 in grid so pre-drilled tube works.", S3, h.center, h.id));
      }
    }
  }
}

/** Findings of one kind that repeat across many features (a tube with 88 hole-to-hole webs) collapse into one line with a count. */
const GROUP_MIN = 3;
const GROUPABLE = /^(hole_nonstandard|hole_tap_drill|hole_10_24|hole_close_fit|web_[a-z]+_thin|tube_off_grid)$/;
const FACE_PREFIX = /^([a-z]+ face: )/;

export function groupRepeats(findings: Finding[]): Finding[] {
  const groups = new Map<string, Finding[]>();
  for (const x of findings) {
    if (x.severity === "error" || !GROUPABLE.test(x.code)) continue;
    const key = `${x.code}|${FACE_PREFIX.exec(x.message)?.[1] ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const drop = new Set<Finding>();
  const merged = new Map<Finding, Finding>();
  for (const list of groups.values()) {
    if (list.length < GROUP_MIN) continue;
    const first = list[0] as Finding;
    const ids = list.map((x) => x.featureId).filter((id): id is string => id !== null);
    const shown = ids.slice(0, 8).join(", ");
    const more = ids.length > 8 ? ` and ${ids.length - 8} more` : "";
    merged.set(first, { ...first, message: `${first.message} The same problem is on ${list.length - 1} more feature${list.length === 2 ? "" : "s"} (${list.length} in all: ${shown}${more}).` });
    for (const x of list.slice(1)) drop.add(x);
  }
  return findings.filter((x) => !drop.has(x)).map((x) => merged.get(x) ?? x);
}

const rank: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function verdictOf(findings: Finding[]): Verdict {
  if (findings.some((x) => x.severity === "error")) return "cannot_machine";
  if (findings.some((x) => x.severity === "warning")) return "warnings";
  return "pass";
}

/** Options the server can pass; spotSmallHoles only changes the wording of the small-hole fix. */
export function checkPartWith(report: GeometryReport, material: MaterialId, opts: { spotSmallHoles: boolean }): CheckResult {
  const out: Finding[] = [];
  if (report.status === "unreadable") {
    out.push(f("unreadable", "error", `Couldn't read this file${report.error ? `: ${report.error}` : "."}`, "Export a STEP file (AP214 or AP242) of ONE part from Onshape and upload that.", null));
    return { verdict: "cannot_machine", findings: out };
  }
  if (report.kind === "not_machinable" || report.kind === "unknown") {
    for (const b of report.blockers) out.push(blockerFinding(b));
    if (report.blockers.length === 0) out.push(f("not_machinable_unknown", "error", "This part can't be machined as one 2.5D job.", "Make it from flat plate or box tube, with every feature cut from the top.", null));
  } else if (report.kind === "plate") {
    checkPlate(report, material, opts.spotSmallHoles, out);
  } else {
    checkTube(report, material, opts.spotSmallHoles, out);
  }
  // stable order: errors first, then warnings, then info; keep report order inside a group
  const sorted = groupRepeats(out).map((x, i) => ({ x, i })).sort((a, b) => rank[a.x.severity] - rank[b.x.severity] || a.i - b.i).map((e) => e.x);
  return { verdict: verdictOf(sorted), findings: sorted };
}

export const checkPart: CheckPart = (report, material) => checkPartWith(report, material, { spotSmallHoles: false });


