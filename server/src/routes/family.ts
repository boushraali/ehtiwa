import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { clearSessionCookie, familyDb, hashPassword, requireAuth, verifyPassword } from "../auth";
import { ageFrom, parse } from "../http";
import { HttpError, notFound } from "../errors";
import { storage } from "../storage";
import { AGE_MAX, AGE_MIN } from "../../../shared/constants";
import { GAMIFICATION, levelFor } from "../../../shared/levels";

const FamilyPatch = z.object({
  pseudonym: z.string().trim().min(2).max(40).optional(),
  avatar: z.string().trim().min(1).max(8).optional(),
});
const SettingsPatch = z.object({
  communityEnabled: z.boolean().optional(),
  storiesEnabled: z.boolean().optional(),
});

const currentYear = () => new Date().getUTCFullYear();
const ChildInput = z
  .object({
    nickname: z.string().trim().min(1, "اكتبوا اسمًا مختصرًا أو لقبًا.").max(30),
    birthYear: z.number().int().min(currentYear() - AGE_MAX - 1).max(currentYear()),
    birthMonth: z.number().int().min(1).max(12).nullable().optional(),
    interests: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
    avatar: z.string().trim().min(1).max(8).default("🧒"),
  })
  .refine((c) => ageFrom(c.birthYear, c.birthMonth ?? null) >= AGE_MIN - 1, { message: "العمر أصغر من الفئة المدعومة.", path: ["birthYear"] });

const toChild = (r: { id: string; nickname: string; birth_year: number; birth_month: number | null; interests: string[]; avatar: string }) => ({
  id: r.id,
  nickname: r.nickname,
  birthYear: r.birth_year,
  birthMonth: r.birth_month,
  age: ageFrom(r.birth_year, r.birth_month),
  interests: r.interests,
  avatar: r.avatar,
});

