// Copies the processed reference library (books, OCR'd pages, search passages and the
// original files) from one database to another — e.g. local dev → Neon — so books do not
// have to be uploaded and OCR'd (and billed) again.
//
// Target = the usual env vars (DATABASE_ADMIN_URL, DATABASE_SSL, STORAGE_DRIVER, OCI_S3_*,
// DATABASE_URL). Source = SOURCE_DATABASE_URL (+ SOURCE_STORAGE_DIR, default .data/uploads).
// Run `npm run db:migrate` against the target first. Idempotent: existing books are skipped.
import pg from "pg";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { storage } from "../server/src/storage";

const src = process.env.SOURCE_DATABASE_URL;
const dst = process.env.DATABASE_ADMIN_URL;
if (!src || !dst) {
  console.error("SOURCE_DATABASE_URL and DATABASE_ADMIN_URL are required.");
  process.exit(1);
}
const srcDir = resolve(process.env.SOURCE_STORAGE_DIR ?? ".data/uploads");
const CONTENT_TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
};

const a = new pg.Client({ connectionString: src });
const b = new pg.Client({ connectionString: dst, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
await a.connect();
await b.connect();

const insert = async (table: string, row: Record<string, unknown>) => {
  const cols = Object.keys(row);
  await b.query(`insert into ${table} (${cols.join(",")}) values (${cols.map((_, i) => `$${i + 1}`).join(",")})`, cols.map((k) => row[k]));
};

try {
  const books = (await a.query("select * from reference_books where status = 'ready' order by created_at")).rows;
  for (const { created_by: _uploader, ...book } of books) {
    if ((await b.query("select 1 from reference_books where id = $1", [book.id])).rowCount) {
      console.log(`skip (already there): ${book.title}`);
      continue;
    }
    // Upload the file first, so the target never lists a book whose file is missing.
    // With STORAGE_DRIVER=none only the searchable text is copied (generation works; the
    // original file can be uploaded later with the same key).
    if (storage().kind === "none") console.warn(`no storage configured — copying text only; upload ${book.file_key} later`);
    else {
      const data = await readFile(resolve(srcDir, book.file_key));
      await storage().put(book.file_key, data, CONTENT_TYPES[String(book.file_key).split(".").pop()!] ?? "application/octet-stream");
    }

    await b.query("begin");
    try {
      await insert("reference_books", book);
      for (const table of ["reference_pages", "reference_chunks"]) {
        const rows = (await a.query(`select * from ${table} where book_id = $1`, [book.id])).rows;
        for (const r of rows) await insert(table, r);
        console.log(`  ${table}: ${rows.length}`);
      }
      await b.query("commit");
      console.log(`copied: ${book.title}`);
    } catch (e) {
      await b.query("rollback");
      throw e;
    }
  }
} finally {
  await a.end();
  await b.end();
}
