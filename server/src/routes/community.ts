import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { familyDb, requireAuth } from "../auth";
import { asSystem, type DbClient } from "../db";
import { ageBand, ageFrom, parse } from "../http";
import { HttpError, badRequest, conflict, notFound } from "../errors";
import { storage } from "../storage";
import { moderateTarget } from "../moderation";
import { findPersonalInfo, PII_MESSAGES } from "../ai/privacy";
import { ACTIVITY_TYPES, CHILD_SAFETY_REASONS, REPORT_REASONS, SURVEY_DURATIONS } from "../../../shared/constants";
import { hasFeature, levelFor } from "../../../shared/levels";

const NewPost = z.object({
  runId: z.string().uuid(),
  caption: z.string().trim().min(1, "اكتبوا وصفًا قصيرًا.").max(500),
  includePhoto: z.boolean().default(false),
  /** The parent saw the preview and confirmed public sharing. */
  confirmPublic: z.literal(true, { error: "يلزم تأكيد النشر بعد المعاينة." }),
  /** Required only when a photo is included. */
  confirmPhotoConsent: z.boolean().default(false),
});

const FeedQuery = z.object({
  scope: z.enum(["all", "following"]).default("all"),
  type: z.enum(ACTIVITY_TYPES).optional(),
  age: z.enum(["2-4", "5-7", "8-10", "11-14"]).optional(),
  duration: z.enum(SURVEY_DURATIONS).optional(),
  before: z.string().datetime().optional(),
});

const familyBadge = (points: number, completed: number) => {
  const { level } = levelFor(points, completed);
  return { levelId: level.id, levelName: level.name, emoji: level.emoji, badge: level.badge, frame: hasFeature(points, completed, "badgeFrame") };
};

const VISIBLE = "p.text_status = 'approved' and not p.hidden_by_report and not p.hidden_by_admin";

async function feed(db: DbClient, opts: z.infer<typeof FeedQuery> & { familyId?: string }) {
  const r = await db.query(
    `select p.id, p.family_id, p.caption, p.activity_type, p.age_band, p.duration_bucket, p.published_at,
            (p.include_photo and p.photo_status = 'approved' and p.memory_id is not null) as has_photo,
            f.pseudonym, f.avatar, f.points_total, f.completed_total,
            (select count(*)::int from post_likes l where l.post_id = p.id) as likes,
            exists (select 1 from post_likes l where l.post_id = p.id and l.family_id = app.family_id()) as liked,
            (select count(*)::int from comments c where c.post_id = p.id and c.text_status = 'approved' and not c.hidden_by_report and not c.hidden_by_admin) as comments,
            exists (select 1 from follows fo where fo.follower_id = app.family_id() and fo.followed_id = p.family_id) as following
       from posts p join families f on f.id = p.family_id
      where ${VISIBLE}
        and not exists (select 1 from blocks b where b.family_id = app.family_id() and b.blocked_family_id = p.family_id)
        and ($1::text = 'all' or exists (select 1 from follows fo where fo.follower_id = app.family_id() and fo.followed_id = p.family_id))
        and ($2::text is null or p.activity_type = $2)
        and ($3::text is null or p.age_band = $3)
        and ($4::text is null or p.duration_bucket = $4)
        and ($5::timestamptz is null or p.published_at < $5)
        and ($6::uuid is null or p.family_id = $6)
      order by p.published_at desc limit 20`,
    [opts.scope, opts.type ?? null, opts.age ?? null, opts.duration ?? null, opts.before ?? null, opts.familyId ?? null],
  );
  return r.rows.map((p) => ({
    id: p.id,
    caption: p.caption,
    activityType: p.activity_type,
    ageBand: p.age_band,
    durationBucket: p.duration_bucket,
    publishedAt: p.published_at,
    photoUrl: p.has_photo ? `/api/community/posts/${p.id}/photo` : null,
    likes: p.likes,
    liked: p.liked,
    comments: p.comments,
    family: { id: p.family_id, pseudonym: p.pseudonym, avatar: p.avatar, following: p.following, ...familyBadge(p.points_total, p.completed_total) },
  }));
}

async function childNames(db: DbClient): Promise<string[]> {
  return (await db.query("select nickname from children")).rows.map((r) => r.nickname as string);
}

function rejectPersonalInfo(text: string, names: string[]) {
  const found = findPersonalInfo(text, names);
  if (found.length)
    throw new HttpError(422, "PERSONAL_INFO", "لحماية خصوصية أطفالكم، أزيلوا المعلومات الشخصية من النص قبل النشر.", {
      problems: [...new Set(found.map((f) => PII_MESSAGES[f.kind]))],
    });
}

