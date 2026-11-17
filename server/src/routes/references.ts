import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { adminDb, requireAuth } from "../auth";
import { parse } from "../http";
import { badRequest, conflict, HttpError, notFound } from "../errors";
import { config } from "../config";
import { newReferenceKey, storage } from "../storage";
import { getOcr, OCR_ESTIMATE } from "../reference/ocr";
import { ingestSections, ingestTextLayer, isProcessing, pdfPageCount, runOcr, type ExtractedPage } from "../reference/pipeline";
import { CONTENT_TYPES, decodeText, detectFileType, docxSections, textSections, type ReferenceFileType } from "../reference/documents";

/** Assumed list prices for a Flash-Lite class model, used only for the on-screen estimate. */
const PRICE_PER_M = { input: 0.1, output: 0.4 };

const Meta = z.object({
  title: z.string().trim().min(2, "اكتبوا اسم الكتاب.").max(200),
  publisher: z.string().trim().max(200).optional().default(""),
  ageMin: z.coerce.number().int().min(1).max(18).default(3),
  ageMax: z.coerce.number().int().min(1).max(18).default(6),
});
const Patch = Meta.partial();

const Id = z.string().uuid();

/** Reads the uploaded PDF and its text fields (fields must be sent before the file). */
async function readUpload(req: FastifyRequest): Promise<{ data: Buffer; filename: string; fields: Record<string, string> }> {
  const maxMb = config().REFERENCE_MAX_MB;
  const file = await req.file({ limits: { fileSize: maxMb * 1024 * 1024, files: 1, fields: 6 } });
  if (!file) throw badRequest("اختاروا ملفًا بصيغة PDF أو DOCX أو TXT.");
  let data: Buffer;
  try {
    data = await file.toBuffer();
  } catch {
    throw new HttpError(413, "TOO_LARGE", `حجم الكتاب أكبر من ${maxMb} ميغابايت.`);
  }
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(file.fields)) {
    const f = Array.isArray(v) ? v[0] : v;
    if (f && "value" in f && typeof f.value === "string") fields[k] = f.value;
  }
  return { data, filename: file.filename ?? "", fields };
}

interface Prepared {
  type: ReferenceFileType;
  pageCount: number;
  /** Ready-made sections for DOCX/TXT; PDFs go through the text layer / OCR pipeline. */
  parts: ExtractedPage[] | null;
}

/** Validates the real file content and parses DOCX/TXT before anything is stored. */
async function prepare(data: Buffer, filename: string): Promise<Prepared> {
  const type = detectFileType(data, filename);
  if (!type) throw badRequest("نوع الملف غير مدعوم. المسموح: PDF أو DOCX أو TXT.");
  if (type === "pdf") {
    try {
      return { type, pageCount: await pdfPageCount(data), parts: null };
    } catch {
      throw badRequest("الملف ليس PDF صالحًا أو أنه محمي بكلمة مرور.");
    }
  }
  let parts: ExtractedPage[];
  try {
    parts = type === "docx" ? await docxSections(data) : textSections(decodeText(data));
  } catch {
    throw badRequest("تعذّرت قراءة ملف Word. تأكدوا أنه بصيغة DOCX (وليس DOC القديمة) وغير تالف.");
  }
  if (!parts.length) throw badRequest("لم نجد نصًا قابلًا للاستخدام في الملف.");
  return { type, pageCount: parts.length, parts };
}

const ingest = (id: string, data: Buffer, p: Prepared) => (p.parts ? ingestSections(id, p.parts) : ingestTextLayer(id, data));

const toBook = (r: Record<string, unknown>) => {
  const pending = r.pages_pending as number;
  const inTok = pending * OCR_ESTIMATE.inputTokensPerPage;
  const outTok = pending * OCR_ESTIMATE.outputTokensPerPage;
  return {
    id: r.id,
    title: r.title,
    publisher: r.publisher,
    ageMin: r.age_min,
    ageMax: r.age_max,
    fileBytes: r.file_bytes,
    fileType: r.file_type,
    pageCount: r.page_count,
    status: r.status,
    processing: isProcessing(r.id as string),
    pagesTextLayer: r.pages_text_layer,
    pagesOcr: r.pages_ocr,
    pagesPending: pending,
    pagesDuplicate: r.pages_duplicate,
    chunkCount: r.chunk_count,
    ocrModel: r.ocr_model,
    error: r.error,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ocrEstimate: pending
      ? { pages: pending, inputTokens: inTok, outputTokens: outTok, usd: Math.round(((inTok * PRICE_PER_M.input + outTok * PRICE_PER_M.output) / 1e6) * 1000) / 1000 }
      : null,
  };
};

