import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { CLAMP_CHECK, DEFAULT_FONT, FONTS, LEGACY_VENDOR_LABELS, PLUG_HOLE_FROM_END, PLUG_WALL_HOLE, plugFor, TEXT_CLEAR_DEFAULT, vendorTube } from "@frckickoff/shared";
import type { FontId, GeometryReport, JobOrigin, MaterialId, Point2, ToolpathPreview, Verdict } from "@frckickoff/shared";
import { feedRow } from "./feeds";
import { MATERIAL_LABELS, type CamSummary, type StoredCheck } from "./model";

/** Spec sheet PDF, pure JS (pdf-lib, standard fonts, no browser). Designed to read in black and white. */

const PAGE_W = 612;
const PAGE_H = 792;
const M = 42;
const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.35, 0.35, 0.35);
const LIGHT = rgb(0.75, 0.75, 0.75);

export interface SpecInput {
  jobName: string;
  displayFilename: string;
  material: MaterialId;
  createdAt: Date;
  report: GeometryReport;
  check: StoredCheck;
  cam: CamSummary | null;
  iso: Uint8Array | null;
  top: Uint8Array | null;
  /** phase 6: set for lightened plates and generated tubes */
  origin?: JobOrigin | null;
  /** name of the plate a lightened job was made from (null when unknown) */
  sourceName?: string | null;
}

export const VERDICT_TEXT: Record<Verdict, { label: string; line: string }> = {
  pass: { label: "PASS", line: "This part can be cut as drawn." },
  warnings: { label: "WARNINGS", line: "This part can be cut, but read the notes below first." },
  cannot_machine: { label: "CAN'T MACHINE", line: "This part can't be cut as drawn. Fix the errors below and upload it again." },
};

/** Standard PDF fonts only cover Latin-1: swap the few symbols we use and drop the rest. */
export function pdfText(s: string): string {
  const map: Record<string, string> = { "≥": ">=", "≤": "<=", "→": "->", "–": "-", "—": "-", "’": "'", "‘": "'", "“": '"', "”": '"', "•": "-", "…": "...", "⌀": "Dia ", "×": "x" };
  let out = "";
  for (const ch of s) {
    const code = ch.codePointAt(0) ?? 0;
    if (map[ch]) out += map[ch];
    else if ((code >= 32 && code < 127) || (code >= 161 && code <= 255)) out += ch;
    else if (ch === "\n") out += " ";
    else out += "?";
  }
  return out;
}

function fmtIn(v: number): string {
  return `${(Math.round(v * 1000) / 1000).toString()}`;
}

