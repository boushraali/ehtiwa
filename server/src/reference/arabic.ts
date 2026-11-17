// Arabic text helpers for the reference library: quality checks on extracted text,
// normalisation + light stemming for search, and near-duplicate page detection.

const ARABIC_LETTER = /[ء-ي]/g;
/** Characters that show up when a legacy-encoded Arabic font is extracted as Latin-1 glyphs. */
const MOJIBAKE = /[¡-˿‘-›∀-⋿Α-ω]/g;

/**
 * Is this page's extracted text real, readable Arabic? Legacy InDesign Arabic fonts extract as
 * Latin symbols («áeRôdG» for «الرزمة»), and scanned pages extract as nothing at all.
 */
export function isUsableArabic(text: string): boolean {
  const t = text.replace(/\s+/g, "");
  if (t.length < 40) return false;
  const arabic = (t.match(ARABIC_LETTER) ?? []).length;
  const garbled = (t.match(MOJIBAKE) ?? []).length;
  return arabic / t.length >= 0.5 && garbled / t.length < 0.05;
}

export function normalizeArabic(s: string): string {
  return s
    .replace(/[ً-ٰٟـ]/g, "") // harakat, superscript alef, tatweel
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toLowerCase();
}

const STOPWORDS = new Set(
  [
    "في", "من", "على", "الى", "إلى", "عن", "مع", "او", "أو", "ثم", "ان", "أن", "إن", "كان", "كانت", "هذا", "هذه", "ذلك", "تلك",
    "التي", "الذي", "الذين", "ما", "ماذا", "لا", "لم", "لن", "قد", "كل", "كما", "بعد", "قبل", "عند", "حتى", "اذا", "إذا", "هو", "هي",
    "هم", "به", "بها", "له", "لها", "لهم", "فيه", "فيها", "منه", "منها", "عليه", "عليها", "بين", "اي", "أي", "يتم", "او", "و", "ب", "ل",
    "the", "and", "of",
  ].map(normalizeArabic),
);

/** Light stemmer: strips the definite article / common prefixes and a few plural/feminine suffixes. */
export function stem(word: string): string {
  let w = word;
  for (const p of ["وال", "بال", "كال", "فال", "لل", "ال"]) {
    if (w.startsWith(p) && w.length - p.length >= 3) {
      w = w.slice(p.length);
      break;
    }
  }
  if (w.length > 4 && w.startsWith("و")) w = w.slice(1);
  for (const s of ["ات", "ون", "ين", "ها", "هم", "يه", "ه", "ي"]) {
    if (w.endsWith(s) && w.length - s.length >= 3) {
      w = w.slice(0, -s.length);
      break;
    }
  }
  return w;
}

export function tokenize(s: string): string[] {
  return normalizeArabic(s)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w))
    .map(stem)
    .filter((w) => w.length >= 2);
}

/** Jaccard similarity of word 3-shingles; ≥0.6 means the same page content (e.g. a repeated scan). */
export function similarity(a: string, b: string): number {
  const sh = (s: string) => {
    const w = tokenize(s);
    const out = new Set<string>();
    for (let i = 0; i + 2 < w.length; i++) out.add(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
    return out;
  };
  const A = sh(a);
  const B = sh(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
