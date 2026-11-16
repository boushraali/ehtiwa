import type { ZodType } from "zod";
import { config } from "../config";
import { AnthropicProvider } from "./anthropic";
import { GeminiProvider } from "./gemini";

export type AiErrorCode =
  | "AI_NOT_CONFIGURED"
  | "AI_AUTH"
  | "AI_BUSY"
  | "AI_UNAVAILABLE"
  | "AI_REFUSED"
  | "AI_INVALID_OUTPUT"
  | "AI_ERROR";

export class AiError extends Error {
  constructor(
    public code: AiErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Provider-agnostic interface so the model/provider can be swapped later
 * (AI_PROVIDER / ANTHROPIC_MODEL). Implementations must only ever receive
 * anonymised inputs — callers are responsible for stripping identifying data.
 */
export interface LlmProvider {
  readonly provider: string;
  readonly model: string;
  /** Returns the validated output and the model that actually produced it (a fallback may have been used). */
  generateStructured<T>(args: { system: string; user: string; schema: ZodType<T>; maxTokens?: number }): Promise<{ output: T; model: string }>;
}

let instance: LlmProvider | null | undefined;

export function getLlm(): LlmProvider | null {
  if (instance !== undefined) return instance;
  const c = config();
  if (c.AI_PROVIDER === "gemini" && c.GEMINI_API_KEY) {
    instance = new GeminiProvider(c.GEMINI_API_KEY, c.GEMINI_MODEL, c.GEMINI_FALLBACK_MODEL);
  } else if (c.AI_PROVIDER === "anthropic" && c.ANTHROPIC_API_KEY) {
    instance = new AnthropicProvider(c.ANTHROPIC_API_KEY, c.ANTHROPIC_MODEL, c.ANTHROPIC_EFFORT);
  } else {
    instance = null;
  }
  return instance;
}

/** For tests: inject a fake provider. */
export function setLlm(p: LlmProvider | null | undefined) {
  instance = p;
}
