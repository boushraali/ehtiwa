// DOCX and TXT reference files. They have no fixed pages, so content is split into
// sections (by headings when present) and passages are cited by section title, not page.
import mammoth from "mammoth";
import type { ExtractedPage } from "./pipeline";

export type ReferenceFileType = "pdf" | "docx" | "txt";

export const CONTENT_TYPES: Record<ReferenceFileType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain; charset=utf-8",
};

/** Decides the type from the bytes (and the extension for plain text), never from the client's MIME type alone. */
export function detectFileType(data: Buffer, filename: string): ReferenceFileType | null {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  if (data.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) && ext === "docx") return "docx";
  if (ext === "txt" && !data.subarray(0, 8192).includes(0)) return "txt";
  return null;
}

/** UTF-8 (with or without BOM), falling back to Windows-1256 which older Arabic text files use. */
export function decodeText(data: Buffer): string {
  const body = data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf ? data.subarray(3) : data;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(body);
  } catch {
    return new TextDecoder("windows-1256").decode(body);
  }
}

const MAX_SECTION = 6000;
const decodeEntities = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
const stripTags = (html: string) =>
  decodeEntities(
    html
      .replace(/<\/(p|li|tr|h\d)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/t[dh]>/gi, " | ")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();

/** Turns (title, body) sections into numbered parts; long sections are split but keep their title. */
function toParts(sections: { title: string | null; body: string }[]): ExtractedPage[] {
  const parts: ExtractedPage[] = [];
  for (const s of sections) {
    const body = s.body.trim();
    if (body.replace(/\s/g, "").length < 40) continue;
    for (let i = 0; i < body.length; i += MAX_SECTION) {
      parts.push({ page: parts.length + 1, section: s.title?.slice(0, 120) || null, text: body.slice(i, i + MAX_SECTION) });
    }
  }
  return parts.slice(0, 3000);
}

export async function docxSections(data: Buffer): Promise<ExtractedPage[]> {
  const { value: html } = await mammoth.convertToHtml({ buffer: data });
  const sections: { title: string | null; body: string }[] = [];
  const re = /<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi;
  let last = 0;
  let title: string | null = null;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    sections.push({ title, body: stripTags(html.slice(last, m.index)) });
    title = stripTags(m[2]) || null;
    last = re.lastIndex;
  }
  sections.push({ title, body: stripTags(html.slice(last)) });
  return toParts(sections);
}

/** Plain text: a short line on its own (after a blank line) starts a new section; otherwise ~2500-char parts. */
export function textSections(text: string): ExtractedPage[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const sections: { title: string | null; body: string }[] = [{ title: null, body: "" }];
  lines.forEach((raw, i) => {
    const line = raw.trim();
    const prevBlank = i === 0 || !lines[i - 1].trim();
    const nextFilled = !!lines[i + 1]?.trim();
    if (line && prevBlank && nextFilled && line.length <= 60 && !/[.،,؛:!?؟]$/.test(line)) sections.push({ title: line, body: "" });
    else sections[sections.length - 1].body += `${line}\n`;
  });
  const titled = sections.filter((s) => s.title).length;
  if (titled >= 2) return toParts(sections);
  // No usable headings: fixed-size parts on paragraph boundaries.
  const out: { title: string | null; body: string }[] = [];
  let cur = "";
  for (const para of text.split(/\n\s*\n/)) {
    if (cur && cur.length + para.length > 2500) {
      out.push({ title: `الجزء ${out.length + 1}`, body: cur });
      cur = "";
    }
    cur += `${para.trim()}\n`;
  }
  if (cur.trim()) out.push({ title: `الجزء ${out.length + 1}`, body: cur });
  return toParts(out);
}
