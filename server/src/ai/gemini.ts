import { ApiError, FinishReason, GoogleGenAI } from "@google/genai";
import { z, type ZodType } from "zod";
import { AiError, type LlmProvider } from "./provider";

/** Google Gemini via the Gemini API. Called from the server only; the key never reaches the browser. */
export class GeminiProvider implements LlmProvider {
  readonly provider = "gemini";
  private client: GoogleGenAI;

  constructor(
    apiKey: string,
    readonly model: string,
    /** Optional second model, tried only when the primary is overloaded (503/429). */
    private fallbackModel = "",
  ) {
    this.client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 90_000 } });
  }

  async generateStructured<T>({ system, user, schema, maxTokens = 16000 }: { system: string; user: string; schema: ZodType<T>; maxTokens?: number }): Promise<{ output: T; model: string }> {
    // The same Zod schema drives the model's JSON output and the server-side validation.
    const { $schema: _ignored, ...jsonSchema } = z.toJSONSchema(schema) as Record<string, unknown>;
    const request = (model: string) =>
      this.client.models.generateContent({
        model,
        contents: user,
        config: {
          systemInstruction: system,
          responseMimeType: "application/json",
          responseJsonSchema: jsonSchema,
          maxOutputTokens: maxTokens,
        },
      });

    // Gemini returns 503 "high demand" intermittently: retry with backoff, then the optional fallback model.
    const attempts = this.fallbackModel
      ? [
          { model: this.model, wait: 0 },
          { model: this.model, wait: 800 },
          { model: this.fallbackModel, wait: 0 },
          { model: this.fallbackModel, wait: 1500 },
        ]
      : [
          { model: this.model, wait: 0 },
          { model: this.model, wait: 1000 },
          { model: this.model, wait: 3000 },
        ];
    let response;
    let usedModel = this.model;
    let lastErr: unknown;
    for (const { model, wait } of attempts) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try {
        response = await request(model);
        usedModel = model;
        break;
      } catch (err) {
        lastErr = err;
        if (!(err instanceof ApiError && (err.status === 503 || err.status === 429))) break;
      }
    }
    if (!response) throw mapError(lastErr);
    if (response.promptFeedback?.blockReason) throw new AiError("AI_REFUSED", "blocked");
    const finish = response.candidates?.[0]?.finishReason;
    if (finish === FinishReason.SAFETY || finish === FinishReason.PROHIBITED_CONTENT || finish === FinishReason.BLOCKLIST) throw new AiError("AI_REFUSED", "safety");
    if (finish === FinishReason.MAX_TOKENS) throw new AiError("AI_INVALID_OUTPUT", "truncated");
    const text = response.text;
    if (!text) throw new AiError("AI_INVALID_OUTPUT", "empty");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AiError("AI_INVALID_OUTPUT", "not_json");
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) throw new AiError("AI_INVALID_OUTPUT", "schema_mismatch");
    return { output: parsed.data, model: usedModel };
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
