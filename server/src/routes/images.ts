import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { familyDb, requireAuth } from "../auth";
import { parse } from "../http";
import { HttpError, notFound } from "../errors";
import { newActivityImageKey, storage } from "../storage";
import { config } from "../config";
import { isImageType } from "../../../shared/constants";
import type { ActivityContent } from "../../../shared/activity";
import { generateActivityImage } from "../ai/activity-image";
import { AiError, type AiErrorCode } from "../ai/provider";
import { getImageProvider } from "../ai/image-provider";

const MESSAGES: Record<AiErrorCode, [number, string]> = {
  AI_NOT_CONFIGURED: [503, "توليد الصور غير مفعّل على هذا الخادم بعد. النشاط محفوظ ويمكن تنفيذه دون صورة."],
  AI_AUTH: [503, "تعذّر الاتصال بخدمة توليد الصور بسبب إعدادات الخادم. أبلغوا مسؤول المنصة."],
  AI_BUSY: [503, "خدمة الصور مشغولة الآن. النشاط محفوظ؛ حاولوا رسم الصورة بعد دقيقة."],
  AI_UNAVAILABLE: [503, "تعذّر الوصول إلى خدمة الصور. النشاط محفوظ؛ حاولوا مرة أخرى."],
  AI_REFUSED: [422, "لم تتمكن الخدمة من رسم هذه الفكرة. جرّبوا نشاطًا بموضوع مختلف."],
  AI_INVALID_OUTPUT: [502, "لم تصل الصورة بالجودة المطلوبة. حاولوا مرة أخرى."],
  AI_ERROR: [502, "حدث خطأ أثناء رسم الصورة. حاولوا مرة أخرى."],
};

const FILE_NAMES = { coloring: "ehtiwa-coloring-page.png", blocks: "ehtiwa-blocks-idea.webp" } as const;

const toImage = (activityId: string, r: { kind: "coloring" | "blocks"; width: number; height: number; model: string; created_at: Date }) => ({
  kind: r.kind,
  width: r.width,
  height: r.height,
  model: r.model,
  createdAt: r.created_at,
  url: `/api/activities/${activityId}/image/file?v=${new Date(r.created_at).getTime()}`,
  downloadUrl: `/api/activities/${activityId}/image/file?download=1`,
});

export async function imageRoutes(app: FastifyInstance) {
  app.get<{ Params: { id: string } }>("/api/activities/:id/image", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    return familyDb(req, async (db) => {
      const r = (await db.query("select kind, width, height, model, created_at from activity_images where activity_id = $1", [id])).rows[0];
      return { image: r ? toImage(id, r) : null };
    });
  });

  app.post<{ Params: { id: string } }>(
    "/api/activities/:id/image",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute", keyGenerator: (req) => req.auth?.familyId ?? req.ip } } },
    async (req, reply) => {
      const id = parse(z.string().uuid(), req.params.id);
      const a = requireAuth(req);
      const limit = config().IMAGE_DAILY_LIMIT_PER_FAMILY;
      // Checked before logging so an unconfigured service never consumes the daily cap.
      if (!getImageProvider()) {
        const [status, message] = MESSAGES.AI_NOT_CONFIGURED;
        throw new HttpError(status, "IMAGES_NOT_CONFIGURED", message);
      }

      // 1) Authorise + daily cap, inside the family's RLS context.
      const { content, kind, names } = await familyDb(req, async (db) => {
        const act = (await db.query("select activity_type, content from activities where id = $1", [id])).rows[0];
        if (!act) throw notFound("النشاط");
        if (!isImageType(act.activity_type)) throw new HttpError(400, "IMAGE_UNSUPPORTED", "الصور متاحة لنشاطي «ورقة تلوين» و«بناء بالمكعبات» فقط.");
        const used = (await db.query("select count(*)::int as n from image_generation_log where created_at > now() - interval '24 hours'")).rows[0].n as number;
        if (used >= limit) throw new HttpError(429, "IMAGE_LIMIT", `وصلتم للحد اليومي لرسم الصور (${limit}). يمكنكم المحاولة غدًا.`);
        await db.query("insert into image_generation_log (family_id) values ($1)", [a.familyId]);
        const kids = (await db.query("select nickname from children")).rows.map((r) => r.nickname as string);
        return { content: act.content as ActivityContent, kind: act.activity_type as "coloring" | "blocks", names: kids };
      });

      // 2) Generate outside any DB transaction. Failure never touches the activity itself.
      let img;
      try {
        img = await generateActivityImage(kind, content, names);
      } catch (err) {
        if (err instanceof AiError) {
          req.log.warn({ code: err.code }, "image generation failed");
          const [status, message] = MESSAGES[err.code];
          throw new HttpError(status, err.code === "AI_NOT_CONFIGURED" ? "IMAGES_NOT_CONFIGURED" : err.code, message);
        }
        throw err;
      }

      // 3) Store privately, then replace any previous image for this activity.
      const key = newActivityImageKey(a.familyId, img.mime === "image/png" ? "png" : "webp");
      await storage().put(key, img.data, img.mime);
      let previous: string | undefined;
      let row;
      try {
        row = await familyDb(req, async (db) => {
          previous = (await db.query("select storage_key from activity_images where activity_id = $1", [id])).rows[0]?.storage_key;
          return (
            await db.query(
              `insert into activity_images (family_id, activity_id, kind, storage_key, mime, width, height, bytes, provider, model)
               values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
               on conflict (family_id, activity_id) do update set kind = excluded.kind, storage_key = excluded.storage_key, mime = excluded.mime,
                 width = excluded.width, height = excluded.height, bytes = excluded.bytes, provider = excluded.provider, model = excluded.model, created_at = now()
               returning kind, width, height, model, created_at`,
              [a.familyId, id, kind, key, img.mime, img.width, img.height, img.data.length, img.provider, img.model],
            )
          ).rows[0];
        });
      } catch (e) {
        await storage().remove(key).catch(() => {});
        throw e;
      }
      if (previous && previous !== key) await storage().remove(previous).catch(() => {});
      return reply.code(201).send({ image: toImage(id, row) });
    },
  );

  app.get<{ Params: { id: string }; Querystring: { download?: string } }>("/api/activities/:id/image/file", async (req, reply) => {
    const id = parse(z.string().uuid(), req.params.id);
    const row = await familyDb(req, async (db) => (await db.query("select kind, storage_key, mime from activity_images where activity_id = $1", [id])).rows[0]);
    if (!row) throw notFound("الصورة");
    return storage().deliver(reply, row.storage_key, {
      contentType: row.mime,
      downloadName: req.query.download === "1" ? FILE_NAMES[row.kind as "coloring" | "blocks"] : undefined,
    });
  });

  app.delete<{ Params: { id: string } }>("/api/activities/:id/image", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const key = await familyDb(req, async (db) => (await db.query("delete from activity_images where activity_id = $1 returning storage_key", [id])).rows[0]?.storage_key);
    if (!key) throw notFound("الصورة");
    await storage().remove(key).catch(() => req.log.warn("activity image delete failed; manual cleanup needed"));
    return { ok: true };
  });
}
