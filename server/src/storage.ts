import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { FastifyReply } from "fastify";
import { config } from "./config";
import { badRequest, HttpError } from "./errors";

/**
 * Private photo storage. Objects are never public:
 *  - local: files on disk, streamed by the API after an authorization check;
 *  - oci:   a private OCI Object Storage bucket (S3-compatible API); the API checks
 *           authorization, then redirects to a short-lived presigned URL.
 */
export interface StorageDriver {
  readonly kind: "local" | "oci" | "none";
  put(key: string, data: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
  deliver(reply: FastifyReply, key: string, opts?: DeliverOptions): Promise<FastifyReply>;
}

export interface DeliverOptions {
  contentType?: string;
  /** ASCII file name; when set the browser downloads instead of displaying. */
  downloadName?: string;
}

const disposition = (name?: string) => (name ? `attachment; filename="${name.replace(/[^\w.-]/g, "_")}"` : "inline");

class LocalStorage implements StorageDriver {
  readonly kind = "local" as const;
  private root = resolve(config().STORAGE_LOCAL_DIR);
  private path(key: string) {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error("invalid storage key");
    return p;
  }
  async put(key: string, data: Buffer) {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, data);
  }
  async get(key: string) {
    return readFile(this.path(key));
  }
  async remove(key: string) {
    await rm(this.path(key), { force: true });
  }
  async deliver(reply: FastifyReply, key: string, opts: DeliverOptions = {}) {
    const data = await readFile(this.path(key));
    return reply
      .header("Cache-Control", "private, no-store")
      .header("Content-Disposition", disposition(opts.downloadName))
      .type(opts.contentType ?? "image/webp")
      .send(data);
  }
}

class OciStorage implements StorageDriver {
  readonly kind = "oci" as const;
  private s3: S3Client;
  private bucket: string;
  constructor() {
    const c = config();
    this.bucket = c.OCI_S3_BUCKET;
    // OCI Object Storage S3 compatibility endpoint:
    // https://<namespace>.compat.objectstorage.<region>.oraclecloud.com
    this.s3 = new S3Client({
      region: c.OCI_S3_REGION,
      endpoint: c.OCI_S3_ENDPOINT,
      forcePathStyle: true,
      credentials: { accessKeyId: c.OCI_S3_ACCESS_KEY_ID, secretAccessKey: c.OCI_S3_SECRET_ACCESS_KEY },
      // Newer AWS SDKs add CRC checksums by default, which S3-compatible stores (OCI, R2…) may reject.
      requestChecksumCalculation: "WHEN_REQUIRED",
      responseChecksumValidation: "WHEN_REQUIRED",
    });
  }
  async put(key: string, data: Buffer, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: contentType }));
  }
  async get(key: string) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
  async deliver(reply: FastifyReply, key: string, opts: DeliverOptions = {}) {
    const cmd = new GetObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ResponseContentDisposition: disposition(opts.downloadName),
      ...(opts.contentType ? { ResponseContentType: opts.contentType } : {}),
    });
    const url = await getSignedUrl(this.s3, cmd, { expiresIn: config().PHOTO_URL_TTL_SECONDS });
    return reply.header("Cache-Control", "private, no-store").redirect(url, 302);
  }
}

/** No bucket configured yet: every file operation fails with a clear, honest message. */
class NoStorage implements StorageDriver {
  readonly kind = "none" as const;
  private fail(): never {
    throw new HttpError(503, "STORAGE_NOT_CONFIGURED", "حفظ الصور والملفات غير متاح حاليًا على المنصة. يمكنكم استخدام بقية الخدمات بشكل طبيعي.");
  }
  async put(): Promise<void> {
    this.fail();
  }
  async get(): Promise<Buffer> {
    this.fail();
  }
  async remove() {
    /* nothing was ever stored */
  }
  async deliver(): Promise<FastifyReply> {
    this.fail();
  }
}

let driver: StorageDriver | null = null;
export function storage(): StorageDriver {
  if (!driver) {
    const d = config().STORAGE_DRIVER;
    driver = d === "oci" ? new OciStorage() : d === "none" ? new NoStorage() : new LocalStorage();
  }
  return driver;
}

/**
 * Validate and normalise an uploaded photo:
 *  - decodes the actual bytes (not the client-declared type) and accepts JPEG/PNG/WebP/HEIF only;
 *  - re-encodes to WebP, max 1600px, which also strips EXIF/GPS metadata (location privacy).
 */
export async function processPhoto(input: Buffer): Promise<{ data: Buffer; contentType: string }> {
  const maxBytes = config().PHOTO_MAX_MB * 1024 * 1024;
  if (input.length > maxBytes) throw badRequest(`حجم الصورة أكبر من ${config().PHOTO_MAX_MB} ميغابايت.`);
  let meta: sharp.Metadata;
  try {
    meta = await sharp(input, { limitInputPixels: 60_000_000 }).metadata();
  } catch {
    throw badRequest("تعذّر قراءة الملف. اختاروا صورة بصيغة JPG أو PNG أو WebP.");
  }
  if (!meta.format || !["jpeg", "png", "webp", "heif"].includes(meta.format))
    throw badRequest("صيغة الملف غير مدعومة. اختاروا صورة بصيغة JPG أو PNG أو WebP.");
  try {
    const data = await sharp(input, { limitInputPixels: 60_000_000 })
      .rotate() // honour orientation before metadata is dropped
      .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer(); // sharp drops EXIF/XMP/GPS unless withMetadata() is called
    return { data, contentType: "image/webp" };
  } catch {
    throw badRequest("تعذّرت معالجة الصورة. جرّبوا صورة بصيغة JPG.");
  }
}

export const newPhotoKey = (familyId: string) => `families/${familyId}/memories/${randomUUID()}.webp`;
export const newActivityImageKey = (familyId: string, ext: "png" | "webp") => `families/${familyId}/activity-images/${randomUUID()}.${ext}`;
export const newReferenceKey = (ext: "pdf" | "docx" | "txt" = "pdf") => `references/${randomUUID()}.${ext}`;
