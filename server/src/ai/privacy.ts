// Data-minimisation helpers applied to anything that leaves the server for an AI provider.

const ARABIC_DIGITS = /[٠-٩۰-۹]/g;
const toLatinDigits = (s: string) => s.replace(ARABIC_DIGITS, (d) => String((d.charCodeAt(0) & 0xf) % 10));

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/g;
const URL_RE = /\b(?:https?:\/\/|www\.)\S+/gi;
const HANDLE = /(^|\s)@[\w.]{2,}/g;
const LONG_NUMBER = /\d[\d\s-]{5,}\d/g;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Remove identifying details from free text before sending it to a model:
 * child nicknames → «الطفل», plus emails, links, handles and long numbers.
 */
export function scrubFreeText(text: string, names: string[], maxLen = 160): string {
  let out = toLatinDigits(text).slice(0, maxLen * 2);
  for (const name of names.filter((n) => n.trim().length >= 2)) {
    out = out.replace(new RegExp(escapeRe(name.trim()), "giu"), "الطفل");
  }
  out = out.replace(EMAIL, "").replace(URL_RE, "").replace(HANDLE, " ").replace(LONG_NUMBER, "");
  return out.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

export interface PiiFinding {
  kind: "phone" | "email" | "link" | "handle" | "child_name" | "location";
  match: string;
}

const PHONE = /(?:\+?966|00966|0)?5\d{8}\b|\b\d{7,}\b/;
const LOCATION_HINTS = /(مدرسة|مدرسته|مدرستها|روضة|حي\s+\S+|شارع\s+\S+|عنواننا|موقعنا|بيتنا في|سكننا في)/u;

/** Local, on-server personal-information check (nothing is sent anywhere). */
export function findPersonalInfo(text: string, childNames: string[] = []): PiiFinding[] {
  const t = toLatinDigits(text);
  const out: PiiFinding[] = [];
  const phone = t.replace(/[\s-]/g, "").match(PHONE);
  if (phone) out.push({ kind: "phone", match: phone[0] });
  const email = t.match(EMAIL);
  if (email) out.push({ kind: "email", match: email[0] });
  const link = t.match(URL_RE);
  if (link) out.push({ kind: "link", match: link[0] });
  const handle = t.match(HANDLE);
  if (handle) out.push({ kind: "handle", match: handle[0].trim() });
  const loc = t.match(LOCATION_HINTS);
  if (loc) out.push({ kind: "location", match: loc[0] });
  for (const name of childNames) {
    const n = name.trim();
    if (n.length < 2) continue;
    const re = new RegExp(`(^|[\\s\\p{P}])(?:و|ل|ب)?${escapeRe(n)}($|[\\s\\p{P}])`, "iu");
    if (re.test(t)) out.push({ kind: "child_name", match: n });
  }
  return out;
}

export const PII_MESSAGES: Record<PiiFinding["kind"], string> = {
  phone: "يبدو أن النص يحتوي رقم هاتف.",
  email: "يبدو أن النص يحتوي بريدًا إلكترونيًا.",
  link: "يبدو أن النص يحتوي رابطًا.",
  handle: "يبدو أن النص يحتوي معرّف حساب.",
  child_name: "يبدو أن النص يحتوي اسم أحد أطفالكم.",
  location: "يبدو أن النص يذكر مدرسة أو موقعًا.",
};