function fmtMinutes(min: number): string {
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** "under 1 min" or "about 12 min" (never "about under 1 min") */
export function runTimeText(min: number): string {
  return min < 1 ? "under 1 min" : `about ${fmtMinutes(min)}`;
}

const PLATE_PATTERN_NAMES: Record<string, string> = { truss: "truss", isogrid: "isogrid", hex: "honeycomb", radial: "radial spokes", circles: "round holes", slots: "slots", diamonds: "diamond lattice", x_truss: "X-truss", chevrons: "chevron bands", alt_triangles: "alternating triangles", double_triangles: "double triangles", nested_triangles: "nested triangles", stagger_circles: "staggered round holes" };

function lb(v: number): string {
  return (Math.round(v * 100) / 100).toFixed(2);
}

type TextSpec = { text: string; mode: "engraved" | "through"; height: number; depth: number; font?: FontId; orientation?: "along" | "across"; clearMargin?: number };

/** "text "FRC 254", engraved 0.02 in deep, 0.6 in tall, Passion One Black, clear zone 0.25 in" for the spec sheet (phases 7 and 8). */
export function textLine(t: TextSpec): string {
  const font = FONTS[t.font ?? DEFAULT_FONT];
  return `text "${t.text}", ${t.mode === "engraved" ? `engraved ${fmtIn(t.depth)} in deep` : "cut through"}, ${fmtIn(t.height)} in tall, ${font.label}${t.font === "brand" ? " (the cut uses the team's own font when the server has it)" : ""}${t.orientation ? `, ${t.orientation === "along" ? "along the tube" : "across the tube"}` : ""}, clear zone ${fmtIn(t.clearMargin ?? TEXT_CLEAR_DEFAULT)} in`;
}

/** The one-sentence summary printed on a lightened plate's spec sheet. */
export function lightenSummary(origin: Extract<JobOrigin, { kind: "lighten" }>, sourceName: string | null): string {
  const { params } = origin.spec;
  const st = origin.stats;
  const pattern = PLATE_PATTERN_NAMES[params.pattern] ?? params.pattern;
  return `Lightened from ${sourceName ?? "the original part"}: ${pattern}, rib ${fmtIn(params.ribWidth)}, fillet ${fmtIn(params.fillet)}, border ${fmtIn(params.border)}${(params.texts ?? []).map((t) => `; ${textLine(t)}`).join("")}; weight ${lb(st.weightBefore)} -> ${lb(st.weightAfter)} lb (-${(Math.round(st.percentSaved * 10) / 10).toFixed(1)} %). No FEA: re-check stress spots.`;
}

type TubeOrigin = Extract<JobOrigin, { kind: "tube" }>;

const TUBE_RIB_NAMES = { diamonds: "diamond lattice", x_truss: "X-truss", chevrons: "chevron bands", double_triangles: "double triangles", nested_triangles: "nested triangles" } as const;

function tubePatternText(f: TubeOrigin["spec"]["faces"][number]): string {
  const p = f.pattern;
  switch (p.kind) {
    case "circles":
      return `round holes, dia ${fmtIn(p.diameter)} in, every ${fmtIn(p.pitch)} in`;
    case "slots":
      return `slots ${fmtIn(p.width)} x ${fmtIn(p.length)} in, every ${fmtIn(p.pitch)} in`;
    case "triangles":
      return `triangles, rib ${fmtIn(p.rib)} in, fillet ${fmtIn(p.fillet)} in, pitch ${fmtIn(p.pitch)} in`;
    case "grid_holes":
      return `dia ${fmtIn(p.diameter)} in holes on the 1/2 in grid, ${p.rows} row${p.rows === 1 ? "" : "s"}, every ${p.every} grid step${p.every === 1 ? "" : "s"}`;
    case "stagger_circles":
      return `staggered round holes, dia ${fmtIn(p.diameter)} in, every ${fmtIn(p.pitch)} in`;
    case "bore_grid":
      return `bearing bores dia ${fmtIn(p.boreDiameter)} in every ${fmtIn(p.borePitch)} in, dia ${fmtIn(p.holeDiameter)} in grid holes, ${p.rows} row${p.rows === 1 ? "" : "s"}`;
    case "diamonds":
    case "x_truss":
    case "chevrons":
    case "double_triangles":
    case "nested_triangles":
      return `${TUBE_RIB_NAMES[p.kind]}, rib ${fmtIn(p.rib)} in, fillet ${fmtIn(p.fillet)} in, pitch ${fmtIn(p.pitch)} in`;
  }
}

/** Vendor preset warning: those hole layouts are not measured from a real tube. */
export function vendorPresetLines(origin: TubeOrigin): string[] {
  const id = origin.spec.vendorPreset;
  if (!id && origin.legacyVendor) {
    return [`Vendor layout (UNVERIFIED, check a real tube first): ${LEGACY_VENDOR_LABELS[origin.legacyVendor]}`, "Not confirmed: every number of that layout (hole size, rows, first-hole offset, spacing) was an assumption, and the preset has since been removed."];
  }
  if (!id) return [];
  const v = vendorTube(id);
  return [`Vendor layout (UNVERIFIED, check a real tube first): ${v.label}`, ...v.unverified.map((u) => `Not confirmed: ${u}`)];
}

/** Tube plug bolt holes, one line per end that has them (phase 8). */
export function plugLines(origin: TubeOrigin): string[] {
  const out: string[] = [];
  for (const end of ["start", "end"] as const) {
    const p = origin.spec.plugs?.[end];
    if (!p || !p.on) continue;
    const part = plugFor(origin.spec.width, origin.spec.height, origin.spec.wall);
    out.push(`Plug holes, ${end === "start" ? "start (stop) end" : "far end"}: ${p.faces.join(" + ")} face${p.faces.length === 1 ? "" : "s"}, ${p.bolts} bolt${p.bolts === 1 ? "" : "s"} per face, ${fmtIn(PLUG_WALL_HOLE)} in clearance holes ${fmtIn(PLUG_HOLE_FROM_END)} in from the tube end${part ? ` (hole layout measured from ${part.part}; assumes the plug is seated flush with the tube end)` : ""}.`);
  }
  return out;
}

/** One line per patterned face of a generated tube. */
export function tubePatternLines(origin: TubeOrigin): string[] {
  return origin.spec.faces.map(
    (f) => `${f.face}: ${tubePatternText(f)}; starts ${fmtIn(f.startOffset)} in from the stop end, ends ${fmtIn(f.endOffset)} in from the far end, ${fmtIn(f.edgeMargin)} in clear of the face edges${(f.texts ?? []).map((t) => `; ${textLine(t)}`).join("")}.`,
  );
}

class Sheet {
  page: PDFPage;
  y = PAGE_H - M;
  constructor(
    readonly doc: PDFDocument,
    readonly font: PDFFont,
    readonly bold: PDFFont,
    readonly mono: PDFFont,
    private readonly footer: string,
  ) {
    this.page = this.newPage();
  }

  newPage(): PDFPage {
    this.page = this.doc.addPage([PAGE_W, PAGE_H]);
    this.y = PAGE_H - M;
    return this.page;
  }

  finishFooters(): void {
    const pages = this.doc.getPages();
    pages.forEach((p, i) => {
      p.drawText(pdfText(`${this.footer}   page ${i + 1} of ${pages.length}`), { x: M, y: 22, size: 8, font: this.font, color: GREY });
    });
  }

  ensure(h: number): void {
    if (this.y - h < M + 14) this.newPage();
  }

  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const para of pdfText(text).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/).filter((w) => w.length > 0)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) <= width) line = next;
        else {
          if (line) lines.push(line);
          line = word;
        }
      }
      lines.push(line);
    }
    return lines;
  }

  /** Wrapped paragraph at the cursor; returns height used. */
  para(text: string, opts: { size?: number; font?: PDFFont; x?: number; width?: number; color?: ReturnType<typeof rgb>; gap?: number } = {}): void {
    const size = opts.size ?? 10;
    const font = opts.font ?? this.font;
    const x = opts.x ?? M;
    const width = opts.width ?? PAGE_W - M - x;
    const lead = size * 1.3;
    for (const line of this.wrap(text, font, size, width)) {
      this.ensure(lead);
      this.y -= lead;
      this.page.drawText(line, { x, y: this.y, size, font, color: opts.color ?? BLACK });
    }
    this.y -= opts.gap ?? 2;
  }

  heading(text: string): void {
    this.ensure(30);
    this.y -= 8;
    this.page.drawText(pdfText(text), { x: M, y: this.y - 12, size: 13, font: this.bold, color: BLACK });
    this.y -= 16;
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: PAGE_W - M, y: this.y }, thickness: 1, color: BLACK });
    this.y -= 4;
  }
}

