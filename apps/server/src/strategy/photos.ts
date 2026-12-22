import { mkdir, readdir, rm } from "node:fs/promises";
import sharp from "sharp";
import { PHOTO_LIMITS } from "@frckickoff/shared";
import { env } from "../config/env";

/** Every photo on the server, across all prototypes. Stops one person filling the disk. */
export const MAX_PHOTOS_TOTAL = 1500;

const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isPhotoId = (s: string): boolean => PHOTO_ID.test(s);
export const photosDir = (): string => `${env.STRATEGY_DATA_DIR}/photos`;
export const photoPath = (id: string): string => `${photosDir()}/${id}.jpg`;

export class PhotoRejected extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "PhotoRejected";
  }
}

const ALLOWED_FORMATS = new Set(["jpeg", "png", "webp"]);

/**
 * Checks that the bytes really are a JPEG, PNG or WebP picture, then turns them into a JPEG no bigger than
 * 1600 px on its longest side. The camera's rotation flag is applied and all metadata (including GPS) is dropped.
 */
export async function resizePhoto(bytes: Uint8Array): Promise<Buffer> {
  if (bytes.byteLength > PHOTO_LIMITS.maxUploadBytes) throw new PhotoRejected(413, `That photo is too big. The limit is ${PHOTO_LIMITS.maxUploadBytes / 1024 / 1024} MB.`);
  let format: string | undefined;
  try {
    format = (await sharp(bytes, { limitInputPixels: 80_000_000 }).metadata()).format;
  } catch (err) {
    throw new PhotoRejected(400, `That file is not a picture I can read (${err instanceof Error ? err.message : "unknown error"}).`);
  }
  if (!format || !ALLOWED_FORMATS.has(format)) throw new PhotoRejected(400, "Only JPEG, PNG or WebP pictures can be uploaded.");
  try {
    return await sharp(bytes, { limitInputPixels: 80_000_000 })
      .rotate()
      .resize({ width: PHOTO_LIMITS.maxSidePx, height: PHOTO_LIMITS.maxSidePx, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();
  } catch (err) {
    throw new PhotoRejected(400, `That picture could not be processed (${err instanceof Error ? err.message : "unknown error"}).`);
  }
}

export async function countStoredPhotos(): Promise<number> {
  try {
    return (await readdir(photosDir())).filter((f) => f.endsWith(".jpg")).length;
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return 0;
    throw err;
  }
}

export async function storePhoto(id: string, jpeg: Buffer): Promise<void> {
  await mkdir(photosDir(), { recursive: true });
  await Bun.write(photoPath(id), jpeg);
}

export async function deletePhotoFiles(ids: string[]): Promise<void> {
  for (const id of ids) {
    if (!isPhotoId(id)) continue;
    await rm(photoPath(id), { force: true });
  }
}
