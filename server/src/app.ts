import Fastify, { type FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { config } from "./config";
import { authPlugin } from "./auth";
import { HttpError } from "./errors";
import { authRoutes } from "./routes/auth";
import { familyRoutes } from "./routes/family";
import { activityRoutes } from "./routes/activities";
import { runRoutes } from "./routes/runs";
import { imageRoutes } from "./routes/images";
import { communityRoutes } from "./routes/community";
import { reportRoutes } from "./routes/reports";
import { adminRoutes } from "./routes/admin";
import { referenceRoutes } from "./routes/references";

export async function buildApp(opts: { logger?: boolean } = {}) {
  const c = config();
  const app = Fastify({
    trustProxy: true, // behind the OCI load balancer / Caddy
    bodyLimit: 256 * 1024,
    logger:
      opts.logger === false
        ? false
        : {
            level: c.isProd ? "info" : "debug",
            // Privacy: log method + path only. No bodies, query strings, cookies or photos.
            serializers: {
              req: (req) => ({ method: req.method, url: req.url.split("?")[0] }),
              res: (res) => ({ statusCode: res.statusCode }),
            },
            redact: ["req.headers.cookie", "req.headers.authorization"],
          },
  });

  let photoHost = "";
  try {
    photoHost = c.OCI_S3_ENDPOINT ? new URL(c.OCI_S3_ENDPOINT).origin : "";
  } catch {
    /* validated in config */
  }

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "blob:", ...(photoHost ? [photoHost] : [])],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
        fontSrc: ["'self'", "https://fonts.gstatic.com"],
        scriptSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
      },
    },
    referrerPolicy: { policy: "same-origin" },
  });
  await app.register(cookie);
  // Attached to the root instance (not `register`ed) so the session hook applies to every route.
  await authPlugin(app);
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });
  await app.register(multipart, { limits: { fileSize: c.PHOTO_MAX_MB * 1024 * 1024, files: 1, fields: 5 } });

  // CSRF defence-in-depth (cookies are SameSite=Lax): state-changing API calls must carry
  // a custom header, which browsers never send cross-site without a CORS preflight we don't allow.
  app.addHook("onRequest", async (req) => {
    if (req.url.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers["x-ehtiwa"] !== "1")
      throw new HttpError(403, "CSRF", "طلب غير صالح.");
  });

  app.setErrorHandler((err: FastifyError | HttpError, req, reply) => {
    if (err instanceof HttpError) return reply.code(err.status).send({ error: { code: err.code, message: err.message, details: err.details } });
    if ((err as FastifyError).statusCode === 429)
      return reply.code(429).send({ error: { code: "RATE_LIMITED", message: "طلبات كثيرة في وقت قصير. انتظروا قليلًا ثم حاولوا مجددًا." } });
    if ((err as FastifyError).code === "FST_REQ_FILE_TOO_LARGE")
      return reply.code(413).send({ error: { code: "TOO_LARGE", message: `حجم الصورة أكبر من ${c.PHOTO_MAX_MB} ميغابايت.` } });
    if ((err as FastifyError).statusCode && (err as FastifyError).statusCode! < 500)
      return reply.code((err as FastifyError).statusCode!).send({ error: { code: "BAD_REQUEST", message: "طلب غير صالح." } });
    // Database unreachable / not migrated → a clear, actionable message instead of a generic 500.
    const code = (err as { code?: string }).code ?? (err as { errors?: { code?: string }[] }).errors?.[0]?.code;
    if (code && ["ECONNREFUSED", "ENOTFOUND", "ETIMEDOUT", "57P03", "3D000", "28P01", "42P01"].includes(code)) {
      req.log.error({ code }, "database unavailable");
      return reply.code(503).send({ error: { code: "DB_UNAVAILABLE", message: "الخدمة غير متاحة مؤقتًا: تعذّر الاتصال بقاعدة البيانات. حاولوا بعد قليل." } });
    }
    // Log the error type/message only (never request data).
    req.log.error({ err: { name: err.name, message: err.message, code: (err as { code?: string }).code } }, "unhandled error");
    return reply.code(500).send({ error: { code: "SERVER_ERROR", message: "حدث خطأ غير متوقع. حاولوا مرة أخرى." } });
  });

  app.get("/api/health", async () => ({ ok: true }));

  await app.register(authRoutes);
  await app.register(familyRoutes);
  await app.register(activityRoutes);
  await app.register(imageRoutes);
  await app.register(runRoutes);
  await app.register(communityRoutes);
  await app.register(reportRoutes);
  await app.register(adminRoutes);
  await app.register(referenceRoutes);

  // Production: serve the built SPA with an index.html fallback for client routes.
  const clientDir = resolve("dist/client");
  if (existsSync(clientDir)) {
    await app.register(fastifyStatic, { root: clientDir, wildcard: false, maxAge: "1h" });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.code(404).send({ error: { code: "NOT_FOUND", message: "غير موجود." } });
      return reply.header("Cache-Control", "no-cache").sendFile("index.html");
    });
  }

  return app;
}
