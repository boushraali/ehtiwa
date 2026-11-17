import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { familyDb, requireAuth } from "../auth";
import { ageFrom, parse, toActivity } from "../http";
import { HttpError, badRequest, conflict, notFound } from "../errors";
import { newPhotoKey, processPhoto, storage } from "../storage";
import { ACCEPTED_PHOTO_TYPES, ENGAGEMENT, FEELINGS, PARTICIPATION, SURVEY_DURATIONS } from "../../../shared/constants";
import { GAMIFICATION, hasFeature, levelFor } from "../../../shared/levels";
import type { DbClient } from "../db";

const StartRun = z.object({
  activityId: z.string().uuid(),
  childIds: z.array(z.string().uuid()).max(12).default([]),
});

const Complete = z.object({
  survey: z
    .object({
      duration: z.enum(SURVEY_DURATIONS).nullable().optional(),
      feeling: z.enum(FEELINGS).nullable().optional(),
      engagement: z.enum(ENGAGEMENT).nullable().optional(),
      participation: z.enum(PARTICIPATION).nullable().optional(),
      note: z.string().trim().max(500).nullable().optional(),
    })
    .default({}),
  caption: z.string().trim().max(500).nullable().optional(),
  saveToArchive: z.boolean().default(false),
});

async function loadRun(db: DbClient, id: string) {
  const run = (await db.query("select * from activity_runs where id = $1", [id])).rows[0];
  if (!run) return null;
  const children = (
    await db.query("select c.id, c.nickname, c.avatar, c.birth_year, c.birth_month from run_children rc join children c on c.id = rc.child_id where rc.run_id = $1", [id])
  ).rows.map((c) => ({ id: c.id, nickname: c.nickname, avatar: c.avatar, age: ageFrom(c.birth_year, c.birth_month) }));
  const survey = (await db.query("select duration, feeling, engagement, participation, note from survey_responses where run_id = $1", [id])).rows[0] ?? null;
  const memory = (await db.query("select id, caption, (photo_key is not null) as has_photo, archived, story_until, created_at from memories where run_id = $1", [id])).rows[0] ?? null;
  const post = (await db.query("select id, text_status, photo_status, hidden_by_report, hidden_by_admin, review_reason, reviewed_at, photo_review_reason from posts where run_id = $1", [id])).rows[0] ?? null;
  const activity = run.activity_id ? (await db.query("select * from activities where id = $1", [run.activity_id])).rows[0] : null;
  return {
    id: run.id,
    status: run.status,
    activityId: run.activity_id,
    activityTitle: run.activity_title,
    activityType: run.activity_type,
    startedAt: run.started_at,
    completedAt: run.completed_at,
    children,
    survey,
    memory: memory && { id: memory.id, caption: memory.caption, hasPhoto: memory.has_photo, archived: memory.archived, storyUntil: memory.story_until, createdAt: memory.created_at },
    post: post && { id: post.id, textStatus: post.text_status, photoStatus: post.photo_status, hidden: post.hidden_by_report || post.hidden_by_admin,
      reviewReason: post.text_status === "rejected" || post.hidden_by_admin ? post.review_reason : null,
      reviewedAt: post.reviewed_at,
      photoReviewReason: post.photo_status === "rejected" ? post.photo_review_reason : null,
    },
    activity: activity ? toActivity(activity) : null,
  };
}

