import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import type { ZodType } from "zod";
import { AiError, type LlmProvider } from "./provider";

/** Claude via the Anthropic API. Called from the server only; the key never reaches the browser. */
export class AnthropicProvider implements LlmProvider {
  readonly provider = "anthropic";
  private client: Anthropic;

  constructor(
    apiKey: string,
    readonly model: string,
    private effort: "low" | "medium" | "high",
  ) {
    this.client = new Anthropic({ apiKey, timeout: 90_000, maxRetries: 2 });
  }

  async generateStructured<T>({ system, user, schema, maxTokens = 16000 }: { system: string; user: string; schema: ZodType<T>; maxTokens?: number }): Promise<{ output: T; model: string }> {
    let response;
    try {
      response = await this.client.messages.parse({
        model: this.model,
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { format: zodOutputFormat(schema), effort: this.effort },
      });
    } catch (err) {
      throw mapError(err);
    }
    if (response.stop_reason === "refusal") throw new AiError("AI_REFUSED", "refused");
    if (response.stop_reason === "max_tokens") throw new AiError("AI_INVALID_OUTPUT", "truncated");
    if (response.parsed_output == null) throw new AiError("AI_INVALID_OUTPUT", "unparseable");
    return { output: response.parsed_output as T, model: this.model };
  }
}

function mapError(err: unknown): AiError {
  if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) return new AiError("AI_AUTH", "auth");
  if (err instanceof Anthropic.RateLimitError) return new AiError("AI_BUSY", "rate_limited");
  if (err instanceof Anthropic.BadRequestError) return new AiError("AI_ERROR", "bad_request");
  if (err instanceof Anthropic.APIConnectionError) return new AiError("AI_UNAVAILABLE", "connection");
  if (err instanceof Anthropic.APIError) return new AiError(err.status && err.status >= 500 ? "AI_UNAVAILABLE" : "AI_ERROR", `status_${err.status}`);
  // Output that fails schema validation inside .parse() surfaces as a plain error.
  return new AiError("AI_INVALID_OUTPUT", "parse_failed");
}
