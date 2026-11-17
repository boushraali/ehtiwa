// Reference book processing: text-layer extraction → (optional) OCR → de-duplication → passages.
// Book text is never logged; logs carry book ids, counts and error codes only.
import { extractText, getDocumentProxy } from "unpdf";
import { PDFDocument } from "pdf-lib";
import { asSystem, type DbClient } from "../db";
import { storage } from "../storage";
import { AiError } from "../ai/provider";
import { getOcr, type OcrPage } from "./ocr";
import { isUsableArabic, similarity } from "./arabic";

export interface ExtractedPage {
  page: number;
  section: string | null;
  text: string;
}

/** Page count + the pages whose embedded text is real Arabic. Everything else needs OCR. */
export async function readTextLayer(pdf: Buffer): Promise<{ pageCount: number; usable: ExtractedPage[] }> {
  const doc = await getDocumentProxy(new Uint8Array(pdf));
  const { totalPages, text } = await extractText(doc, { mergePages: false });
  const usable: ExtractedPage[] = [];
  (text as string[]).forEach((t, i) => {
    if (!isUsableArabic(t)) return;
    const clean = t.replace(/[ \t]+/g, " ").trim();
    const firstLine = clean.split("\n").find((l) => l.trim().length >= 3)?.trim() ?? "";
    usable.push({ page: i + 1, section: firstLine.length <= 80 ? firstLine : null, text: clean });
  });
  return { pageCount: totalPages, usable };
}

/** Validates the bytes are a PDF and returns its page count (throws on anything else). */
export async function pdfPageCount(pdf: Buffer): Promise<number> {
  if (pdf.subarray(0, 5).toString("latin1") !== "%PDF-") throw new Error("not_pdf");
  const doc = await PDFDocument.load(pdf, { ignoreEncryption: false, updateMetadata: false });
  return doc.getPageCount();
}

async function savePages(db: DbClient, bookId: string, pages: (ExtractedPage & { method: "text_layer" | "ocr" })[]) {
  for (const p of pages)
    await db.query(
      `insert into reference_pages (book_id, page, section, text, method) values ($1, $2, $3, $4, $5)
       on conflict (book_id, page) do update set section = excluded.section, text = excluded.text, method = excluded.method, duplicate_of = null`,
      [bookId, p.page, p.section || null, p.text, p.method],
    );
}

/** After upload/replace: store the text-layer pages and decide whether OCR is needed. */
export async function ingestTextLayer(bookId: string, pdf: Buffer) {
  const { pageCount, usable } = await readTextLayer(pdf);
  await asSystem(async (db) => {
    await db.query("delete from reference_pages where book_id = $1", [bookId]);
    await db.query("delete from reference_chunks where book_id = $1", [bookId]);
    await savePages(db, bookId, usable.map((p) => ({ ...p, method: "text_layer" as const })));
  });
  await finalize(bookId, pageCount);
}

/** DOCX/TXT: already split into numbered sections; no OCR is ever needed. */
export async function ingestSections(bookId: string, parts: ExtractedPage[]) {
  await asSystem(async (db) => {
    await db.query("delete from reference_pages where book_id = $1", [bookId]);
    await db.query("delete from reference_chunks where book_id = $1", [bookId]);
    await savePages(db, bookId, parts.map((p) => ({ ...p, method: "text_layer" as const })));
  });
  await finalize(bookId, parts.length);
}

const running = new Set<string>();
export const isProcessing = (bookId: string) => running.has(bookId);

/**
 * OCR every page that has no usable text yet, in small batches, saving each batch so an
 * interruption never re-bills finished pages. Runs in the background; the admin page polls.
 */