export async function runRoutes(app: FastifyInstance) {
  app.post("/api/runs", async (req, reply) => {
    const body = parse(StartRun, req.body);
    const a = requireAuth(req);
    const id = await familyDb(req, async (db) => {
      const act = (await db.query("select id, title, activity_type from activities where id = $1", [body.activityId])).rows[0];
      if (!act) throw notFound("النشاط");
      const kids = body.childIds.length ? (await db.query("select id from children where id = any($1::uuid[])", [body.childIds])).rows : [];
      if (kids.length !== body.childIds.length) throw badRequest("بعض ملفات الأطفال غير موجودة.");
      const run = (
        await db.query("insert into activity_runs (family_id, activity_id, activity_title, activity_type) values ($1, $2, $3, $4) returning id", [
          a.familyId,
          act.id,
          act.title,
          act.activity_type,
        ])
      ).rows[0];
      for (const k of kids) await db.query("insert into run_children (run_id, child_id, family_id) values ($1, $2, $3)", [run.id, k.id, a.familyId]);
      return run.id as string;
    });
    return reply.code(201).send({ run: await familyDb(req, (db) => loadRun(db, id)) });
  });

  app.get("/api/runs", async (req) => {
    const q = parse(z.object({ status: z.enum(["in_progress", "completed", "cancelled"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), req.query);
    return familyDb(req, async (db) => {
      const r = await db.query(
        `select r.id, r.status, r.activity_title, r.activity_type, r.started_at, r.completed_at,
                s.feeling, s.duration, m.id as memory_id, (m.photo_key is not null) as has_photo, m.caption,
                p.text_status as post_status,
                coalesce((select array_agg(c.nickname) from run_children rc join children c on c.id = rc.child_id where rc.run_id = r.id), '{}') as children
           from activity_runs r
           left join survey_responses s on s.run_id = r.id
           left join memories m on m.run_id = r.id
           left join posts p on p.run_id = r.id
          where ($1::text is null or r.status = $1)
          order by coalesce(r.completed_at, r.started_at) desc limit $2`,
        [q.status ?? null, q.limit],
      );
      return {
        runs: r.rows.map((x) => ({
          id: x.id,
          status: x.status,
          activityTitle: x.activity_title,
          activityType: x.activity_type,
          startedAt: x.started_at,
          completedAt: x.completed_at,
          feeling: x.feeling,
          duration: x.duration,
          memoryId: x.memory_id,
          hasPhoto: x.has_photo,
          caption: x.caption,
          postStatus: x.post_status,
          children: x.children,
        })),
      };
    });
  });

  app.get<{ Params: { id: string } }>("/api/runs/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const run = await familyDb(req, (db) => loadRun(db, id));
    if (!run) throw notFound("سجل النشاط");
    return { run };
  });

  app.post<{ Params: { id: string } }>("/api/runs/:id/cancel", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const n = await familyDb(req, async (db) => (await db.query("update activity_runs set status = 'cancelled' where id = $1 and status = 'in_progress'", [id])).rowCount);
    if (!n) throw conflict("لا يمكن إلغاء هذا النشاط.");
    return { ok: true };
  });

  /**
   * Complete a run: survey (all optional), memory, and points — exactly once per run.
   * Points never depend on photos, privacy choice, or community interactions.
   */
  app.post<{ Params: { id: string } }>("/api/runs/:id/complete", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const body = parse(Complete, req.body);
    const a = requireAuth(req);
    return familyDb(req, async (db) => {
      const run = (await db.query("select status from activity_runs where id = $1 for update", [id])).rows[0];
      if (!run) throw notFound("سجل النشاط");
      if (run.status === "cancelled") throw conflict("هذا النشاط ملغى.");
      const before = (await db.query("select points_total, completed_total from families where id = $1", [a.familyId])).rows[0];

      let pointsAwarded = 0;
      if (run.status === "in_progress") {
        await db.query("update activity_runs set status = 'completed', completed_at = now() where id = $1", [id]);
        const p = await db.query(
          "insert into points_ledger (family_id, run_id, points) values ($1, $2, $3) on conflict (run_id) do nothing returning points",
          [a.familyId, id, GAMIFICATION.pointsPerCompletedActivity],
        );
        pointsAwarded = p.rows[0]?.points ?? 0;
      }

      const s = body.survey;
      await db.query(
        `insert into survey_responses (run_id, family_id, duration, feeling, engagement, participation, note)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (run_id) do update set duration = excluded.duration, feeling = excluded.feeling,
           engagement = excluded.engagement, participation = excluded.participation, note = excluded.note`,
        [id, a.familyId, s.duration ?? null, s.feeling ?? null, s.engagement ?? null, s.participation ?? null, s.note || null],
      );

      const after = (await db.query("select points_total, completed_total from families where id = $1", [a.familyId])).rows[0];
      const settings = (await db.query("select stories_enabled from family_settings where family_id = $1", [a.familyId])).rows[0];
      const stories = hasFeature(after.points_total, after.completed_total, "stories") && (settings?.stories_enabled ?? true);
      await db.query(
        `insert into memories (family_id, run_id, caption, archived, story_until)
         values ($1, $2, $3, $4, case when $5 then now() + interval '24 hours' else null end)
         on conflict (run_id) do update set caption = excluded.caption, archived = memories.archived or excluded.archived`,
        [a.familyId, id, body.caption || null, body.saveToArchive, stories],
      );

      const prevLevel = levelFor(before.points_total, before.completed_total).level.id;
      const lp = levelFor(after.points_total, after.completed_total);
      return {
        pointsAwarded,
        alreadyCompleted: run.status === "completed",
        progress: { points: after.points_total, completed: after.completed_total, levelId: lp.level.id, nextLevelId: lp.next?.id ?? null, progress: lp.progress, remaining: lp.remaining },
        leveledUp: lp.level.id !== prevLevel,
        run: await loadRun(db, id),
      };
    });
  });

  // ───── Photos (optional, private) ─────
  app.post<{ Params: { id: string } }>("/api/runs/:id/photo", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const a = requireAuth(req);
    const file = await req.file();
    if (!file) throw badRequest("لم يتم إرفاق صورة.");
    if (!(ACCEPTED_PHOTO_TYPES as readonly string[]).includes(file.mimetype)) throw badRequest("صيغة الملف غير مدعومة. اختاروا صورة JPG أو PNG أو WebP.");
    let raw: Buffer;
    try {
      raw = await file.toBuffer();
    } catch {
      throw badRequest("حجم الصورة أكبر من المسموح.");
    }
    const { data, contentType } = await processPhoto(raw);

    const memory = await familyDb(req, async (db) => (await db.query("select m.id, m.photo_key from memories m join activity_runs r on r.id = m.run_id where m.run_id = $1 and r.status = 'completed'", [id])).rows[0]);
    if (!memory) throw new HttpError(409, "NOT_COMPLETED", "أكملوا النشاط أولًا ثم أضيفوا الصورة.");

    const key = newPhotoKey(a.familyId);
    await storage().put(key, data, contentType);
    await familyDb(req, (db) => db.query("update memories set photo_key = $2 where id = $1", [memory.id, key]));
    if (memory.photo_key) await storage().remove(memory.photo_key).catch(() => {});
    return { ok: true, memoryId: memory.id };
  });

  // ───── Memories ─────
  app.get("/api/memories", async (req) => {
    const q = parse(z.object({ view: z.enum(["stories", "archive", "all"]).default("all") }), req.query);
    return familyDb(req, async (db) => {
      const where = q.view === "stories" ? "m.story_until > now()" : q.view === "archive" ? "m.archived" : "true";
      const r = await db.query(
        `select m.id, m.run_id, m.caption, (m.photo_key is not null) as has_photo, m.archived, m.story_until, m.created_at,
                r.activity_title, r.activity_type, s.feeling
           from memories m join activity_runs r on r.id = m.run_id
           left join survey_responses s on s.run_id = m.run_id
          where ${where} order by m.created_at desc limit 200`,
      );
      return {
        memories: r.rows.map((m) => ({
          id: m.id,
          runId: m.run_id,
          caption: m.caption,
          hasPhoto: m.has_photo,
          archived: m.archived,
          storyUntil: m.story_until,
          createdAt: m.created_at,
          activityTitle: m.activity_title,
          activityType: m.activity_type,
          feeling: m.feeling,
        })),
      };
    });
  });

  app.patch<{ Params: { id: string } }>("/api/memories/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(z.object({ archived: z.boolean().optional(), caption: z.string().trim().max(500).nullable().optional() }), req.body);
    const n = await familyDb(req, async (db) =>
      (
        await db.query("update memories set archived = coalesce($2, archived), caption = case when $3::boolean then $4 else caption end where id = $1", [
          id,
          b.archived ?? null,
          b.caption !== undefined,
          b.caption ?? null,
        ])
      ).rowCount,
    );
    if (!n) throw notFound("الذكرى");
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>("/api/memories/:id/photo", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const key = await familyDb(req, async (db) => {
      const m = (await db.query("select photo_key from memories where id = $1", [id])).rows[0];
      if (!m) throw notFound("الذكرى");
      await db.query("update memories set photo_key = null where id = $1", [id]);
      return m.photo_key as string | null;
    });
    if (key) await storage().remove(key);
    return { ok: true };
  });

  /** Deletes the memory (caption + photo). The activity record and points remain. */
  app.delete<{ Params: { id: string } }>("/api/memories/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const key = await familyDb(req, async (db) => {
      const m = (await db.query("delete from memories where id = $1 returning photo_key", [id])).rows[0];
      if (!m) throw notFound("الذكرى");
      return m.photo_key as string | null;
    });
    if (key) await storage().remove(key);
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/memories/:id/photo", async (req, reply) => {
    const id = parse(z.string().uuid(), req.params.id);
    // RLS: only the owning family can read this row.
    const key = await familyDb(req, async (db) => (await db.query("select photo_key from memories where id = $1 and family_id = app.family_id()", [id])).rows[0]?.photo_key);
    if (!key) throw notFound("الصورة");
    return storage().deliver(reply, key);
  });
}
