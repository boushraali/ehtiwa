import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth, reviewDb } from "../auth";
import type { DbClient } from "../db";
import { parse } from "../http";
import { badRequest, notFound } from "../errors";
import { storage } from "../storage";
import { asSystem } from "../db";
import { getLlm } from "../ai/provider";
import { getImageProvider } from "../ai/image-provider";
import { getModerator } from "../moderation";
import { getOcr } from "../reference/ocr";
import { config } from "../config";

const Reason = z.string().trim().max(500).optional();
const PostAction = z
  .object({
    action: z.enum(["approve", "reject", "hide", "unhide", "approve_photo", "reject_photo", "delete"]),
    reason: Reason,
  })
  .refine((v) => !["reject", "reject_photo", "delete"].includes(v.action) || (v.reason?.length ?? 0) >= 3, {
    message: "اكتبوا سببًا مختصرًا للقرار (يظهر لصاحب المحتوى عند الرفض).",
    path: ["reason"],
  });
const CommentAction = z
  .object({ action: z.enum(["approve", "reject", "hide", "unhide", "delete"]), reason: Reason })
  .refine((v) => !["reject", "delete"].includes(v.action) || (v.reason?.length ?? 0) >= 3, {
    message: "اكتبوا سببًا مختصرًا للقرار (يظهر لصاحب المحتوى عند الرفض).",
    path: ["reason"],
  });
const Resolve = z.object({
  decision: z.enum(["upheld", "dismissed"]),
  action: z.enum(["hide", "reject", "restore", "delete", "none"]),
  note: z.string().trim().min(3, "وثّقوا سبب القرار باختصار.").max(1000),
});

async function logHuman(db: DbClient, userId: string, target: string, id: string, action: string, from: string | null, to: string | null, reason: string | null = null) {
  await db.query(
    "insert into moderation_log (target_type, target_id, actor, actor_user_id, from_status, to_status, action, reason) values ($1, $2, 'human', $3, $4, $5, $6, $7)",
    [target, id, userId, from, to, action, reason],
  );
}

/**
 * Applies a reviewer decision. The reviewer and time are stored on the item (shown to its
 * owner together with the reason) and in the append-only moderation_log.
 */
async function applyToTarget(db: DbClient, userId: string, type: "post" | "comment", id: string, action: string, reason: string | null = null) {
  const table = type === "post" ? "posts" : "comments";
  const cur = (await db.query(`select text_status from ${table} where id = $1`, [id])).rows[0];
  if (!cur) throw notFound("المحتوى");
  const stamp = "reviewed_by = $2, reviewed_at = now()";
  switch (action) {
    case "approve": {
      const published = type === "post" ? ", published_at = coalesce(published_at, now())" : "";
      await db.query(`update ${table} set text_status = 'approved', review_reason = null, ${stamp}${published} where id = $1`, [id, userId]);
      await logHuman(db, userId, type, id, "approve", cur.text_status, "approved");
      break;
    }
    case "reject":
      await db.query(`update ${table} set text_status = 'rejected', review_reason = $3, ${stamp} where id = $1`, [id, userId, reason]);
      await logHuman(db, userId, type, id, "reject", cur.text_status, "rejected", reason);
      break;
    case "hide":
      await db.query(`update ${table} set hidden_by_admin = true, review_reason = coalesce($3, review_reason), ${stamp} where id = $1`, [id, userId, reason]);
      await logHuman(db, userId, type, id, "hide", null, "hidden", reason);
      break;
    case "unhide":
    case "restore":
      await db.query(`update ${table} set hidden_by_admin = false, hidden_by_report = false, ${stamp} where id = $1`, [id, userId]);
      await logHuman(db, userId, type, id, "restore", null, "visible");
      break;
    case "delete":
      // Removes the public item only (comments cascade with a post). The family's private memory
      // and photo are untouched. The log keeps who deleted it, when and why — not the content.
      await db.query(`delete from ${table} where id = $1`, [id]);
      await logHuman(db, userId, type, id, "delete", cur.text_status, "deleted", reason);
      break;
    case "approve_photo":
    case "reject_photo": {
      if (type !== "post") throw badRequest("إجراء غير صالح.");
      const to = action === "approve_photo" ? "approved" : "rejected";
      const r = await db.query(
        "update posts set photo_status = $2, photo_review_reason = $3, photo_reviewed_by = $4, photo_reviewed_at = now() where id = $1 and include_photo returning id",
        [id, to, action === "reject_photo" ? reason : null, userId],
      );
      if (!r.rowCount) throw badRequest("لا توجد صورة لهذا المنشور.");
      await logHuman(db, userId, "photo", id, action, "pending_human", to, action === "reject_photo" ? reason : null);
      break;
    }
  }
}