function dashedLine(page: PDFPage, a: Point2, b: Point2, thickness: number): void {
  page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness, color: BLACK, dashArray: [3, 2] });
}

/** Diagonal hatch lines inside the rectangle (x, y, w, h), clipped to it. */
function hatch(page: PDFPage, x: number, y: number, w: number, h: number, spacing: number): void {
  if (w <= 0 || h <= 0) return;
  for (let k = -h; k <= w; k += spacing) {
    // line y = x - k (45 degrees), clipped to the box
    const x0 = Math.max(0, k);
    const x1 = Math.min(w, k + h);
    if (x1 <= x0) continue;
    page.drawLine({ start: { x: x + x0, y: y + (x0 - k) }, end: { x: x + x1, y: y + (x1 - k) }, thickness: 0.4, color: GREY });
  }
}

/** Toolpath preview as vectors: stock, hatched clamp band, part outline, cuts by type, tab marks. */
export function drawPreview(page: PDFPage, pv: ToolpathPreview, bx: number, by: number, bw: number, bh: number): void {
  const s = Math.min(bw / pv.stock.x, bh / pv.stock.y);
  const w = pv.stock.x * s;
  const h = pv.stock.y * s;
  const ox = bx + (bw - w) / 2;
  const oy = by + (bh - h) / 2;
  const tx = (p: Point2): Point2 => [ox + p[0] * s, oy + p[1] * s];
  const band = pv.clampBand * s;
  hatch(page, ox, oy, w, band, 4);
  hatch(page, ox, oy + h - band, w, band, 4);
  hatch(page, ox, oy + band, band, h - 2 * band, 4);
  hatch(page, ox + w - band, oy + band, band, h - 2 * band, 4);
  page.drawRectangle({ x: ox, y: oy, width: w, height: h, borderColor: BLACK, borderWidth: 1.2 });
  page.drawRectangle({ x: ox + band, y: oy + band, width: w - 2 * band, height: h - 2 * band, borderColor: GREY, borderWidth: 0.4 });
  for (const loop of pv.partOutline) {
    for (let i = 1; i < loop.length; i++) {
      const a = tx(loop[i - 1] as Point2);
      const b = tx(loop[i] as Point2);
      page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: 0.5, color: LIGHT });
    }
  }
  for (const cut of pv.cuts) {
    if (cut.kind === "tab") {
      const p = cut.path[0];
      if (p) {
        const [x, y] = tx(p);
        page.drawCircle({ x, y, size: 2.5, borderColor: BLACK, borderWidth: 1, color: rgb(1, 1, 1) });
      }
      continue;
    }
    const thick = cut.kind === "profile" ? 1.3 : 0.8;
    for (let i = 1; i < cut.path.length; i++) {
      const a = tx(cut.path[i - 1] as Point2);
      const b = tx(cut.path[i] as Point2);
      if (cut.kind === "pocket") dashedLine(page, a, b, thick);
      else page.drawLine({ start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] }, thickness: thick, color: BLACK });
    }
  }
}

