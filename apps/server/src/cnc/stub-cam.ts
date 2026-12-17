/**
 * STUB rules + CAM. Real ones: `checkPart` / `generateCam` in packages/shared/src/cnc (branch cnc-cam).
 * The lead swaps this module out by changing the one import in engine.ts. It follows the same signatures
 * (types.ts) and returns plausible data so the pipeline, page and spec sheet can be built and tested.
 * Its G-code is NOT safe to run on a machine: it only draws the outline at the right depth.
 */
import type {
  CamOptions,
  CamResult,
  CheckResult,
  Finding,
  GeometryReport,
  MaterialId,
  Point2,
  Segment,
  ToolpathPreview,
  Verdict,
} from "@frckickoff/shared";

function tessellate(segments: Segment[]): Point2[] {
  const pts: Point2[] = [];
  for (const seg of segments) {
    if (seg.kind === "line") {
      pts.push(seg.a);
      continue;
    }
    const [cx, cy] = seg.center;
    const r = Math.hypot(seg.a[0] - cx, seg.a[1] - cy);
    const a0 = Math.atan2(seg.a[1] - cy, seg.a[0] - cx);
    let a1 = Math.atan2(seg.b[1] - cy, seg.b[0] - cx);
    if (seg.ccw && a1 <= a0) a1 += Math.PI * 2;
    if (!seg.ccw && a1 >= a0) a1 -= Math.PI * 2;
    const steps = Math.max(2, Math.ceil(Math.abs(a1 - a0) / (Math.PI / 24)));
    for (let i = 0; i < steps; i++) {
      const t = a0 + ((a1 - a0) * i) / steps;
      pts.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
    }
  }
  if (pts.length > 0) pts.push(pts[0] as Point2);
  return pts;
}

function circle(center: Point2, d: number): Point2[] {
  const pts: Point2[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * Math.PI * 2;
    pts.push([center[0] + (d / 2) * Math.cos(t), center[1] + (d / 2) * Math.sin(t)]);
  }
  return pts;
}

export function checkPart(report: GeometryReport, material: MaterialId): CheckResult {
  const findings: Finding[] = [];
  const add = (f: Partial<Finding> & Pick<Finding, "code" | "severity" | "message">) =>
    findings.push({ fix: null, rule: null, at: null, featureId: null, ...f });
  if (report.status === "unreadable") {
    add({
      code: "unreadable",
      severity: "error",
      message: "We couldn't read this file.",
      fix: "Export a STEP (AP214/AP242) of one part from Onshape and upload that.",
    });
  }
  for (const b of report.blockers) {
    add({ code: `blocked_${b.code}`, severity: "error", message: b.detail, fix: "Change the part so every cut goes straight down from the top face." });
  }
  const isTube = material === "al6061_tube";
  if (report.kind === "plate" && isTube) {
    add({ code: "material_mismatch", severity: "error", message: "This is a flat plate but the material says box tube.", fix: "Pick a plate material, or upload a tube." });
  }
  if (report.kind === "tube" && !isTube) {
    add({ code: "material_mismatch", severity: "error", message: "This is a box tube but the material says plate.", fix: "Pick \"6061 box tube (tube jig)\"." });
  }
  if (report.plate) {
    for (const h of report.plate.features.holes) {
      if (h.diameter < 0.14) {
        add({ code: "hole_too_small", severity: "error", message: `Hole ${h.id} is ${h.diameter.toFixed(3)} in, too small for the 1/8 in bit.`, fix: "Drill it by hand after cutting.", at: h.center, featureId: h.id });
      }
    }
    for (const c of report.plate.features.insideCorners) {
      if (c.radius < 0.0625) {
        add({ code: "inside_corner_too_sharp", severity: "error", message: `Inside corner on ${c.featureId} is sharp (R${c.radius.toFixed(3)} in).`, fix: "Fillet it to at least 0.10 in.", at: c.at, featureId: c.featureId });
      } else if (c.radius < 0.1) {
        add({ code: "inside_corner_small", severity: "warning", message: `Inside corner on ${c.featureId} is R${c.radius.toFixed(3)} in.`, fix: "Fillet it to at least 0.10 in.", at: c.at, featureId: c.featureId });
      }
    }
  }
  const verdict: Verdict = findings.some((f) => f.severity === "error")
    ? "cannot_machine"
    : findings.some((f) => f.severity === "warning")
      ? "warnings"
      : "pass";
  return { verdict, findings };
}

export function generateCam(report: GeometryReport, options: CamOptions): CamResult {
  const plate = report.plate;
  if (!plate) {
    return { ok: false, findings: [], stock: { kind: "tube", x: 0, y: 0, z: 0, partOffset: [0, 0] }, programs: [], preview: [] };
  }
  const band = 0.375 + 0.25;
  const up = (v: number) => Math.ceil(v * 4) / 4;
  const [w, h] = [report.size[0], report.size[1]];
  const stock = { kind: "sheet" as const, x: up(w + 2 * band), y: up(h + 2 * band), z: plate.thickness, partOffset: [band, band] as Point2 };
  const [ox, oy] = stock.partOffset;
  const shift = (p: Point2): Point2 => [p[0] + ox, p[1] + oy];
  const outline = tessellate(plate.outline.segments).map(shift);
  const holes = plate.features.holes.map((hole) => circle(hole.center, hole.diameter).map(shift));
  const preview: ToolpathPreview = {
    stock: { x: stock.x, y: stock.y },
    clampBand: 0.375,
    partOutline: [outline],
    cuts: [
      ...holes.map((path) => ({ kind: "hole" as const, path })),
      { kind: "profile" as const, path: outline },
    ],
    rapids: [],
  };
  const lines = ["%", `(STUB ${options.jobName} - NOT FOR THE MACHINE)`, "G17 G20 G90", "G54", "G53 G0 Z0", "M3 S18000", "M7", "M8"];
  const z = -(plate.thickness + 0.012);
  if (outline[0]) lines.push(`G0 X${outline[0][0].toFixed(4)} Y${outline[0][1].toFixed(4)}`, "G0 Z0.25", `G1 Z${z.toFixed(4)} F10`);
  for (const p of outline.slice(1)) lines.push(`G1 X${p[0].toFixed(4)} Y${p[1].toFixed(4)} F24`);
  lines.push("G53 G0 Z0", "M5", "M9", "M30", "%");
  const cutLen = outline.reduce((s, p, i) => (i === 0 ? 0 : s + Math.hypot(p[0] - (outline[i - 1]?.[0] ?? 0), p[1] - (outline[i - 1]?.[1] ?? 0))), 0);
  return {
    ok: true,
    findings: [],
    stock,
    programs: [
      {
        setup: "plate",
        filename: `${options.jobName}.ngc`,
        gcode: lines.join("\n") + "\n",
        setupNotes: ["Clamp the sheet with the edge clamps.", "Zero X/Y at the front-left corner of the stock and Z on top of the stock with the touch probe."],
        stats: { minutes: Math.max(1, cutLen / 24), cutLengthIn: cutLen, minZ: z, maxFeedIpm: 24, lines: lines.length },
      },
    ],
    preview: [preview],
  };
}
