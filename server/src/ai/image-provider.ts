import { ApiError, GoogleGenAI, Modality } from "@google/genai";
import { config } from "../config";
import { AiError } from "./provider";

/**
 * Text-to-image provider used for coloring pages and blocks reference images.
 * Receives a generic prompt only — never names, photos, or account data.
 */
export interface ImageProvider {
  readonly provider: string;
  readonly model: string;
  generateImage(prompt: string, opts: { aspectRatio: "3:4" | "4:3" | "1:1" }): Promise<{ data: Buffer; mime: string; model: string }>;
}

const ACCEPTED = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_RAW_BYTES = 15 * 1024 * 1024;

class GeminiImageProvider implements ImageProvider {
  readonly provider = "gemini";
  private client: GoogleGenAI;
  constructor(
    apiKey: string,
    readonly model: string,
  ) {
    this.client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 120_000 } });
  }

  async generateImage(prompt: string, { aspectRatio }: { aspectRatio: "3:4" | "4:3" | "1:1" }) {
    let response;
    let lastErr: unknown;
    // Same overload handling as text generation: brief retries on 503/429.
    for (const wait of [0, 1500, 4000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        response = await this.client.models.generateContent({
          model: this.model,
          contents: prompt,
          config: { responseModalities: [Modality.TEXT, Modality.IMAGE], imageConfig: { aspectRatio } },
        });
        break;
      } catch (err) {
        lastErr = err;
        if (!(err instanceof ApiError && (err.status === 503 || err.status === 429))) break;
      }
    }
    if (!response) throw mapError(lastErr);
    if (response.promptFeedback?.blockReason) throw new AiError("AI_REFUSED", "blocked");
    const part = response.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
    const inline = part?.inlineData;
    if (!inline?.data) {
      const reason = response.candidates?.[0]?.finishReason;
      throw new AiError(reason && /SAFETY|PROHIBITED|BLOCK|IMAGE_SAFETY/.test(String(reason)) ? "AI_REFUSED" : "AI_INVALID_OUTPUT", "no_image");
    }
    const mime = (inline.mimeType ?? "").toLowerCase();
    if (!ACCEPTED.has(mime)) throw new AiError("AI_INVALID_OUTPUT", "unexpected_mime");
    const data = Buffer.from(inline.data, "base64");
    if (!data.length || data.length > MAX_RAW_BYTES) throw new AiError("AI_INVALID_OUTPUT", "bad_size");
    return { data, mime, model: this.model };
  }
}

function mapError(err: unknown): AiError {
  if (err instanceof ApiError) {
    if (err.status === 401 || err.status === 403) return new AiError("AI_AUTH", "auth");
    if (err.status === 429) return new AiError("AI_BUSY", "rate_limited");
    if (err.status >= 500) return new AiError("AI_UNAVAILABLE", `status_${err.status}`);
    return new AiError("AI_ERROR", `status_${err.status}`);
  }
  return new AiError("AI_UNAVAILABLE", "connection");
}

let instance: ImageProvider | null | undefined;
export function getImageProvider(): ImageProvider | null {
  if (instance !== undefined) return instance;
  const c = config();
  instance = c.IMAGE_PROVIDER === "gemini" && c.GEMINI_API_KEY ? new GeminiImageProvider(c.GEMINI_API_KEY, c.GEMINI_IMAGE_MODEL) : null;
  return instance;
}
/** For tests. */
export function setImageProvider(p: ImageProvider | null | undefined) {
  instance = p;
}