function keyValue(sheet: Sheet, x: number, y: number, label: string, value: string, width: number): number {
  sheet.page.drawText(pdfText(label.toUpperCase()), { x, y, size: 7, font: sheet.bold, color: GREY });
  const lines = sheet.wrap(value, sheet.bold, 11, width);
  lines.slice(0, 2).forEach((l, i) => sheet.page.drawText(l, { x, y: y - 12 - i * 13, size: 11, font: sheet.bold, color: BLACK }));
  return Math.min(lines.length, 2) * 13 + 12;
}

async function embed(doc: PDFDocument, bytes: Uint8Array | null): Promise<PDFImage | null> {
  if (!bytes) return null;
  try {
    return await doc.embedPng(bytes);
  } catch {
    // A render that isn't a valid PNG is skipped; the sheet still prints without it.
    return null;
  }
}

function drawImageFit(page: PDFPage, img: PDFImage, bx: number, by: number, bw: number, bh: number): void {
  const s = Math.min(bw / img.width, bh / img.height);
  page.drawImage(img, { x: bx + (bw - img.width * s) / 2, y: by + (bh - img.height * s) / 2, width: img.width * s, height: img.height * s });
}

function box(page: PDFPage, x: number, y: number, w: number, h: number, caption: string, font: PDFFont): void {
  page.drawRectangle({ x, y, width: w, height: h, borderColor: LIGHT, borderWidth: 0.6 });
  page.drawText(pdfText(caption), { x: x + 4, y: y + h - 11, size: 7.5, font, color: GREY });
}

function setBy(cam: CamSummary): string {
  if (!cam.speedSetAt) return "set by the team after the scrap test";
  const date = cam.speedSetAt.slice(0, 10);
  return `set ${date}${cam.speedSetBy ? ` by ${cam.speedSetBy}` : ""}`;
}