export async function runOcr(bookId: string, log: { info: (o: object, m: string) => void; warn: (o: object, m: string) => void }) {
  if (running.has(bookId)) return;
  const ocr = getOcr();
  if (!ocr) throw new AiError("AI_NOT_CONFIGURED", "not configured");
  running.add(bookId);
  try {
    const book = await asSystem(async (db) => {
      await db.query("update reference_books set status = 'processing', error = null, ocr_model = $2, updated_at = now() where id = $1", [bookId, ocr.model]);
      return (await db.query("select file_key, page_count from reference_books where id = $1", [bookId])).rows[0] as { file_key: string; page_count: number };
    });
    const pdf = await storage().get(book.file_key);
    const src = await PDFDocument.load(pdf);
    const done = new Set<number>(await asSystem(async (db) => (await db.query("select page from reference_pages where book_id = $1", [bookId])).rows.map((r) => r.page as number)));
    const pending = Array.from({ length: book.page_count }, (_, i) => i + 1).filter((p) => !done.has(p));

    let failures = 0;
    let consecutive = 0;
    let lastCode = "";
    const transcribe = async (pages: number[]): Promise<void> => {
      const out = await PDFDocument.create();
      (await out.copyPages(src, pages.map((p) => p - 1))).forEach((pg) => out.addPage(pg));
      let result: OcrPage[];
      try {
        result = await ocr.transcribe(await out.save(), pages.length);
      } catch (err) {
        // A too-long answer → split the batch; other errors → keep pages pending for a retry.
        if (err instanceof AiError && err.message === "truncated" && pages.length > 1) {
          const mid = Math.ceil(pages.length / 2);
          await transcribe(pages.slice(0, mid));
          await transcribe(pages.slice(mid));
          return;
        }
        if (err instanceof AiError && (err.code === "AI_AUTH" || err.code === "AI_NOT_CONFIGURED")) throw err;
        failures++;
        consecutive++;
        lastCode = err instanceof AiError ? err.code : "error";
        log.warn({ bookId, pages: pages.length, code: err instanceof AiError ? err.code : "error" }, "reference OCR batch failed");
        return;
      }
      const rows = result
        .filter((r) => r.index >= 1 && r.index <= pages.length)
        .map((r) => ({
          page: pages[r.index - 1],
          section: r.section.trim().slice(0, 120) || null,
          // Non-content pages are stored empty so they are not OCR-ed again nor searched.
          text: r.kind === "content" ? r.text.trim() : "",
          method: "ocr" as const,
        }));
      consecutive = 0;
      await asSystem(async (db) => {
        await savePages(db, bookId, rows);
        await db.query("update reference_books set pages_ocr = pages_ocr + $2, updated_at = now() where id = $1", [bookId, rows.length]);
      });
    };

    for (let i = 0; i < pending.length; i += 6) {
      // Three failed batches in a row = the service is down/overloaded: stop instead of burning time.
      if (consecutive >= 3) break;
      await transcribe(pending.slice(i, i + 6));
    }
    const message = !failures
      ? null
      : lastCode === "AI_BUSY" || consecutive >= 3
        ? "خدمة Gemini مشغولة أو غير متاحة الآن، فتوقفت المعالجة. أعيدوا المحاولة لاحقًا لإكمال الصفحات المتبقية (لن تُعاد الصفحات المكتملة)."
        : "تعذّرت معالجة بعض الصفحات. أعيدوا المحاولة لإكمالها (لن تُعاد الصفحات المكتملة).";
    await finalize(bookId, book.page_count, message);
    log.info({ bookId, failures }, "reference OCR finished");
  } catch (err) {
    const msg = err instanceof AiError && err.code === "AI_AUTH" ? "رفضت خدمة Gemini المفتاح. راجعوا GEMINI_API_KEY على الخادم." : "تعذّرت المعالجة. أعيدوا المحاولة لاحقًا.";
    await asSystem((db) => db.query("update reference_books set status = 'failed', error = $2, updated_at = now() where id = $1", [bookId, msg])).catch(() => {});
    log.warn({ bookId, code: err instanceof AiError ? err.code : "error" }, "reference OCR stopped");
  } finally {
    running.delete(bookId);
  }
}

/** De-duplicate pages, rebuild passages and set the book status from what is stored. */
export async function finalize(bookId: string, pageCount: number, error: string | null = null) {
  await asSystem(async (db) => {
    const pages = (await db.query("select page, section, text, method from reference_pages where book_id = $1 order by page", [bookId])).rows as (ExtractedPage & { method: string })[];
    const kept: (ExtractedPage & { method: string })[] = [];
    let duplicates = 0;
    for (const p of pages) {
      if (!p.text) continue;
      const dup = kept.find((k) => similarity(k.text, p.text) >= 0.6);
      if (dup) {
        duplicates++;
        await db.query("update reference_pages set duplicate_of = $3 where book_id = $1 and page = $2", [bookId, p.page, dup.page]);
        continue;
      }
      kept.push(p);
    }

    await db.query("delete from reference_chunks where book_id = $1", [bookId]);
    let ordinal = 0;
    let lastSection: string | null = null;
    for (const p of kept) {
      const section: string | null = p.section || lastSection;
      lastSection = section;
      for (const text of chunkPage(p.text))
        await db.query("insert into reference_chunks (book_id, ordinal, page, section, text) values ($1, $2, $3, $4, $5)", [bookId, ordinal++, p.page, section, text]);
    }

    const pending = pageCount - pages.length;
    const byMethod = (m: string) => pages.filter((p) => p.method === m).length;
    const status = pending > 0 ? "needs_ocr" : ordinal > 0 ? "ready" : "failed";
    await db.query(
      `update reference_books set status = $2, pages_text_layer = $3, pages_ocr = $4, pages_pending = $5, pages_duplicate = $6,
              chunk_count = $7, error = $8, updated_at = now() where id = $1`,
      [bookId, status, byMethod("text_layer"), byMethod("ocr"), pending, duplicates, ordinal, status === "failed" && !error ? "لم يُستخرج أي نص قابل للبحث من الكتاب." : error],
    );
  });
}

/** Split one page into passages of roughly 400–1300 characters at paragraph/sentence boundaries. */
export function chunkPage(text: string, max = 1300, min = 400): string[] {
  const parts = text
    .split(/\n+/)
    .flatMap((para) => (para.length <= max ? [para] : para.split(/(?<=[.؟!؛])\s+/)))
    .map((s) => s.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let cur = "";
  for (const part of parts) {
    if (cur && cur.length + part.length + 1 > max) {
      chunks.push(cur);
      cur = "";
    }
    cur = cur ? `${cur}\n${part}` : part.slice(0, max * 2);
  }
  if (cur) {
    if (chunks.length && cur.length < min && chunks[chunks.length - 1].length + cur.length < max * 1.4) chunks[chunks.length - 1] += `\n${cur}`;
    else chunks.push(cur);
  }
  return chunks.filter((c) => c.replace(/\s/g, "").length >= 60);
}

/** After a server restart, a run that was in progress is reported honestly instead of hanging. */
export async function resetInterruptedRuns() {
  await asSystem((db) =>
    db.query("update reference_books set status = 'needs_ocr', error = 'انقطعت المعالجة بسبب إعادة تشغيل الخادم. أعيدوا المحاولة لإكمالها.' where status = 'processing'"),
  ).catch(() => {});
}