/** Has the owner of `ownerFamilyId` blocked the current family? (system context: reads another family's blocks) */
async function blockedByOwner(ownerFamilyId: string, myFamilyId: string) {
  return asSystem(async (db) => {
    const r = await db.query("select 1 from blocks where family_id = $1 and blocked_family_id = $2 and kind = 'block'", [ownerFamilyId, myFamilyId]);
    return !!r.rowCount;
  });
}

async function visiblePost(db: DbClient, id: string) {
  const p = (await db.query(`select p.id, p.family_id from posts p where p.id = $1 and ${VISIBLE}`, [id])).rows[0];
  if (!p) throw notFound("المنشور");
  return p as { id: string; family_id: string };
}

async function communityEnabled(db: DbClient) {
  const s = (await db.query("select community_enabled from family_settings where family_id = app.family_id()")).rows[0];
  if (s && !s.community_enabled) throw new HttpError(403, "COMMUNITY_DISABLED", "المشاركة في المجتمع متوقفة من إعدادات أسرتكم.");
}

export async function communityRoutes(app: FastifyInstance) {
  app.get("/api/community/feed", async (req) => {
    const q = parse(FeedQuery, req.query);
    return familyDb(req, async (db) => ({ posts: await feed(db, q) }));
  });

  app.get("/api/community/mine", async (req) =>
    familyDb(req, async (db) => {
      const r = await db.query(
        `select p.id, p.caption, p.text_status, p.photo_status, p.include_photo, p.hidden_by_report, p.hidden_by_admin, p.created_at, p.published_at, r.activity_title,
                p.review_reason, p.reviewed_at, p.photo_review_reason, p.photo_reviewed_at
           from posts p left join activity_runs r on r.id = p.run_id
          where p.family_id = app.family_id() order by p.created_at desc`,
      );
      return {
        posts: r.rows.map((p) => ({
          id: p.id,
          caption: p.caption,
          textStatus: p.text_status,
          photoStatus: p.photo_status,
          includePhoto: p.include_photo,
          hidden: p.hidden_by_report || p.hidden_by_admin,
          createdAt: p.created_at,
          publishedAt: p.published_at,
          activityTitle: p.activity_title,
          // The reviewer's decision is shown to the owner; the reviewer's identity is not.
          reviewReason: p.text_status === "rejected" || p.hidden_by_admin ? p.review_reason : null,
          reviewedAt: p.reviewed_at,
          photoReviewReason: p.photo_status === "rejected" ? p.photo_review_reason : null,
          photoReviewedAt: p.photo_reviewed_at,
        })),
      };
    }),
  );

  app.post("/api/community/posts", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = parse(NewPost, req.body);
    const a = requireAuth(req);
    if (b.includePhoto && !b.confirmPhotoConsent) throw badRequest("يلزم تأكيد الموافقة الصريحة على نشر الصورة.");
    const postId = await familyDb(req, async (db) => {
      await communityEnabled(db);
      rejectPersonalInfo(b.caption, await childNames(db));
      const run = (await db.query("select id, status, activity_type from activity_runs where id = $1", [b.runId])).rows[0];
      if (!run || run.status !== "completed") throw badRequest("يمكن نشر الأنشطة المكتملة فقط.");
      const memory = (await db.query("select id, photo_key from memories where run_id = $1", [b.runId])).rows[0];
      if (b.includePhoto && !memory?.photo_key) throw badRequest("لا توجد صورة لهذا النشاط.");
      const ages = (await db.query("select c.birth_year, c.birth_month from run_children rc join children c on c.id = rc.child_id where rc.run_id = $1", [b.runId])).rows.map((c) =>
        ageFrom(c.birth_year, c.birth_month),
      );
      const survey = (await db.query("select duration from survey_responses where run_id = $1", [b.runId])).rows[0];
      try {
        const p = await db.query(
          `insert into posts (family_id, run_id, memory_id, caption, activity_type, age_band, duration_bucket, include_photo, consent_confirmed_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, now()) returning id`,
          [a.familyId, b.runId, memory?.id ?? null, b.caption, run.activity_type, ages.length ? ageBand(Math.min(...ages)) : null, survey?.duration ?? null, b.includePhoto],
        );
        return p.rows[0].id as string;
      } catch (e) {
        if ((e as { code?: string }).code === "23505") throw conflict("سبق نشر هذا النشاط في المجتمع.");
        throw e;
      }
    });
    // Saved as pending_review; screened server-side before anyone else can see it.
    const textStatus = await moderateTarget("post", postId).catch(() => "pending_review");
    return reply.code(201).send({ post: { id: postId, textStatus, photoStatus: b.includePhoto ? "pending_human" : "none" } });
  });

  app.delete<{ Params: { id: string } }>("/api/community/posts/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const n = await familyDb(req, async (db) => (await db.query("delete from posts where id = $1 and family_id = app.family_id()", [id])).rowCount);
    if (!n) throw notFound("المنشور");
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/community/posts/:id/photo", async (req, reply) => {
    const id = parse(z.string().uuid(), req.params.id);
    const key = await familyDb(req, async (db) =>
      (
        await db.query(
          `select m.photo_key from posts p join memories m on m.id = p.memory_id
            where p.id = $1 and p.include_photo and p.photo_status = 'approved' and ${VISIBLE}`,
          [id],
        )
      ).rows[0]?.photo_key,
    );
    if (!key) throw notFound("الصورة");
    return storage().deliver(reply, key);
  });

  // ───── Likes (no points) ─────
  app.post<{ Params: { id: string } }>("/api/community/posts/:id/like", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const a = requireAuth(req);
    const post = await familyDb(req, (db) => visiblePost(db, id));
    if (await blockedByOwner(post.family_id, a.familyId)) throw new HttpError(403, "BLOCKED", "لا يمكن التفاعل مع هذا المنشور.");
    await familyDb(req, (db) => db.query("insert into post_likes (post_id, family_id) values ($1, $2) on conflict do nothing", [id, a.familyId]));
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/community/posts/:id/like", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    await familyDb(req, (db) => db.query("delete from post_likes where post_id = $1 and family_id = app.family_id()", [id]));
    return { ok: true };
  });

  // ───── Comments ─────
  app.get<{ Params: { id: string } }>("/api/community/posts/:id/comments", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    return familyDb(req, async (db) => {
      await visiblePost(db, id);
      const r = await db.query(
        `select c.id, c.body, c.text_status, c.created_at, c.family_id, f.pseudonym, f.avatar, c.review_reason, c.reviewed_at,
                (c.family_id = app.family_id()) as mine
           from comments c join families f on f.id = c.family_id
          where c.post_id = $1
            and ((c.text_status = 'approved' and not c.hidden_by_report and not c.hidden_by_admin) or c.family_id = app.family_id())
            and not exists (select 1 from blocks b where b.family_id = app.family_id() and b.blocked_family_id = c.family_id)
          order by c.created_at`,
        [id],
      );
      return {
        comments: r.rows.map((c) => ({
          id: c.id,
          body: c.body,
          status: c.text_status,
          createdAt: c.created_at,
          mine: c.mine,
          // Only the comment's author sees why it was rejected.
          reviewReason: c.mine && c.text_status === "rejected" ? c.review_reason : null,
          family: { id: c.family_id, pseudonym: c.pseudonym, avatar: c.avatar },
        })),
      };
    });
  });

  app.post<{ Params: { id: string } }>("/api/community/posts/:id/comments", { config: { rateLimit: { max: 15, timeWindow: "1 minute" } } }, async (req, reply) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { body } = parse(z.object({ body: z.string().trim().min(1, "اكتبوا تعليقًا.").max(300) }), req.body);
    const a = requireAuth(req);
    const commentId = await familyDb(req, async (db) => {
      await communityEnabled(db);
      const post = await visiblePost(db, id);
      if (await blockedByOwner(post.family_id, a.familyId)) throw new HttpError(403, "BLOCKED", "لا يمكن التعليق على هذا المنشور.");
      rejectPersonalInfo(body, await childNames(db));
      return (await db.query("insert into comments (post_id, family_id, body) values ($1, $2, $3) returning id", [id, a.familyId, body])).rows[0].id as string;
    });
    const status = await moderateTarget("comment", commentId).catch(() => "pending_review");
    return reply.code(201).send({ comment: { id: commentId, status } });
  });

  app.delete<{ Params: { id: string } }>("/api/community/comments/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const n = await familyDb(req, async (db) => (await db.query("delete from comments where id = $1 and family_id = app.family_id()", [id])).rowCount);
    if (!n) throw notFound("التعليق");
    return { ok: true };
  });

  // ───── Family profiles, follow, block/mute ─────
  app.get<{ Params: { id: string } }>("/api/community/families/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    return familyDb(req, async (db) => {
      const f = (await db.query("select id, pseudonym, avatar, points_total, completed_total from families where id = $1", [id])).rows[0];
      if (!f) throw notFound("الحساب العائلي");
      const counts = (
        await db.query(
          `select (select count(*)::int from follows where followed_id = $1) as followers,
                  (select count(*)::int from follows where follower_id = $1) as following,
                  exists (select 1 from follows where follower_id = app.family_id() and followed_id = $1) as is_following,
                  (select kind from blocks where family_id = app.family_id() and blocked_family_id = $1) as block_kind`,
          [id],
        )
      ).rows[0];
      return {
        family: {
          id: f.id,
          pseudonym: f.pseudonym,
          avatar: f.avatar,
          isMe: f.id === req.auth!.familyId,
          followers: counts.followers,
          following: counts.following,
          isFollowing: counts.is_following,
          blockKind: counts.block_kind,
          completed: f.completed_total,
          ...familyBadge(f.points_total, f.completed_total),
        },
        posts: counts.block_kind ? [] : await feed(db, { scope: "all", familyId: id }),
      };
    });
  });

  app.post<{ Params: { id: string } }>("/api/community/families/:id/follow", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const a = requireAuth(req);
    if (id === a.familyId) throw badRequest("لا يمكن متابعة حسابكم.");
    if (await blockedByOwner(id, a.familyId)) throw new HttpError(403, "BLOCKED", "لا يمكن متابعة هذا الحساب.");
    await familyDb(req, (db) => db.query("insert into follows (follower_id, followed_id) values ($1, $2) on conflict do nothing", [a.familyId, id]));
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/community/families/:id/follow", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    await familyDb(req, (db) => db.query("delete from follows where follower_id = app.family_id() and followed_id = $1", [id]));
    return { ok: true };
  });

  app.get("/api/community/blocks", async (req) =>
    familyDb(req, async (db) => {
      const r = await db.query("select b.blocked_family_id as id, b.kind, f.pseudonym, f.avatar from blocks b join families f on f.id = b.blocked_family_id where b.family_id = app.family_id() order by b.created_at desc");
      return { blocks: r.rows };
    }),
  );
  app.post<{ Params: { id: string } }>("/api/community/families/:id/block", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { kind } = parse(z.object({ kind: z.enum(["block", "mute"]) }), req.body);
    const a = requireAuth(req);
    if (id === a.familyId) throw badRequest("لا يمكن حظر حسابكم.");
    await familyDb(req, async (db) => {
      await db.query("insert into blocks (family_id, blocked_family_id, kind) values ($1, $2, $3) on conflict (family_id, blocked_family_id) do update set kind = excluded.kind", [a.familyId, id, kind]);
      if (kind === "block") await db.query("delete from follows where follower_id = $1 and followed_id = $2", [a.familyId, id]);
    });
    return { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/community/families/:id/block", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    await familyDb(req, (db) => db.query("delete from blocks where family_id = app.family_id() and blocked_family_id = $1", [id]));
    return { ok: true };
  });

  // ───── Reports ─────
  app.post("/api/community/reports", { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req, reply) => {
    const b = parse(
      z.object({
        targetType: z.enum(["post", "comment"]),
        targetId: z.string().uuid(),
        reason: z.enum(REPORT_REASONS),
        details: z.string().trim().max(500).optional(),
      }),
      req.body,
    );
    const a = requireAuth(req);
    const childSafety = CHILD_SAFETY_REASONS.includes(b.reason);
    await familyDb(req, async (db) => {
      const table = b.targetType === "post" ? "posts" : "comments";
      // Checked first: content we already reported may now be hidden from us.
      const already = (await db.query("select 1 from reports where reporter_family_id = app.family_id() and target_type = $1 and target_id = $2", [b.targetType, b.targetId])).rowCount;
      if (already) throw conflict("سبق أن أبلغتم عن هذا المحتوى، وهو قيد المراجعة.");
      const exists = (await db.query(`select 1 from ${table} where id = $1`, [b.targetId])).rowCount;
      if (!exists) throw notFound("المحتوى");
      try {
        await db.query("insert into reports (reporter_family_id, target_type, target_id, reason, details, child_safety) values ($1, $2, $3, $4, $5, $6)", [
          a.familyId,
          b.targetType,
          b.targetId,
          b.reason,
          b.details || null,
          childSafety,
        ]);
      } catch (e) {
        if ((e as { code?: string }).code === "23505") throw conflict("سبق أن أبلغتم عن هذا المحتوى، وهو قيد المراجعة.");
        throw e;
      }
    });
    if (childSafety) {
      // Hide immediately from the public until a reviewer decides.
      await asSystem(async (db) => {
        const table = b.targetType === "post" ? "posts" : "comments";
        await db.query(`update ${table} set hidden_by_report = true where id = $1`, [b.targetId]);
        await db.query("insert into moderation_log (target_type, target_id, actor, action, to_status) values ($1, $2, 'auto', 'hidden_pending_report', 'hidden')", [b.targetType, b.targetId]);
      });
    }
    return reply.code(201).send({
      ok: true,
      hidden: childSafety,
      message: childSafety ? "شكرًا لكم. أخفينا المحتوى مؤقتًا حتى يراجعه فريق احتواء." : "شكرًا لكم. وصل البلاغ إلى فريق المراجعة.",
    });
  });
}