export async function buildSpecPdf(input: SpecInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfText(`CNC spec sheet - ${input.jobName}`));
  doc.setProducer("5090 FRC Kickoff CNC part checker");
  doc.setCreator("5090 FRC Kickoff");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const sheet = new Sheet(doc, font, bold, mono, pdfText(`5090 CNC spec sheet - ${input.jobName} - ${input.createdAt.toISOString().slice(0, 10)}`));
  const { check, cam, report } = input;
  const verdictText = VERDICT_TEXT[check.verdict];

  // ---- Page 1: verdict, key numbers, renders, findings
  sheet.page.drawText("5090 CNC SPEC SHEET", { x: M, y: sheet.y - 10, size: 10, font: bold, color: GREY });
  sheet.page.drawText("Onefinity Foreman 48x48 - 1/8 in O-flute upcut", { x: PAGE_W - M - 230, y: sheet.y - 10, size: 8, font, color: GREY });
  sheet.y -= 18;

  // Verdict banner: a double border + big word, readable without colour.
  const bannerH = 58;
  const bannerY = sheet.y - bannerH;
  sheet.page.drawRectangle({ x: M, y: bannerY, width: PAGE_W - 2 * M, height: bannerH, borderColor: BLACK, borderWidth: 3 });
  sheet.page.drawRectangle({ x: M + 4, y: bannerY + 4, width: PAGE_W - 2 * M - 8, height: bannerH - 8, borderColor: BLACK, borderWidth: 0.8 });
  sheet.page.drawText(pdfText(verdictText.label), { x: M + 14, y: bannerY + 28, size: 24, font: bold, color: BLACK });
  sheet.page.drawText(pdfText(verdictText.line), { x: M + 14, y: bannerY + 12, size: 10, font, color: BLACK });
  sheet.y = bannerY - 14;

  const plateT = report.plate?.thickness ?? report.tube?.wall ?? null;
  const thicknessLabel = report.kind === "tube" && report.tube ? `${fmtIn(report.tube.width)} x ${fmtIn(report.tube.height)} tube, ${fmtIn(report.tube.wall)} wall` : plateT ? `${fmtIn(plateT)} in` : "unknown";
  const stockLabel = cam
    ? cam.stock.kind === "tube"
      ? `${fmtIn(cam.stock.x)} in long tube`
      : `${fmtIn(cam.stock.x)} x ${fmtIn(cam.stock.y)} x ${fmtIn(cam.stock.z)} in`
    : "-";
  const totalMin = cam ? cam.programs.reduce((s, p) => s + p.stats.minutes, 0) : null;
  const colW = (PAGE_W - 2 * M) / 3;
  const rowTop = sheet.y;
  const h1 = Math.max(
    keyValue(sheet, M, rowTop - 8, "Part", input.jobName, colW - 8),
    keyValue(sheet, M + colW, rowTop - 8, "Material", MATERIAL_LABELS[input.material], colW - 8),
    keyValue(sheet, M + 2 * colW, rowTop - 8, "Thickness", thicknessLabel, colW - 8),
  );
  const rowTop2 = rowTop - h1 - 12;
  const h2 = Math.max(
    keyValue(sheet, M, rowTop2, "Minimum stock to grab", stockLabel, colW - 8),
    keyValue(sheet, M + colW, rowTop2, "Run time", totalMin === null ? "-" : runTimeText(totalMin), colW - 8),
    keyValue(sheet, M + 2 * colW, rowTop2, "Programs", cam ? `${cam.programs.length}` : "0", colW - 8),
  );
  sheet.y = rowTop2 - h2 - 8;
  sheet.para(`Uploaded file: ${input.displayFilename}`, { size: 8, color: GREY, gap: 6 });

  // Renders + toolpath preview
  const iso = await embed(doc, input.iso);
  const top = await embed(doc, input.top);
  const imgH = 150;
  sheet.ensure(imgH + 8);
  const imgY = sheet.y - imgH;
  const gw = (PAGE_W - 2 * M - 12) / 3;
  box(sheet.page, M, imgY, gw, imgH, "3D view", font);
  box(sheet.page, M + gw + 6, imgY, gw, imgH, "Top view", font);
  box(sheet.page, M + 2 * (gw + 6), imgY, gw, imgH, "Toolpath on the stock", font);
  if (iso) drawImageFit(sheet.page, iso, M + 4, imgY + 4, gw - 8, imgH - 18);
  else sheet.page.drawText("(no image)", { x: M + 10, y: imgY + imgH / 2, size: 9, font, color: GREY });
  if (top) drawImageFit(sheet.page, top, M + gw + 10, imgY + 4, gw - 8, imgH - 18);
  else sheet.page.drawText("(no image)", { x: M + gw + 16, y: imgY + imgH / 2, size: 9, font, color: GREY });
  const pv = cam?.preview[0];
  const previews = cam?.preview ?? [];
  if (previews.length > 1) {
    // Tube: one small drawing per face, each labelled with the face it belongs to.
    const cols = 2;
    const rows = Math.ceil(previews.length / cols);
    const cw = (gw - 8) / cols;
    const ch = (imgH - 18) / rows;
    previews.forEach((p, i) => {
      const cx = M + 2 * (gw + 6) + 4 + (i % cols) * cw;
      const cy = imgY + 4 + (rows - 1 - Math.floor(i / cols)) * ch;
      const face = cam?.programs[i]?.setup ?? `${i + 1}`;
      sheet.page.drawText(pdfText(`${i + 1}. ${face}`), { x: cx + 2, y: cy + ch - 8, size: 6.5, font: bold, color: BLACK });
      drawPreview(sheet.page, p, cx + 1, cy + 1, cw - 2, ch - 10);
    });
  } else if (pv) drawPreview(sheet.page, pv, M + 2 * (gw + 6) + 4, imgY + 4, gw - 8, imgH - 18);
  else sheet.page.drawText("(no toolpath)", { x: M + 2 * (gw + 6) + 10, y: imgY + imgH / 2, size: 9, font, color: GREY });
  sheet.y = imgY - 4;
  if (pv) {
    const hasTabs = previews.some((p) => p.cuts.some((c) => c.kind === "tab"));
    const hasPockets = previews.some((p) => p.cuts.some((c) => c.kind === "pocket"));
    const hasBand = previews.some((p) => p.clampBand > 0);
    const key = [
      hasBand ? "hatched = clamp band (keep clamps here)" : null,
      "solid thick = outside profile",
      "solid thin = holes and cutouts",
      hasPockets ? "dashed = pockets" : null,
      hasTabs ? "open circle = tab (left uncut, remove after cutting)" : null,
    ].filter((k): k is string => k !== null);
    const faces = previews.length > 1 ? " One drawing per face, in the order the programs run." : "";
    sheet.para(`Toolpath key: ${key.join(", ")}.${faces}`, { size: 7.5, color: GREY, gap: 4 });
  }

  // Phase 6: what was generated
  const origin = input.origin ?? null;
  if (origin?.kind === "lighten") {
    sheet.heading("Lightened plate");
    sheet.para(lightenSummary(origin, input.sourceName ?? null), { size: 10, font: bold });
  } else if (origin?.kind === "tube") {
    sheet.heading("Tube pattern");
    const t = origin.spec;
    sheet.para(`${fmtIn(t.width)} x ${fmtIn(t.height)} tube, ${fmtIn(t.wall)} wall, ${fmtIn(t.length)} in long. Weight ${lb(origin.stats.weightBefore)} -> ${lb(origin.stats.weightAfter)} lb (-${(Math.round(origin.stats.percentSaved * 10) / 10).toFixed(1)} %). No FEA: re-check stress spots.`, { size: 10 });
    for (const line of tubePatternLines(origin)) sheet.para(line, { size: 9.5, gap: 2 });
    for (const line of plugLines(origin)) sheet.para(line, { size: 9.5, gap: 2 });
    for (const line of vendorPresetLines(origin)) sheet.para(line, { size: 9.5, gap: 2, font: bold });
  }

  // Findings
  sheet.heading(check.findings.length === 0 ? "Findings: none" : `Findings (${check.findings.length})`);
  if (check.findings.length === 0) sheet.para("No problems found against the 5090 CAD Standards 2027.", { size: 10 });
  const order = { error: 0, warning: 1, info: 2 } as const;
  const sorted = [...check.findings].sort((a, b) => order[a.severity] - order[b.severity]);
  const tag = { error: "ERROR", warning: "WARNING", info: "NOTE" } as const;
  for (const f of sorted) {
    sheet.ensure(40);
    sheet.y -= 3;
    sheet.page.drawText(tag[f.severity], { x: M + 2, y: sheet.y - 10, size: 8, font: bold, color: BLACK });
    const tw = 56;
    const before = sheet.y;
    sheet.para(f.message, { x: M + tw, size: 9.5, font: bold, gap: 1 });
    if (f.fix) sheet.para(`Fix: ${f.fix}`, { x: M + tw, size: 9, gap: 1 });
    if (f.rule) sheet.para(`Rule: ${f.rule}`, { x: M + tw, size: 7.5, color: GREY, gap: 1 });
    if (sheet.y > before) sheet.y = before; // cursor only moves down
    sheet.page.drawLine({ start: { x: M, y: sheet.y - 2 }, end: { x: PAGE_W - M, y: sheet.y - 2 }, thickness: 0.4, color: LIGHT });
    sheet.y -= 4;
  }

  // ---- Page 2: setup + safety + feeds
  if (cam && cam.programs.length > 0) {
    sheet.newPage();
    sheet.page.drawText("SETUP AND SAFETY", { x: M, y: sheet.y - 10, size: 10, font: bold, color: GREY });
    sheet.y -= 18;
    sheet.heading("Before you press start");
    const band = cam.programs.length > 0 && pv ? pv.clampBand : 0.375;
    const isTube = cam.stock.kind === "tube";
    const checklist = [
      isTube ? `Grab a tube at least ${fmtIn(cam.stock.x)} in long.` : `Grab a sheet at least ${stockLabel}.`,
      cam.stock.kind === "sheet"
        ? `Clamp the sheet on the edge band only (the outer ${fmtIn(band)} in of every edge, hatched on the drawing). Clamps may bite at most 1/8 in. Keep clamps out of the part area.`
        : `The tube is side-clamped on the tube jig, fully supported along its length. The whole top face is cut. ${CLAMP_CHECK}`,
      isTube
        ? "Zero (G54) for every tube program: X0 = the stop face (tube end pushed against the stop), Y0 = the fence edge, Z0 = the TOP OF THE TUBE BOARD, not the tube. Zero once per tube; flip the tube between programs without re-zeroing."
        : "Zero: front-left corner, top of the stock, with the touch probe (work offset G54). Z zero is the top surface.",
      "Cold spindle? Run the spindle warm-up routine first.",
      "Vacuum (M7) and air blast (M8) are on. The program switches both on; check the hoses and that the air points at the bit.",
      "Eye and ear protection on. Nobody's hands near the machine while it runs.",
      "Never leave the machine running alone. Stay at the e-stop.",
      "First time with this material? Do an air cut (Z raised), then cut a scrap piece before the real sheet.",
      "After cutting: remove the tabs and deburr all edges.",
    ];
    for (const item of checklist) {
      sheet.ensure(24);
      const before = sheet.y;
      sheet.page.drawRectangle({ x: M, y: before - 12, width: 9, height: 9, borderColor: BLACK, borderWidth: 1 });
      sheet.para(item, { x: M + 16, size: 10, gap: 3 });
    }

    const feed = feedRow(input.material, cam.speed);
    if (feed.note) {
      sheet.y -= 2;
      sheet.para(`Material note: ${feed.note}`, { size: 10, font: bold });
    }

    if (origin?.kind === "tube" && origin.flipOrder.length > 0) {
      sheet.heading("FLIP ORDER");
      origin.flipOrder.forEach((step, i) => {
        sheet.para(`${i + 1}. ${step.face}${step.farEnd ? " (far end, after the END-SWAP)" : ""}: ${step.instruction}`, { size: 10, font: bold, gap: 3 });
      });
    }

    sheet.heading(cam.programs.length > 1 ? `Programs (${cam.programs.length}): run them in this order` : "Program");
    cam.programs.forEach((p, i) => {
      sheet.ensure(60);
      sheet.para(`${cam.programs.length > 1 ? `${i + 1}. ` : ""}${p.setup === "plate" ? "Plate" : `Face: ${p.setup}`}  -  file ${p.filename}`, { size: 11, font: bold });
      sheet.para(
        `Run time ${runTimeText(p.stats.minutes)}   |   cut length ${fmtIn(p.stats.cutLengthIn)} in   |   deepest Z ${fmtIn(p.stats.minZ)} in   |   top feed ${fmtIn(p.stats.maxFeedIpm)} ipm`,
        { size: 9, font: mono, gap: 3 },
      );
      for (const note of p.setupNotes) {
        sheet.ensure(14);
        sheet.page.drawRectangle({ x: M + 4, y: sheet.y - 10, width: 7, height: 7, borderColor: BLACK, borderWidth: 0.8 });
        sheet.para(note, { x: M + 18, size: 9.5, gap: 2 });
      }
      sheet.y -= 4;
    });
    if (cam.programs.length > 1) {
      sheet.para("Flip the tube between programs as the notes say. Do not re-zero after a flip: Z0 stays on the tube board.", { size: 10, font: bold });
    }

    sheet.heading("Feeds and speeds used");
    sheet.para(`Spindle ${feed.rpm} rpm. Cutting feed ${feed.feedIpm} ipm, ramp and helix feed ${feed.rampIpm} ipm, depth per pass ${fmtIn(feed.docIn)} in.`, { size: 10, gap: 3 });
    if (feed.feedScale !== 1 || feed.docScale !== 1) {
      sheet.para(
        `Speed scale: feed x${feed.feedScale}, depth x${feed.docScale}, ${setBy(cam)}. The numbers above already include it.`,
        { size: 10, font: bold, gap: 3 },
      );
    }
    sheet.para("These are starting values, verify on scrap. Listen to the cut: if it squeals, chatters or packs chips, stop and slow down.", { size: 10, font: bold, gap: 3 });
    sheet.para(`Sources: ${feed.source.replace(/\.$/, "")}.`, { size: 8.5, color: GREY });
    if (cam.fits.boltHole || cam.fits.bearingBore || cam.fits.hexBore || cam.fits.maxSpline) {
      sheet.para(
        `Fit offsets applied (from the test coupon): bolt holes ${cam.fits.boltHole >= 0 ? "+" : ""}${cam.fits.boltHole} in, bearing bores ${cam.fits.bearingBore >= 0 ? "+" : ""}${cam.fits.bearingBore} in, hex ${cam.fits.hexBore >= 0 ? "+" : ""}${cam.fits.hexBore} in, MAXSpline ${cam.fits.maxSpline >= 0 ? "+" : ""}${cam.fits.maxSpline} in.`,
        { size: 8.5, color: GREY },
      );
    }
  }

  sheet.finishFooters();
  return doc.save();
}

