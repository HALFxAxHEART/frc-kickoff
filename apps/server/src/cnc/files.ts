import { stat } from "node:fs/promises";
import { FIXED_FILES, isJobId, isSafeProgramName, jobFile, safeDownloadName, sanitizeJobName } from "./paths";
import * as repo from "./repo";
import { buildCouponPdf } from "./spec-pdf";
import { testCoupons } from "./engine";

const TYPES: Record<string, string> = {
  png: "image/png",
  pdf: "application/pdf",
  ngc: "text/plain; charset=utf-8",
  step: "application/octet-stream",
  dxf: "application/dxf",
};

function download(body: Blob | Uint8Array | string, fileName: string, name: string): Response {
  const ext = fileName.split(".").pop() ?? "";
  return new Response(body as BodyInit, {
    headers: {
      "content-type": TYPES[ext] ?? "application/octet-stream",
      "content-disposition": `attachment; filename="${safeDownloadName(name)}"`,
      "x-content-type-options": "nosniff",
      "cache-control": "private, max-age=300",
    },
  });
}

function notFound(): Response {
  return new Response("Not found", { status: 404 });
}

/** The file names a job row allows: fixed outputs + the program names its CAM summary lists. */
export async function allowedFiles(id: string): Promise<{ names: Set<string>; display: string } | null> {
  const row = await repo.getJob(id);
  if (!row || row.deletedAt) return null;
  const names = new Set<string>([FIXED_FILES.input, FIXED_FILES.iso, FIXED_FILES.top, FIXED_FILES.spec, FIXED_FILES.dxf]);
  const cam = repo.readCamSummary(row);
  for (const p of cam?.programs ?? []) if (isSafeProgramName(p.filename)) names.add(p.filename);
  return { names, display: sanitizeJobName(row.name, "part") };
}

/** GET /api/cnc/jobs/:id/:file */
export async function handleJobFile(id: string, name: string, root?: string): Promise<Response> {
  if (!isJobId(id)) return notFound();
  const allowed = await allowedFiles(id);
  if (!allowed || !allowed.names.has(name)) return notFound();
  const path = jobFile(id, name, root);
  try {
    await stat(path);
  } catch {
    return notFound();
  }
  const downloadName = name.endsWith(".ngc") ? name : `${allowed.display}-${name}`;
  return download(Bun.file(path), name, downloadName);
}

/** GET /api/cnc/test-coupon/<id>.ngc | <id>.pdf */
export async function handleCoupon(file: string): Promise<Response> {
  const m = /^([A-Za-z0-9_-]{1,60})\.(ngc|pdf)$/.exec(file);
  if (!m) return notFound();
  const coupon = testCoupons().find((c) => c.id === m[1]);
  if (!coupon) return notFound();
  if (m[2] === "ngc") return download(coupon.gcode, coupon.filename, coupon.filename);
  const pdf = await buildCouponPdf(coupon);
  return download(pdf, `${coupon.id}.pdf`, `${coupon.id}.pdf`);
}