export async function referenceRoutes(app: FastifyInstance) {
  app.get("/api/admin/references", async (req) => {
    const books = await adminDb(req, async (db) => (await db.query("select * from reference_books order by created_at")).rows);
    const ocr = getOcr();
    return { books: books.map(toBook), ocr: { configured: !!ocr, model: ocr?.model ?? null }, pricing: PRICE_PER_M };
  });

  app.post("/api/admin/references", async (req, reply) => {
    const a = requireAuth(req);
    await adminDb(req, async () => {}); // role check before reading the upload
    const { data, filename, fields } = await readUpload(req);
    const meta = parse(Meta, fields);
    if (meta.ageMin > meta.ageMax) throw badRequest("الفئة العمرية غير صحيحة.");
    const prepared = await prepare(data, filename);
    const key = newReferenceKey(prepared.type);
    await storage().put(key, data, CONTENT_TYPES[prepared.type]);
    const id = await adminDb(req, async (db) =>
      (
        await db.query(
          `insert into reference_books (title, publisher, age_min, age_max, file_key, file_bytes, page_count, file_type, created_by)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
          [meta.title, meta.publisher || null, meta.ageMin, meta.ageMax, key, data.length, prepared.pageCount, prepared.type, a.userId],
        )
      ).rows[0].id as string,
    );
    await ingest(id, data, prepared);
    const row = await adminDb(req, async (db) => (await db.query("select * from reference_books where id = $1", [id])).rows[0]);
    return reply.code(201).send({ book: toBook(row) });
  });

  /** Replace the file of an existing book: its pages, passages and index are rebuilt from scratch. */
  app.post<{ Params: { id: string } }>("/api/admin/references/:id/replace", async (req) => {
    const id = parse(Id, req.params.id);
    const old = await adminDb(req, async (db) => (await db.query("select file_key from reference_books where id = $1", [id])).rows[0]);
    if (!old) throw notFound("الكتاب");
    if (isProcessing(id)) throw conflict("الكتاب قيد المعالجة الآن. انتظروا حتى تنتهي.");
    const { data, filename } = await readUpload(req);
    const prepared = await prepare(data, filename);
    const key = newReferenceKey(prepared.type);
    await storage().put(key, data, CONTENT_TYPES[prepared.type]);
    await adminDb(req, (db) =>
      db.query(
        `update reference_books set file_key = $2, file_bytes = $3, page_count = $4, file_type = $5, status = 'uploaded', pages_ocr = 0, error = null, updated_at = now() where id = $1`,
        [id, key, data.length, prepared.pageCount, prepared.type],
      ),
    );
    await storage().remove(old.file_key).catch(() => {});
    await ingest(id, data, prepared);
    const row = await adminDb(req, async (db) => (await db.query("select * from reference_books where id = $1", [id])).rows[0]);
    return { book: toBook(row) };
  });

  app.patch<{ Params: { id: string } }>("/api/admin/references/:id", async (req) => {
    const id = parse(Id, req.params.id);
    const b = parse(Patch, req.body);
    const row = await adminDb(req, async (db) => {
      const cur = (await db.query("select * from reference_books where id = $1", [id])).rows[0];
      if (!cur) throw notFound("الكتاب");
      const ageMin = b.ageMin ?? cur.age_min;
      const ageMax = b.ageMax ?? cur.age_max;
      if (ageMin > ageMax) throw badRequest("الفئة العمرية غير صحيحة.");
      return (
        await db.query("update reference_books set title = $2, publisher = $3, age_min = $4, age_max = $5, updated_at = now() where id = $1 returning *", [
          id,
          b.title ?? cur.title,
          b.publisher === undefined ? cur.publisher : b.publisher || null,
          ageMin,
          ageMax,
        ])
      ).rows[0];
    });
    return { book: toBook(row) };
  });

  /** Starts OCR for the pages that still have no usable text. Runs in the background. */
  app.post<{ Params: { id: string } }>("/api/admin/references/:id/process", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = parse(Id, req.params.id);
    const row = await adminDb(req, async (db) => (await db.query("select status, pages_pending from reference_books where id = $1", [id])).rows[0]);
    if (!row) throw notFound("الكتاب");
    if (!getOcr())
      throw new HttpError(503, "OCR_NOT_CONFIGURED", "خدمة استخراج النص (OCR) غير مفعّلة: يحتاج الخادم إلى GEMINI_API_KEY. لم تُعالج أي صفحة.");
    if (isProcessing(id) || row.status === "processing") throw conflict("المعالجة جارية بالفعل.");
    if (!["needs_ocr", "failed"].includes(row.status) || row.pages_pending === 0) throw badRequest("لا توجد صفحات تحتاج معالجة.");
    void runOcr(id, req.log);
    return reply.code(202).send({ ok: true });
  });

  app.delete<{ Params: { id: string } }>("/api/admin/references/:id", async (req) => {
    const id = parse(Id, req.params.id);
    if (isProcessing(id)) throw conflict("الكتاب قيد المعالجة الآن. انتظروا حتى تنتهي ثم احذفوه.");
    // Pages and passages are removed by ON DELETE CASCADE; then the private file.
    const key = await adminDb(req, async (db) => (await db.query("delete from reference_books where id = $1 returning file_key", [id])).rows[0]?.file_key as string | undefined);
    if (!key) throw notFound("الكتاب");
    await storage().remove(key).catch(() => {});
    return { ok: true };
  });

  /** The original PDF, for reviewers only (never a public link). */
  app.get<{ Params: { id: string } }>("/api/admin/references/:id/file", async (req, reply) => {
    const id = parse(Id, req.params.id);
    const row = await adminDb(req, async (db) => (await db.query("select file_key, file_type from reference_books where id = $1", [id])).rows[0]);
    if (!row) throw notFound("الكتاب");
    const type = row.file_type as ReferenceFileType;
    // PDF/TXT open in the browser; DOCX downloads. Local: streamed after the role check; OCI: a 5-minute presigned link.
    return storage().deliver(reply, row.file_key, { contentType: CONTENT_TYPES[type], downloadName: type === "docx" ? "reference.docx" : undefined });
  });

  /** Lets the reviewer verify the extracted passages and their page numbers. */
  app.get<{ Params: { id: string } }>("/api/admin/references/:id/passages", async (req) => {
    const id = parse(Id, req.params.id);
    const q = parse(z.object({ page: z.coerce.number().int().min(1).optional() }), req.query);
    const rows = await adminDb(
      req,
      async (db) =>
        (await db.query("select page, section, text from reference_chunks where book_id = $1 and ($2::int is null or page = $2) order by ordinal limit 60", [id, q.page ?? null])).rows,
    );
    return { passages: rows };
  });
}
