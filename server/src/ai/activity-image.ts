import sharp from "sharp";
import type { ActivityContent } from "../../../shared/activity";
import type { ImageKind } from "../../../shared/constants";
import { scrubFreeText } from "./privacy";
import { AiError } from "./provider";
import { getImageProvider } from "./image-provider";

/** A4 at 200 DPI with a ~12mm white margin. */
const A4 = { width: 1654, height: 2339, margin: 100 };

export interface GeneratedImage {
  data: Buffer;
  mime: "image/png" | "image/webp";
  width: number;
  height: number;
  model: string;
  provider: string;
}

/**
 * Build a generic, anonymous prompt from the activity's theme. Only the activity's own
 * text (title, drawing guide, pieces) and an approximate age are used; child nicknames are
 * scrubbed in case a family typed them into a custom activity.
 */
export function buildImagePrompt(kind: ImageKind, c: ActivityContent, childNames: string[]): string {
  const clean = (s: string, n = 120) => scrubFreeText(s, childNames, n);
  const age = Math.max(2, Math.min(14, c.ageRange.min));
  const subject = clean(c.title);
  const guide = (c.printable?.drawingGuide ?? []).slice(0, 6).map((g) => clean(g, 100)).filter(Boolean);

  if (kind === "coloring") {
    const detail =
      age <= 4 ? "very few, very large, simple shapes (toddler level)" : age <= 7 ? "simple shapes with large areas" : "moderate detail, but no tiny enclosed areas";
    return [
      `Create an ORIGINAL black-and-white coloring page for a child aged about ${age}.`,
      `Theme: ${subject}.`,
      guide.length ? `Include: ${guide.join("; ")}.` : "",
      `Style: clean, bold, uniform-weight black outlines; ${detail}; wide empty spaces inside every shape for colouring.`,
      "Pure white background. No colour, no grey, no shading, no hatching, no gradients, no textures.",
      "One centred composition with a generous empty white margin on all sides, portrait orientation, suitable for printing on A4.",
      "Absolutely no text, letters, numbers, logos, signatures or watermarks. No brands, products or copyrighted characters. No people's faces in close-up.",
      "Friendly, gentle and culturally appropriate for Saudi families.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  const pieces = c.materials.slice(0, 6).map((m) => clean(m.name, 60)).filter(Boolean);
  return [
    `Create an ORIGINAL reference illustration of a finished, simple build made from plain, generic, unbranded toy building blocks (ordinary wooden or plastic stacking blocks). Suitable for a child aged about ${age} to copy.`,
    `Build: ${subject}.`,
    guide.length ? `It looks like: ${guide.join("; ")}.` : "",
    pieces.length ? `Uses roughly these pieces: ${pieces.join("; ")}.` : "",
    "Show the whole finished build clearly from a three-quarter (isometric) view on a plain, light, uncluttered background, with soft friendly colours and few, large pieces.",
    "No people, no hands, no text, no letters, no numbers, no logos, no studs with brand marks, no brand-specific or special pieces, no copyrighted characters.",
  ]
    .filter(Boolean)
    .join("\n");
}

/** Coloring page: force pure black & white (no colour/shading survives), then lay out on an A4 page with margins. */
async function toColoringPage(raw: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const inner = { width: A4.width - A4.margin * 2, height: A4.height - A4.margin * 2 };
  const lineArt = await sharp(raw, { limitInputPixels: 60_000_000 })
    .flatten({ background: "#ffffff" })
    .grayscale()
    .normalise()
    .threshold(170)
    .resize({ ...inner, fit: "inside", withoutEnlargement: false, background: "#ffffff" })
    .png()
    .toBuffer();
  const data = await sharp({ create: { width: A4.width, height: A4.height, channels: 3, background: "#ffffff" } })
    .composite([{ input: lineArt, gravity: "center" }])
    .toColourspace("b-w")
    .png({ compressionLevel: 9, palette: true, colours: 2 })
    .toBuffer();
  return { data, width: A4.width, height: A4.height };
}

/** Blocks reference image: re-encode (drops any metadata) and bound the size. */
async function toBlocksImage(raw: Buffer): Promise<{ data: Buffer; width: number; height: number }> {
  const out = await sharp(raw, { limitInputPixels: 60_000_000 })
    .flatten({ background: "#ffffff" })
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 86 })
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, width: out.info.width, height: out.info.height };
}

export async function generateActivityImage(kind: ImageKind, content: ActivityContent, childNames: string[]): Promise<GeneratedImage> {
  const provider = getImageProvider();
  if (!provider) throw new AiError("AI_NOT_CONFIGURED", "images not configured");
  const prompt = buildImagePrompt(kind, content, childNames);
  const raw = await provider.generateImage(prompt, { aspectRatio: kind === "coloring" ? "3:4" : "4:3" });

  let meta: sharp.Metadata;
  try {
    meta = await sharp(raw.data).metadata();
  } catch {
    throw new AiError("AI_INVALID_OUTPUT", "undecodable");
  }
  if (!meta.width || !meta.height || meta.width < 256 || meta.height < 256) throw new AiError("AI_INVALID_OUTPUT", "too_small");

  const processed = kind === "coloring" ? await toColoringPage(raw.data) : await toBlocksImage(raw.data);
  return { ...processed, mime: kind === "coloring" ? "image/png" : "image/webp", model: raw.model, provider: provider.provider };
}
