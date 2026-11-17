import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { familyDb, requireAuth } from "../auth";
import { ageFrom, parse, toActivity } from "../http";
import { HttpError, notFound } from "../errors";
import { GenerateRequestSchema, type ActivityContent } from "../../../shared/activity";
import { ACTIVITY_TYPES, LOCATIONS, type ActivityType } from "../../../shared/constants";
import { generateActivity, ReferenceNoMatchError, type AnonymousGenerationInput } from "../ai/activity-generator";
import { readyBooks, searchPassages, type Passage } from "../reference/search";
import { AiError, getLlm, type AiErrorCode } from "../ai/provider";
import { scrubFreeText } from "../ai/privacy";
import { getModerator } from "../moderation";
import { config } from "../config";
import { storage } from "../storage";
import { getImageProvider } from "../ai/image-provider";

const AI_MESSAGES: Record<AiErrorCode, [number, string]> = {
  AI_NOT_CONFIGURED: [503, "توليد الأنشطة بالذكاء الاصطناعي غير مفعّل على هذا الخادم بعد. يمكنكم اختيار نشاط من مكتبة احتواء."],
  AI_AUTH: [503, "تعذّر الاتصال بخدمة التوليد بسبب إعدادات الخادم. أبلغوا مسؤول المنصة."],
  AI_BUSY: [503, "خدمة التوليد مشغولة الآن. حاولوا بعد دقيقة."],
  AI_UNAVAILABLE: [503, "تعذّر الوصول إلى خدمة التوليد. تحققوا من الاتصال وحاولوا مرة أخرى."],
  AI_REFUSED: [422, "لم نتمكن من اقتراح نشاط بهذه المدخلات. جرّبوا تعديل الرغبة أو الاهتمامات."],
  AI_INVALID_OUTPUT: [502, "لم يصل النشاط المقترح إلى مستوى الجودة المطلوب. حاولوا مرة أخرى."],
  AI_ERROR: [502, "حدث خطأ أثناء التوليد. حاولوا مرة أخرى."],
};

/** Exact wording requested for the reference mode when nothing in the book fits. */
export const REFERENCE_NO_MATCH = "لم نجد في الكتاب المرفق محتوى مناسبًا لهذا الاختيار. جرّبي نوع نشاط آخر.";

const LibraryQuery = z.object({
  type: z.enum(ACTIVITY_TYPES).optional(),
  age: z.coerce.number().int().min(1).max(18).optional(),
  location: z.enum(LOCATIONS).optional(),
  maxDuration: z.coerce.number().int().min(5).max(240).optional(),
  q: z.string().trim().max(60).optional(),
});

const CustomActivity = z.object({
  title: z.string().trim().min(3, "اكتبوا اسم النشاط.").max(120),
  activityType: z.enum(ACTIVITY_TYPES),
  durationMinutes: z.number().int().min(5).max(240),
  location: z.enum(LOCATIONS),
  ageMin: z.number().int().min(1).max(18).default(3),
  ageMax: z.number().int().min(1).max(18).default(12),
  materials: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
  steps: z.array(z.string().trim().min(1).max(300)).min(1, "أضيفوا خطوة واحدة على الأقل.").max(20),
  goal: z.string().trim().max(300).default(""),
});

