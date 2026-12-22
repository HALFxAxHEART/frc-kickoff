import { layerBounds, sketchLayers, toDxf, toSvg, type Concept, type Limits, type Pose, type SketchView } from "@frckickoff/shared";

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileName = (...parts: string[]) => parts.map((p) => p.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "x").join("-");

export function exportSketch(kind: "svg" | "dxf" | "png", concept: Concept, limits: Limits, pose: Pose, view: SketchView): Promise<void> {
  const layers = sketchLayers(concept, limits, pose, view);
  const base = fileName(concept.name, pose.name, view);
  if (kind === "dxf") {
    download(new Blob([toDxf(layers)], { type: "application/dxf" }), `${base}.dxf`);
    return Promise.resolve();
  }
  const svg = toSvg(layers, `${concept.name}, ${pose.name}, ${view} view (inches)`);
  if (kind === "svg") {
    download(new Blob([svg], { type: "image/svg+xml" }), `${base}.svg`);
    return Promise.resolve();
  }
  const b = layerBounds(layers);
  const scale = Math.min(24, 4000 / Math.max(b.x1 - b.x0, b.y1 - b.y0));
  const w = Math.round((b.x1 - b.x0) * scale);
  const h = Math.round((b.y1 - b.y0) * scale);
  // the picture loader needs pixel sizes, not inches
  const sized = svg.replace(/width="[\d.]+in" height="[\d.]+in"/, `width="${w}" height="${h}"`);
  const url = URL.createObjectURL(new Blob([sized], { type: "image/svg+xml" }));
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error("The browser could not make the PNG."));
        download(blob, `${base}.png`);
        resolve();
      }, "image/png");
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("The browser could not draw the picture for the PNG."));
    };
    img.src = url;
  });
}
