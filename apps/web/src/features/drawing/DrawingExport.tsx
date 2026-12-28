import { useState } from "react";
import { PAGE_SIZES, drawingDxf, layoutSheet, type DrawingSpec, type PageSize } from "@frckickoff/shared";
import "./drawing.css";

function download(data: BlobPart, type: string, name: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The two export buttons. `spec` is built when a button is pressed, so it always shows the layout on screen. */
export function DrawingExport({ spec }: { spec: () => DrawingSpec }) {
  const [page, setPage] = useState<PageSize>("letter");
  const [geometryOnly, setGeometryOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const fail = (error: unknown) => {
    console.error("Drawing export failed", error);
    setMessage({ error: true, text: `Could not make the file: ${error instanceof Error ? error.message : String(error)}` });
  };

  async function pdf() {
    setBusy(true);
    setMessage(null);
    try {
      const s = spec();
      const sheet = layoutSheet(s, page, today());
      const { sheetToPdf } = await import("./pdf");
      const bytes = await sheetToPdf(sheet, s.title);
      download(new Uint8Array(bytes), "application/pdf", `${s.fileName}.pdf`);
      setMessage(
        sheet.fits
          ? { error: false, text: `PDF saved, drawn at 1:${sheet.scale}. Print at 100%.` }
          : { error: true, text: "PDF saved, but the layout is too big for this page: parts run off the edge." },
      );
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  }

  function dxf() {
    setMessage(null);
    try {
      const s = spec();
      download(drawingDxf(s, geometryOnly), "application/dxf", `${s.fileName}.dxf`);
      setMessage({ error: false, text: "DXF saved. Units are inches, full size." });
    } catch (error) {
      fail(error);
    }
  }

  return (
    <div className="drawing-export">
      <div className="drawing-row">
        <button className="primary" onClick={() => void pdf()} disabled={busy}>
          {busy ? "Drawing…" : "Dimensioned drawing (PDF)"}
        </button>
        <select aria-label="Paper size" value={page} onChange={(e) => setPage(e.target.value === "tabloid" ? "tabloid" : "letter")}>
          {(Object.keys(PAGE_SIZES) as PageSize[]).map((key) => (
            <option key={key} value={key}>
              {PAGE_SIZES[key].label}
            </option>
          ))}
        </select>
      </div>
      <div className="drawing-row">
        <button onClick={dxf}>DXF for CAD</button>
        <label className="drawing-check">
          <input type="checkbox" checked={geometryOnly} onChange={(e) => setGeometryOnly(e.target.checked)} />
          <span>Geometry only (no dimensions or text)</span>
        </label>
      </div>
      <p className={message?.error ? "error" : "muted"} role="status">
        {message?.text ?? ""}
      </p>
    </div>
  );
}