export async function familyRoutes(app: FastifyInstance) {
  app.patch("/api/family", async (req) => {
    const body = parse(FamilyPatch, req.body);
    const a = requireAuth(req);
    await familyDb(req, (db) =>
      db.query("update families set pseudonym = coalesce($2, pseudonym), avatar = coalesce($3, avatar) where id = $1", [a.familyId, body.pseudonym ?? null, body.avatar ?? null]),
    );
    return { ok: true };
  });

  app.patch("/api/family/settings", async (req) => {
    const body = parse(SettingsPatch, req.body);
    const a = requireAuth(req);
    await familyDb(req, (db) =>
      db.query(
        `update family_settings set community_enabled = coalesce($2, community_enabled), stories_enabled = coalesce($3, stories_enabled), updated_at = now()
          where family_id = $1`,
        [a.familyId, body.communityEnabled ?? null, body.storiesEnabled ?? null],
      ),
    );
    return { ok: true };
  });

  // ───── Children ─────
  app.get("/api/children", async (req) =>
    familyDb(req, async (db) => {
      const r = await db.query("select * from children order by created_at");
      return { children: r.rows.map(toChild) };
    }),
  );

  app.post("/api/children", async (req, reply) => {
    const body = parse(ChildInput, req.body);
    const a = requireAuth(req);
    const row = await familyDb(req, async (db) => {
      const count = (await db.query("select count(*)::int as n from children")).rows[0].n;
      if (count >= 12) throw new HttpError(400, "LIMIT", "وصلتم للحد الأقصى لعدد ملفات الأطفال.");
      return (
        await db.query("insert into children (family_id, nickname, birth_year, birth_month, interests, avatar) values ($1,$2,$3,$4,$5,$6) returning *", [
          a.familyId,
          body.nickname,
          body.birthYear,
          body.birthMonth ?? null,
          body.interests,
          body.avatar,
        ])
      ).rows[0];
    });
    return reply.code(201).send({ child: toChild(row) });
  });

  app.put<{ Params: { id: string } }>("/api/children/:id", async (req) => {
    const body = parse(ChildInput, req.body);
    const id = parse(z.string().uuid(), req.params.id);
    const row = await familyDb(req, async (db) =>
      (
        await db.query("update children set nickname=$2, birth_year=$3, birth_month=$4, interests=$5, avatar=$6 where id=$1 returning *", [
          id,
          body.nickname,
          body.birthYear,
          body.birthMonth ?? null,
          body.interests,
          body.avatar,
        ])
      ).rows[0],
    );
    if (!row) throw notFound("ملف الطفل");
    return { child: toChild(row) };
  });

  app.delete<{ Params: { id: string } }>("/api/children/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const n = await familyDb(req, async (db) => (await db.query("delete from children where id = $1", [id])).rowCount);
    if (!n) throw notFound("ملف الطفل");
    return { ok: true };
  });

  // ───── Levels & points ─────
  app.get("/api/levels", async (req) => {
    const base = { rules: { pointsPerCompletedActivity: GAMIFICATION.pointsPerCompletedActivity, basis: GAMIFICATION.basis }, levels: GAMIFICATION.levels };
    if (!req.auth) return { ...base, mine: null };
    return familyDb(req, async (db) => {
      const f = (await db.query("select points_total, completed_total from families where id = $1", [req.auth!.familyId])).rows[0];
      const history = (
        await db.query(
          `select p.points, p.reason, p.created_at, r.activity_title
             from points_ledger p left join activity_runs r on r.id = p.run_id
            order by p.created_at desc limit 30`,
        )
      ).rows.map((r) => ({ points: r.points, reason: r.reason, createdAt: r.created_at, activityTitle: r.activity_title }));
      const lp = levelFor(f.points_total, f.completed_total);
      return { ...base, mine: { points: f.points_total, completed: f.completed_total, levelId: lp.level.id, nextLevelId: lp.next?.id ?? null, progress: lp.progress, remaining: lp.remaining, history } };
    });
  });

  // ───── Account: change password, export, delete ─────
  app.post("/api/account/password", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) => {
    const body = parse(z.object({ current: z.string().min(1).max(200), next: z.string().min(10, "كلمة المرور يجب أن تكون ١٠ أحرف على الأقل.").max(200) }), req.body);
    const a = requireAuth(req);
    await familyDb(req, async (db) => {
      const u = (await db.query("select password_hash from users where id = $1", [a.userId])).rows[0];
      if (!(await verifyPassword(u.password_hash, body.current))) throw new HttpError(400, "WRONG_PASSWORD", "كلمة المرور الحالية غير صحيحة.");
      await db.query("update users set password_hash = $2 where id = $1", [a.userId, await hashPassword(body.next)]);
      // Sign out every other device.
      await db.query("delete from sessions where user_id = $1 and id <> $2", [a.userId, a.sessionId]);
    });
    return { ok: true };
  });

  app.get("/api/account/export", async (req, reply) => {
    const a = requireAuth(req);
    const data = await familyDb(req, async (db) => {
      const q = async (sql: string) => (await db.query(sql)).rows;
      return {
        exportedAt: new Date().toISOString(),
        note: "نسخة من بيانات أسرتكم في احتواء. الصور غير مضمّنة؛ يمكن تنزيلها من صفحة الذكريات.",
        user: (await db.query("select email, display_name, role, created_at from users where id = $1", [a.userId])).rows[0],
        family: (await db.query("select pseudonym, avatar, points_total, completed_total, created_at from families where id = $1", [a.familyId])).rows[0],
        children: await q("select nickname, birth_year, birth_month, interests, created_at from children"),
        activities: await q("select source, activity_type, title, content, saved, created_at from activities where family_id is not null"),
        runs: await q("select id, activity_title, activity_type, status, started_at, completed_at from activity_runs"),
        surveys: await q("select run_id, duration, feeling, engagement, participation, note, created_at from survey_responses"),
        memories: await q("select run_id, caption, (photo_key is not null) as has_photo, archived, created_at from memories"),
        activityImages: await q("select activity_id, kind, model, created_at from activity_images"),
        points: await q("select points, reason, created_at from points_ledger"),
        posts: await q(`select caption, text_status, photo_status, created_at from posts where family_id = app.family_id()`),
        comments: await q(`select body, text_status, created_at from comments where family_id = app.family_id()`),
      };
    });
    return reply.header("Content-Disposition", 'attachment; filename="ehtiwa-export.json"').send(data);
  });

  app.delete("/api/account", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req, reply) => {
    const body = parse(z.object({ password: z.string().min(1).max(200), confirm: z.literal("احذف") }), req.body);
    const a = requireAuth(req);
    const keys = await familyDb(req, async (db) => {
      const u = (await db.query("select password_hash from users where id = $1", [a.userId])).rows[0];
      if (!(await verifyPassword(u.password_hash, body.password))) throw new HttpError(400, "WRONG_PASSWORD", "كلمة المرور غير صحيحة.");
      const photos = [
        ...(await db.query("select photo_key as k from memories where photo_key is not null")).rows,
        ...(await db.query("select storage_key as k from activity_images")).rows,
      ].map((r) => r.k as string);
      // Cascades to users, sessions, children, activities, runs, surveys, memories, points, posts, comments, likes, follows.
      await db.query("delete from families where id = $1", [a.familyId]);
      return photos;
    });
    for (const key of keys) await storage().remove(key).catch(() => req.log.warn("photo delete failed; will need manual cleanup"));
    clearSessionCookie(reply);
    return { ok: true };
  });
}