export async function activityRoutes(app: FastifyInstance) {
  /** Honest capability report for the UI — never claims a service works when it is not configured. */
  app.get("/api/status", async (req) => {
    const llm = getLlm();
    const books = await readyBooks().catch(() => []);
    return {
      // Titles and age ranges only (never files or text), and only for signed-in families.
      references: { readyBooks: books.length, books: req.auth ? books.map((b) => ({ title: b.title, ageMin: b.ageMin, ageMax: b.ageMax })) : [] },
      ai: { activityGeneration: !!llm, reportSummaries: !!llm, provider: llm?.provider ?? null, model: llm?.model ?? null },
      images: { enabled: !!getImageProvider(), model: getImageProvider()?.model ?? null },
      moderation: { automatic: !!getModerator(), provider: getModerator()?.name ?? null },
      storage: config().STORAGE_DRIVER,
    };
  });

  app.get("/api/activities/library", async (req) => {
    const q = parse(LibraryQuery, req.query);
    return familyDb(req, async (db) => {
      const r = await db.query(
        `select * from activities
          where family_id is null
            and ($1::text is null or activity_type = $1)
            and ($2::int is null or ($2 between age_min and age_max))
            and ($3::text is null or location = $3 or location = 'either')
            and ($4::int is null or duration_minutes <= $4)
            and ($5::text is null or title ilike '%' || $5 || '%' or $5 = any(interests))
          order by activity_type, duration_minutes`,
        [q.type ?? null, q.age ?? null, q.location ?? null, q.maxDuration ?? null, q.q || null],
      );
      return { activities: r.rows.map(toActivity) };
    });
  });

  /** Best library match for the generation form — used when AI is unavailable (declared demo mode). */
  app.get("/api/activities/library/match", async (req) => {
    const q = parse(LibraryQuery, req.query);
    return familyDb(req, async (db) => {
      const r = await db.query(
        `select *,
            (case when activity_type = $1 then 4 else 0 end)
          + (case when $2::int is null or $2 between age_min and age_max then 2 else 0 end)
          + (case when $3::text is null or location = $3 or location = 'either' then 1 else 0 end)
          + (case when $4::int is null or duration_minutes <= $4 then 1 else 0 end) as score
           from activities where family_id is null
          order by score desc, random() limit 1`,
        [q.type ?? null, q.age ?? null, q.location ?? null, q.maxDuration ?? null],
      );
      return { activity: r.rows[0] ? toActivity(r.rows[0]) : null };
    });
  });

  app.get("/api/activities/saved", async (req) =>
    familyDb(req, async (db) => {
      const r = await db.query("select * from activities where family_id is not null and saved order by created_at desc");
      return { activities: r.rows.map(toActivity) };
    }),
  );

  app.get<{ Params: { id: string } }>("/api/activities/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const row = await familyDb(req, async (db) => (await db.query("select * from activities where id = $1", [id])).rows[0]);
    if (!row) throw notFound("النشاط");
    return { activity: toActivity(row) };
  });

  app.post<{ Params: { id: string } }>("/api/activities/:id/save", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { saved } = parse(z.object({ saved: z.boolean() }), req.body);
    const n = await familyDb(req, async (db) => (await db.query("update activities set saved = $2 where id = $1 and family_id is not null", [id, saved])).rowCount);
    if (!n) throw notFound("النشاط");
    return { ok: true, saved };
  });

  app.delete<{ Params: { id: string } }>("/api/activities/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { n, keys } = await familyDb(req, async (db) => {
      const keys = (await db.query("select storage_key from activity_images where activity_id = $1", [id])).rows.map((r) => r.storage_key as string);
      const n = (await db.query("delete from activities where id = $1 and family_id is not null", [id])).rowCount;
      return { n, keys };
    });
    if (!n) throw notFound("النشاط");
    for (const k of keys) await storage().remove(k).catch(() => {});
    return { ok: true };
  });

  app.post("/api/activities/custom", async (req, reply) => {
    const b = parse(CustomActivity, req.body);
    const a = requireAuth(req);
    const content: ActivityContent = {
      title: b.title,
      activityType: b.activityType,
      ageRange: { min: Math.min(b.ageMin, b.ageMax), max: Math.max(b.ageMin, b.ageMax) },
      difficulty: "easy",
      durationMinutes: b.durationMinutes,
      location: b.location,
      goal: b.goal || "نشاط اختارته الأسرة لوقت مشترك.",
      materials: b.materials.map((name) => ({ name, optional: false })),
      steps: b.steps,
      roles: [],
      materialAlternatives: [],
      safetyNotes: ["راجعوا سلامة المكان والأدوات قبل البدء، وأشرفوا على الأطفال طوال النشاط."],
      parentQuestions: [],
      puzzle: null,
      printable: null,
      story: null,
      assumptions: [],
    };
    const row = await familyDb(req, async (db) =>
      (
        await db.query(
          `insert into activities (family_id, source, activity_type, title, age_min, age_max, difficulty, duration_minutes, location, content, saved)
           values ($1, 'custom', $2, $3, $4, $5, 'easy', $6, $7, $8, true) returning *`,
          [a.familyId, b.activityType, b.title, content.ageRange.min, content.ageRange.max, b.durationMinutes, b.location, JSON.stringify(content)],
        )
      ).rows[0],
    );
    return reply.code(201).send({ activity: toActivity(row) });
  });

  app.post(
    "/api/activities/generate",
    { config: { rateLimit: { max: 8, timeWindow: "1 minute", keyGenerator: (req) => req.auth?.familyId ?? req.ip } } },
    async (req, reply) => {
      const body = parse(GenerateRequestSchema, req.body);
      const a = requireAuth(req);

      // 1) Resolve the selected children INSIDE the server; only ages leave it.
      const kids = await familyDb(req, async (db) => {
        const r = body.allChildren
          ? await db.query("select id, nickname, birth_year, birth_month, interests from children order by birth_year desc")
          : body.childIds.length
            ? await db.query("select id, nickname, birth_year, birth_month, interests from children where id = any($1::uuid[]) order by birth_year desc", [body.childIds])
            : { rows: [] };
        return r.rows as { id: string; nickname: string; birth_year: number; birth_month: number | null; interests: string[] }[];
      });
      if ((body.allChildren || body.childIds.length) && !kids.length && !body.ages.length)
        throw new HttpError(400, "NO_CHILDREN", "لم نجد ملفات الأطفال المختارة. أضيفوا طفلًا أو حددوا العمر يدويًا.");

      const names = kids.map((k) => k.nickname);
      const people = kids.length
        ? kids.map((k, i) => ({ label: `الطفل ${i + 1}`, childId: k.id as string | null, age: Math.max(2, ageFrom(k.birth_year, k.birth_month)) }))
        : body.ages.map((age, i) => ({ label: `الطفل ${i + 1}`, childId: null, age }));

      const interestPool = [...body.interests, ...(body.interests.length ? [] : kids.flatMap((k) => k.interests))];
      const input: AnonymousGenerationInput = {
        children: people.map(({ label, age }) => ({ label, age })),
        interests: [...new Set(interestPool.map((i) => scrubFreeText(i, names, 30)).filter(Boolean))].slice(0, 6),
        activityType: body.activityType as ActivityType,
        difficulty: body.difficulty,
        durationMinutes: body.durationMinutes,
        location: body.location,
        materials: body.materials.map((m) => scrubFreeText(m, names, 40)).filter(Boolean),
        mood: body.mood ? scrubFreeText(body.mood, names) || undefined : undefined,
      };

      // 2) Reference mode: retrieve only the relevant passages (never the whole book).
      let passages: Passage[] | undefined;
      if (body.mode === "reference") {
        if (!getLlm()) throw new HttpError(503, "AI_NOT_CONFIGURED", AI_MESSAGES.AI_NOT_CONFIGURED[1]);
        const books = await readyBooks();
        if (!books.length)
          throw new HttpError(409, "REFERENCE_NOT_READY", "لا يوجد كتاب مرجعي جاهز على المنصة بعد، لذلك لا يمكن توليد نشاط مستند إلى مرجع الآن. يمكنكم اختيار «نشاط عام».");
        const ages = input.children.map((c) => c.age);
        const eligible = books.filter((b) => ages.some((age) => age >= b.ageMin && age <= b.ageMax));
        passages = eligible.length
          ? await searchPassages({ activityType: input.activityType, interests: input.interests, materials: input.materials, mood: input.mood, bookIds: eligible.map((b) => b.id) })
          : [];
        if (!passages.length) throw new HttpError(422, "REFERENCE_NO_MATCH", REFERENCE_NO_MATCH);
      }

      // 3) Call the model outside any DB transaction.
      let result;
      try {
        result = await generateActivity(input, passages);
      } catch (err) {
        if (err instanceof ReferenceNoMatchError) throw new HttpError(422, "REFERENCE_NO_MATCH", REFERENCE_NO_MATCH);
        if (err instanceof AiError) {
          req.log.warn({ code: err.code }, "activity generation failed");
          const [status, message] = AI_MESSAGES[err.code];
          throw new HttpError(status, err.code, message);
        }
        throw err;
      }

      // 4) Store privately for this family (unsaved until the parent taps «حفظ النشاط»).
      const c = result.content;
      const stored = { ...c, childLabels: people.map(({ label, childId, age }) => ({ label, childId, age })), reference: result.reference };
      const row = await familyDb(req, async (db) => {
        // Housekeeping: drop this family's unsaved drafts older than 7 days that were never started.
        await db.query(
          `delete from activities a where a.family_id = app.family_id() and a.source = 'generated' and not a.saved
             and a.created_at < now() - interval '7 days' and not exists (select 1 from activity_runs r where r.activity_id = a.id)`,
        );
        return (
          await db.query(
            `insert into activities (family_id, source, activity_type, title, age_min, age_max, difficulty, duration_minutes, location, interests, content, ai_provider, ai_model, saved)
             values ($1, 'generated', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, false) returning *`,
            [a.familyId, c.activityType, c.title, c.ageRange.min, c.ageRange.max, c.difficulty, c.durationMinutes, c.location, input.interests, JSON.stringify(stored), result.provider, result.model],
          )
        ).rows[0];
      });
      return reply.code(201).send({ activity: toActivity(row) });
    },
  );
}