export interface CouponSheetInput {
  title: string;
  material: string;
  thickness: number;
  filename: string;
  size: { x: number; y: number };
  bores: { label: number; kind: string; nominal: number; offset: number; x: number; y: number }[];
  /** the part outline and every cut-out as closed loops in the coupon frame, inches */
  outline: [number, number][][];
  notes: string[];
}

/** One-page PDF for the day-1 test coupon: what gets cut, where, and how to measure it. */
export async function buildCouponPdf(c: CouponSheetInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(pdfText(c.title));
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const sheet = new Sheet(doc, font, bold, mono, pdfText(`5090 CNC test coupon - ${c.filename}`));
  sheet.page.drawText("5090 CNC TEST COUPON", { x: M, y: sheet.y - 10, size: 10, font: bold, color: GREY });
  sheet.y -= 18;
  sheet.para(c.title, { size: 15, font: bold, gap: 4 });
  sheet.para(`Material: ${c.material}, ${fmtIn(c.thickness)} in thick. Coupon size ${fmtIn(c.size.x)} x ${fmtIn(c.size.y)} in. G-code file: ${c.filename}`, { size: 10, gap: 6 });
  sheet.para("Cut this once on a scrap piece on the first day. Measure each bore with calipers or the real part (bearing, hex bolt, shaft), then enter the offset that fit best in the CNC settings. Every later program applies it.", { size: 10, gap: 6 });

  const drawH = 210;
  sheet.ensure(drawH + 10);
  const by = sheet.y - drawH;
  sheet.page.drawRectangle({ x: M, y: by, width: PAGE_W - 2 * M, height: drawH, borderColor: LIGHT, borderWidth: 0.6 });
  const s = Math.min((PAGE_W - 2 * M - 16) / c.size.x, (drawH - 16) / c.size.y);
  const ox = M + 8;
  const oy = by + 8;
  if (c.outline.length > 0) {
    // The real shapes: the outer edge, round holes, hex bores and the slot as they are cut.
    c.outline.forEach((loop, i) => {
      for (let k = 1; k < loop.length; k++) {
        const a = loop[k - 1] as [number, number];
        const b = loop[k] as [number, number];
        sheet.page.drawLine({ start: { x: ox + a[0] * s, y: oy + a[1] * s }, end: { x: ox + b[0] * s, y: oy + b[1] * s }, thickness: i === 0 ? 1.2 : 0.9, color: BLACK });
      }
    });
  } else {
    sheet.page.drawRectangle({ x: ox, y: oy, width: c.size.x * s, height: c.size.y * s, borderColor: BLACK, borderWidth: 1.2 });
    for (const b of c.bores) sheet.page.drawCircle({ x: ox + b.x * s, y: oy + b.y * s, size: Math.max((b.nominal / 2) * s, 1.5), borderColor: BLACK, borderWidth: 0.9 });
  }
  for (const b of c.bores) {
    sheet.page.drawText(String(b.label), { x: ox + b.x * s - 2, y: oy + b.y * s - 3, size: 7, font: bold, color: BLACK });
  }
  sheet.y = by - 6;

  sheet.heading("What is cut");
  const header = ["Dots", "Feature", "Drawn size (in)", "Offset cut (in)", "X, Y (in)", "Fits? (write it down)"];
  const widths = [34, 100, 84, 84, 70, 160];
  const row = (cells: string[], f: PDFFont): void => {
    sheet.ensure(16);
    let x = M;
    cells.forEach((cell, i) => {
      sheet.page.drawText(pdfText(cell), { x, y: sheet.y - 11, size: 8.5, font: f, color: BLACK });
      x += widths[i] ?? 60;
    });
    sheet.y -= 14;
  };
  row(header, bold);
  for (const b of c.bores) {
    row([String(b.label), b.kind, fmtIn(b.nominal), `${b.offset >= 0 ? "+" : ""}${b.offset.toFixed(3)}`, `${b.x.toFixed(2)}, ${b.y.toFixed(2)}`, "________________"], font);
  }
  sheet.y -= 6;
  for (const n of c.notes) sheet.para(n, { size: 9, color: GREY });
  sheet.finishFooters();
  return doc.save();
}
