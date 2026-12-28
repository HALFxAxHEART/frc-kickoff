/** Turns a laid-out sheet into a vector PDF. Loaded only when the button is pressed (it brings pdf-lib). */
import { LineCapStyle, PDFDocument, StandardFonts, closePath, degrees, fill, grayscale, lineTo, moveTo, popGraphicsState, pushGraphicsState, setFillingColor, type PDFPage, rgb } from "pdf-lib";
import type { Sheet } from "@frckickoff/shared";

const ink = grayscale(0);

function arcSegments(page: PDFPage, p: { x: number; y: number; r: number; a0: number; a1: number; w: number; dash?: number[] }) {
  const steps = Math.max(8, Math.ceil(Math.abs(p.a1 - p.a0) / 3));
  const at = (i: number) => {
    const a = ((p.a0 + ((p.a1 - p.a0) * i) / steps) * Math.PI) / 180;
    return { x: p.x + p.r * Math.cos(a), y: p.y + p.r * Math.sin(a) };
  };
  for (let i = 0; i < steps; i++) page.drawLine({ start: at(i), end: at(i + 1), thickness: p.w, color: ink, dashArray: p.dash, lineCap: LineCapStyle.Round });
}

export async function sheetToPdf(sheet: Sheet, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  const page = doc.addPage([sheet.width, sheet.height]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 0, y: 0, width: sheet.width, height: sheet.height, color: rgb(1, 1, 1) });
  for (const p of sheet.prims) {
    if (p.t === "line") page.drawLine({ start: { x: p.x1, y: p.y1 }, end: { x: p.x2, y: p.y2 }, thickness: p.w, color: ink, dashArray: p.dash });
    else if (p.t === "circle") page.drawCircle({ x: p.x, y: p.y, size: p.r, borderWidth: p.w, borderColor: ink, borderDashArray: p.dash });
    else if (p.t === "arc") arcSegments(page, p);
    else if (p.t === "fill") {
      const [first, ...rest] = p.pts;
      if (first) page.pushOperators(pushGraphicsState(), setFillingColor(ink), moveTo(first.x, first.y), ...rest.map((q) => lineTo(q.x, q.y)), closePath(), fill(), popGraphicsState());
    } else page.drawText(p.text, { x: p.x, y: p.y, size: p.size, rotate: degrees(p.angle), font: p.bold ? bold : regular, color: ink });
  }
  return doc.save();
}
