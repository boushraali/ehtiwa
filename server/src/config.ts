import { z } from "zod";

const bool = z
  .string()
  .optional()
  .transform((v) => v === "true" || v === "1");

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().default(8080),
  APP_ORIGIN: z.string().url().default("http://localhost:5173"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  DATABASE_SSL: bool,

  SESSION_SECRET: z.string().optional().default(""),

  AI_PROVIDER: z.enum(["gemini", "anthropic", "none"]).default("gemini"),
  GEMINI_API_KEY: z.string().optional().default(""),
  GEMINI_MODEL: z.string().default("gemini-3.5-flash-lite"),
  GEMINI_FALLBACK_MODEL: z.string().optional().default(""),
  IMAGE_PROVIDER: z.enum(["gemini", "none"]).default("gemini"),
  GEMINI_IMAGE_MODEL: z.string().default("gemini-3.1-flash-lite-image"),
  IMAGE_DAILY_LIMIT_PER_FAMILY: z.coerce.number().int().min(0).max(500).default(20),
  /** Model used to transcribe scanned/legacy-encoded reference books. Empty = GEMINI_MODEL. */
  GEMINI_OCR_MODEL: z.string().optional().default(""),
  REFERENCE_MAX_MB: z.coerce.number().min(1).max(100).default(40),
  ANTHROPIC_API_KEY: z.string().optional().default(""),
  ANTHROPIC_MODEL: z.string().default("claude-sonnet-5-5"),
  ANTHROPIC_EFFORT: z.enum(["low", "medium", "high"]).default("medium"),

  MODERATION_PROVIDER: z.enum(["openai", "none"]).default("openai"),
  OPENAI_API_KEY: z.string().optional().default(""),
  OPENAI_MODERATION_MODEL: z.string().default("omni-moderation-latest"),

  STORAGE_DRIVER: z.enum(["local", "oci", "none"]).default("local"),
  STORAGE_LOCAL_DIR: z.string().default(".data/uploads"),
  OCI_S3_ENDPOINT: z.string().optional().default(""),
  OCI_S3_REGION: z.string().optional().default(""),
  OCI_S3_BUCKET: z.string().optional().default(""),
  OCI_S3_ACCESS_KEY_ID: z.string().optional().default(""),
  OCI_S3_SECRET_ACCESS_KEY: z.string().optional().default(""),
  PHOTO_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  PHOTO_MAX_MB: z.coerce.number().min(1).max(20).default(8),
});

export type Config = z.infer<typeof EnvSchema> & { isProd: boolean };

let cached: Config | null = null;

export function config(): Config {
  if (cached) return cached;
  const parsed = EnvSchema.safeParse(process.env);
  if (!parsed.success) {
    // Print variable names only — never values.
    const names = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid environment configuration:\n  ${names}`);
  }
  const c = { ...parsed.data, isProd: parsed.data.NODE_ENV === "production" };
  if (c.isProd) {
    if (c.SESSION_SECRET.length < 32) throw new Error("SESSION_SECRET must be set (32+ chars) in production.");
    // 'none' = photos/files disabled until a private bucket is configured (never local disk in production).
    if (c.STORAGE_DRIVER === "local") throw new Error("STORAGE_DRIVER must be 'oci' (private S3-compatible bucket) or 'none' in production.");
    if (!c.APP_ORIGIN.startsWith("https://")) throw new Error("APP_ORIGIN must be https:// in production.");
  }
  if (c.STORAGE_DRIVER === "oci") {
    for (const k of ["OCI_S3_ENDPOINT", "OCI_S3_REGION", "OCI_S3_BUCKET", "OCI_S3_ACCESS_KEY_ID", "OCI_S3_SECRET_ACCESS_KEY"] as const)
      if (!c[k]) throw new Error(`${k} is required when STORAGE_DRIVER=oci`);
  }
  if (!c.SESSION_SECRET) c.SESSION_SECRET = "dev-only-insecure-session-secret-change-me";
  cached = c;
  return c;
}

/** For tests. */
export function resetConfig() {
  cached = null;
}
