import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@frckickoff/db";
import { PHOTO_LIMITS } from "@frckickoff/shared";
import { createLogger } from "../lib/logger";
import { checkTeamCode, teamCodeRequired } from "./auth";
import { MAX_PHOTOS_TOTAL, PhotoRejected, countStoredPhotos, deletePhotoFiles, isPhotoId, photoPath, resizePhoto, storePhoto } from "./photos";

const logger = createLogger("strategy");

const json = (status: number, body: Record<string, unknown>): Response =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** POST /api/strategy/photo?item=<prototype id> (multipart, field "file")  and  GET /api/strategy/photo/<id>.jpg */
export async function handleStrategyApi(req: Request, url: URL, ip: string): Promise<Response> {
  const get = /^\/api\/strategy\/photo\/([0-9a-f-]{36})\.jpg$/.exec(url.pathname);
  if (get?.[1]) {
    if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    if (!isPhotoId(get[1])) return new Response("Not found", { status: 404 });
    const file = Bun.file(photoPath(get[1]));
    if (!(await file.exists())) return new Response("Not found", { status: 404 });
    return new Response(file, { headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" } });
  }

  if (url.pathname === "/api/strategy/auth") {
    // The page asks once whether a code is needed, and can test a code the person typed.
    if (req.method === "GET") return json(200, { required: teamCodeRequired() });
    if (req.method === "POST") {
      const denied = checkTeamCode(req.headers.get("x-team-code"), ip);
      return denied ? json(denied.status, { error: denied.message }) : json(200, { ok: true });
    }
    return new Response("Method not allowed", { status: 405 });
  }

  if (url.pathname === "/api/strategy/photo") {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const denied = checkTeamCode(req.headers.get("x-team-code"), ip);
    if (denied) return json(denied.status, { error: denied.message });
    const itemId = url.searchParams.get("item") ?? "";
    if (!UUID.test(itemId)) return json(400, { error: "Missing prototype id." });
    const declared = Number(req.headers.get("content-length") ?? "0");
    if (declared > PHOTO_LIMITS.maxUploadBytes + 64 * 1024) return json(413, { error: `That photo is too big. The limit is ${PHOTO_LIMITS.maxUploadBytes / 1024 / 1024} MB.` });

    let form: FormData;
    try {
      form = await req.formData();
    } catch (err) {
      return json(400, { error: `Upload the photo as a form (multipart): ${err instanceof Error ? err.message : "unreadable body"}` });
    }
    const file = form.get("file");
    if (!(file instanceof File)) return json(400, { error: "No photo in the upload." });

    const photoId = crypto.randomUUID();
    try {
      if ((await countStoredPhotos()) >= MAX_PHOTOS_TOTAL) throw new PhotoRejected(507, "The photo storage is full. Delete some old prototype photos first.");
      const jpeg = await resizePhoto(new Uint8Array(await file.arrayBuffer()));

      // Add to the prototype and enforce the count inside one transaction so two uploads can't both squeeze past the cap.
      const result = await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.strategyItems)
          .where(and(eq(schema.strategyItems.id, itemId), eq(schema.strategyItems.kind, "prototype")))
          .for("update");
        if (!row || row.data.kind !== "prototype") throw new PhotoRejected(404, "That prototype card no longer exists.");
        if (row.data.photos.length >= PHOTO_LIMITS.maxPerPrototype) throw new PhotoRejected(400, `A prototype card holds at most ${PHOTO_LIMITS.maxPerPrototype} photos.`);
        await storePhoto(photoId, jpeg);
        const data = { ...row.data, photos: [...row.data.photos, photoId] };
        await tx.update(schema.strategyItems).set({ data, updatedAt: sql`now()` }).where(eq(schema.strategyItems.id, itemId));
        return { photoId };
      });
      return json(200, { id: result.photoId });
    } catch (err) {
      // The file may already be on disk if the database step was what failed.
      await deletePhotoFiles([photoId]);
      if (err instanceof PhotoRejected) return json(err.status, { error: err.message });
      logger.error("photo upload failed", { error: err instanceof Error ? err.message : String(err) });
      return json(500, { error: "The photo could not be saved. Try again." });
    }
  }

  return new Response("Not found", { status: 404 });
}