/** Reviewer identity for the audit view. Users are not readable under RLS, so names are looked up server-side for staff only. */
async function withReviewerNames<T extends { actor_user_id: string | null }>(rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.actor_user_id).filter(Boolean))] as string[];
  const names = new Map<string, { name: string; role: string }>();
  if (ids.length)
    for (const u of await asSystem(async (db) => (await db.query("select id, display_name, role from users where id = any($1::uuid[])", [ids])).rows))
      names.set(u.id, { name: u.display_name, role: u.role });
  return rows.map(({ actor_user_id, ...r }) => ({ ...r, reviewer: actor_user_id ? (names.get(actor_user_id) ?? { name: "حساب محذوف", role: "" }) : null }));
}

export async function adminRoutes(app: FastifyInstance) {
  /**
   * Dashboard figures for staff: COUNTS only (no names, text or photos). Families' private data
   * (children, activities, memories) is isolated by RLS even from staff, so it is not counted here.
   */
  app.get("/api/admin/overview", async (req) => {
    const a = requireAuth(req);
    // Review figures are read with the reviewer's own permissions (403 for non-staff).
    const decisions7d = await reviewDb(req, async (db) =>
      (await db.query("select count(*)::int as n from moderation_log where actor = 'human' and created_at > now() - interval '7 days'")).rows[0].n as number,
    );
    const n = await asSystem(async (db) => {
      const one = async (sql: string) => (await db.query(sql)).rows[0].n as number;
      return {
        families: await one("select count(*)::int as n from families"),
        publishedPosts: await one("select count(*)::int as n from posts where text_status = 'approved' and not hidden_by_report and not hidden_by_admin"),
        pendingPosts: await one("select count(*)::int as n from posts where text_status in ('pending_review', 'needs_review')"),
        flaggedPosts: await one("select count(*)::int as n from posts where text_status = 'needs_review'"),
        pendingPhotos: await one("select count(*)::int as n from posts where photo_status = 'pending_human'"),
        pendingComments: await one("select count(*)::int as n from comments where text_status in ('pending_review', 'needs_review')"),
        openReports: await one("select count(*)::int as n from reports where status = 'open'"),
        childSafetyReports: await one("select count(*)::int as n from reports where status = 'open' and child_safety"),
        referenceBooks: await one("select count(*)::int as n from reference_books"),
        referenceReady: await one("select count(*)::int as n from reference_books where status = 'ready'"),
        referencePassages: await one("select coalesce(sum(chunk_count), 0)::int as n from reference_books where status = 'ready'"),
      };
    });
    const llm = getLlm();
    return {
      role: a.role,
      counts: { ...n, decisions7d },
      services: {
        ai: llm ? `${llm.provider} · ${llm.model}` : null,
        images: getImageProvider()?.model ?? null,
        ocr: getOcr()?.model ?? null,
        moderation: getModerator()?.name ?? null,
        storage: config().STORAGE_DRIVER,
      },
    };
  });

  app.get("/api/admin/queue", async (req) =>
    reviewDb(req, async (db) => {
      const posts = (
        await db.query(
          `select p.id, p.caption, p.text_status, p.photo_status, p.include_photo, p.hidden_by_report, p.hidden_by_admin,
                  p.moderation_attempts, p.created_at, p.activity_type, f.pseudonym,
                  (p.include_photo and p.memory_id is not null) as has_photo,
                  (select coalesce(array_agg(distinct l.flagged_categories[1]) filter (where l.flagged_categories[1] is not null), '{}')
                     from moderation_log l where l.target_id = p.id) as flags
             from posts p join families f on f.id = p.family_id
            where p.text_status in ('pending_review', 'needs_review') or p.photo_status = 'pending_human' or p.hidden_by_report
            order by (p.text_status = 'needs_review') desc, p.created_at`,
        )
      ).rows;
      const comments = (
        await db.query(
          `select c.id, c.body, c.text_status, c.hidden_by_report, c.moderation_attempts, c.created_at, c.post_id, f.pseudonym
             from comments c join families f on f.id = c.family_id
            where c.text_status in ('pending_review', 'needs_review') or c.hidden_by_report
            order by (c.text_status = 'needs_review') desc, c.created_at`,
        )
      ).rows;
      const reports = (
        await db.query(
          `select r.id, r.target_type, r.target_id, r.reason, r.details, r.child_safety, r.created_at,
                  coalesce(p.caption, c.body) as target_text
             from reports r
             left join posts p on r.target_type = 'post' and p.id = r.target_id
             left join comments c on r.target_type = 'comment' and c.id = r.target_id
            where r.status = 'open' order by r.child_safety desc, r.created_at`,
        )
      ).rows;
      const resolved = (
        await db.query("select id, target_type, reason, decision, action_taken, reviewer_note, reviewed_at, reviewed_by as actor_user_id from reports where status = 'resolved' order by reviewed_at desc limit 20")
      ).rows;
      const history = (
        await db.query(
          `select id, target_type, target_id, action, from_status, to_status, reason, actor_user_id, created_at
             from moderation_log where actor = 'human' order by created_at desc limit 40`,
        )
      ).rows;
      return {
        posts: posts.map((p) => ({ ...p, photo_url: p.has_photo ? `/api/admin/posts/${p.id}/photo` : null })),
        comments,
        reports,
        resolved: await withReviewerNames(resolved),
        history: await withReviewerNames(history),
      };
    }),
  );

  app.post<{ Params: { id: string } }>("/api/admin/posts/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { action, reason } = parse(PostAction, req.body);
    const a = requireAuth(req);
    await reviewDb(req, (db) => applyToTarget(db, a.userId, "post", id, action, reason || null));
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/admin/comments/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { action, reason } = parse(CommentAction, req.body);
    const a = requireAuth(req);
    await reviewDb(req, (db) => applyToTarget(db, a.userId, "comment", id, action, reason || null));
    return { ok: true };
  });

  /** Reports are never deleted automatically; the reviewer documents a decision and action. */
  app.post<{ Params: { id: string } }>("/api/admin/reports/:id/resolve", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(Resolve, req.body);
    const a = requireAuth(req);
    await reviewDb(req, async (db) => {
      const r = (await db.query("select target_type, target_id, status from reports where id = $1", [id])).rows[0];
      if (!r) throw notFound("البلاغ");
      if (r.status === "resolved") throw badRequest("تمت معالجة هذا البلاغ مسبقًا.");
      const exists = (await db.query(`select 1 from ${r.target_type === "post" ? "posts" : "comments"} where id = $1`, [r.target_id])).rowCount;
      if (b.action !== "none" && exists) await applyToTarget(db, a.userId, r.target_type, r.target_id, b.action, b.action === "restore" ? null : b.note.slice(0, 500));
      await db.query(
        "update reports set status = 'resolved', decision = $2, action_taken = $3, reviewer_note = $4, reviewed_by = $5, reviewed_at = now() where id = $1",
        [id, b.decision, b.action, b.note, a.userId],
      );
      // Dismissed and no other open safety report → lift the temporary hide.
      if (b.decision === "dismissed" && exists) {
        const others = (await db.query("select 1 from reports where target_id = $1 and status = 'open' and child_safety", [r.target_id])).rowCount;
        if (!others) {
          const table = r.target_type === "post" ? "posts" : "comments";
          await db.query(`update ${table} set hidden_by_report = false where id = $1`, [r.target_id]);
        }
      }
      await logHuman(db, a.userId, "report", id, `resolve:${b.decision}:${b.action}`, "open", "resolved");
    });
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/admin/posts/:id/photo", async (req, reply) => {
    const id = parse(z.string().uuid(), req.params.id);
    const key = await reviewDb(req, async (db) => (await db.query("select m.photo_key from posts p join memories m on m.id = p.memory_id where p.id = $1 and p.include_photo", [id])).rows[0]?.photo_key);
    if (!key) throw notFound("الصورة");
    return storage().deliver(reply, key);
  });
}
