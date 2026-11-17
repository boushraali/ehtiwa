// Local BM25 retrieval over reference passages. No external service: passages are loaded from
// the database (system context) and cached in memory until a book changes.
import type { ActivityType } from "../../../shared/constants";
import { asSystem } from "../db";
import { tokenize } from "./arabic";

export interface Passage {
  id: string;
  bookId: string;
  bookTitle: string;
  page: number;
  section: string | null;
  text: string;
  /** PDFs are cited by page; DOCX/TXT have no fixed pages and are cited by section. */
  locator: "page" | "section";
}

/** Vocabulary that signals a passage is about this kind of activity. */
export const TYPE_TERMS: Record<ActivityType, string[]> = {
  story: ["قصة", "قصص", "حكاية", "سرد", "رواية", "أحداث", "شخصيات", "القراءة", "ألف قصة"],
  maze: ["متاهة", "مسار", "خطوط", "تتبع"],
  coloring: ["تلوين", "ألوان", "رسم", "يرسم", "يلون", "ورقة", "دهان", "فن"],
  puzzle: ["لغز", "ألغاز", "أحاجي", "أحجية", "تحري", "تخمين", "حل المشكلات", "يحزر"],
  challenge: ["تحدي", "مسابقة", "ألعاب", "يحاول", "أطول مسافة", "تنافس"],
  movement: ["حركة", "حركية", "الركض", "القفز", "التوازن", "الرمي", "ألعاب حركية", "العضلات الكبيرة", "الرقص"],
  building: ["تركيب", "بناء", "يصمم", "مجسم", "كرتون", "منزل", "تصميم"],
  blocks: ["مكعبات", "ركن المكعبات", "بناء", "يبني", "برج", "تركيب"],
  art_home: ["فن", "الفن والرسم", "كولاج", "قص", "لصق", "ألوان", "صناعة", "يصنع", "ركن الفن", "مطبخ"],
};

interface Indexed extends Passage {
  tf: Map<string, number>;
  len: number;
}
interface Index {
  version: string;
  docs: Indexed[];
  df: Map<string, number>;
  avgLen: number;
}
let cache: Index | null = null;

export interface ReadyBook {
  id: string;
  title: string;
  ageMin: number;
  ageMax: number;
}

export async function readyBooks(): Promise<ReadyBook[]> {
  return asSystem(async (db) =>
    (await db.query("select id, title, age_min, age_max from reference_books where status = 'ready' and chunk_count > 0 order by created_at")).rows.map((r) => ({
      id: r.id,
      title: r.title,
      ageMin: r.age_min,
      ageMax: r.age_max,
    })),
  );
}

async function loadIndex(): Promise<Index> {
  const version = await asSystem(
    async (db) =>
      (await db.query("select coalesce(string_agg(id::text || ':' || extract(epoch from updated_at)::text, ',' order by id), '') as v from reference_books where status = 'ready'")).rows[0].v as string,
  );
  if (cache && cache.version === version) return cache;
  const rows = await asSystem(
    async (db) =>
      (
        await db.query(
          `select c.id, c.book_id, b.title, b.file_type, c.page, c.section, c.text from reference_chunks c
             join reference_books b on b.id = c.book_id where b.status = 'ready' order by c.book_id, c.ordinal`,
        )
      ).rows,
  );
  const df = new Map<string, number>();
  const docs: Indexed[] = rows.map((r) => {
    const terms = tokenize(`${r.section ?? ""} ${r.text}`);
    const tf = new Map<string, number>();
    for (const t of terms) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return { id: r.id, bookId: r.book_id, bookTitle: r.title, page: r.page, section: r.section, text: r.text, locator: r.file_type === "pdf" ? "page" : "section", tf, len: terms.length } as Indexed;
  });
  cache = { version, docs, df, avgLen: docs.reduce((s, d) => s + d.len, 0) / Math.max(1, docs.length) };
  return cache;
}

export interface SearchQuery {
  activityType: ActivityType;
  interests: string[];
  materials: string[];
  mood?: string;
  bookIds: string[];
}

/**
 * Returns the best passages for the parent's selections, or [] when nothing is relevant enough.
 * A passage must match the activity type's vocabulary or an interest — materials and mood only
 * re-rank — so a request never "matches" just because a common word appears.
 */
export async function searchPassages(q: SearchQuery, limit = 4): Promise<Passage[]> {
  const idx = await loadIndex();
  const docs = idx.docs.filter((d) => q.bookIds.includes(d.bookId));
  if (!docs.length) return [];

  const weighted = new Map<string, number>();
  const add = (text: string, w: number) => {
    for (const t of tokenize(text)) weighted.set(t, Math.max(weighted.get(t) ?? 0, w));
  };
  TYPE_TERMS[q.activityType].forEach((t) => add(t, 1.2));
  q.interests.forEach((t) => add(t, 1.5));
  q.materials.forEach((t) => add(t, 0.5));
  if (q.mood) add(q.mood, 0.4);
  const required = new Set([...TYPE_TERMS[q.activityType], ...q.interests].flatMap(tokenize));

  const N = idx.docs.length;
  const k1 = 1.4;
  const b = 0.75;
  const scored = docs
    .map((d) => {
      let score = 0;
      let hasRequired = false;
      for (const [term, w] of weighted) {
        const f = d.tf.get(term);
        if (!f) continue;
        if (required.has(term)) hasRequired = true;
        const n = idx.df.get(term) ?? 0;
        const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
        score += w * idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.len) / idx.avgLen)));
      }
      return { d, score: hasRequired ? score : 0 };
    })
    .filter((s) => s.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  const top = scored[0].score;
  return scored
    .filter((s) => s.score >= top * 0.45)
    .slice(0, limit)
    .map(({ d }) => ({ id: d.id, bookId: d.bookId, bookTitle: d.bookTitle, page: d.page, section: d.section, text: d.text, locator: d.locator }));
}

/** Below this BM25 score a passage is not considered related to the request. */
export const MIN_SCORE = 2.5;

/** For tests. */
export function resetSearchCache() {
  cache = null;
}
