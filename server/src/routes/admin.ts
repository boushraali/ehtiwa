import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { adminDb, requireAuth } from "../auth";
import type { DbClient } from "../db";
import { parse } from "../http";
import { badRequest, notFound } from "../errors";
import { storage } from "../storage";

const PostAction = z.object({
  action: z.enum(["approve", "reject", "hide", "unhide", "approve_photo", "reject_photo"]),
});
const CommentAction = z.object({ action: z.enum(["approve", "reject", "hide", "unhide"]) });
const Resolve = z.object({
  decision: z.enum(["upheld", "dismissed"]),
  action: z.enum(["hide", "reject", "restore", "none"]),
  note: z.string().trim().min(3, "وثّقوا سبب القرار باختصار.").max(1000),
});

async function logHuman(db: DbClient, userId: string, target: string, id: string, action: string, from: string | null, to: string | null) {
  await db.query(
    "insert into moderation_log (target_type, target_id, actor, actor_user_id, from_status, to_status, action) values ($1, $2, 'human', $3, $4, $5, $6)",
    [target, id, userId, from, to, action],
  );
}

async function applyToTarget(db: DbClient, userId: string, type: "post" | "comment", id: string, action: string) {
  const table = type === "post" ? "posts" : "comments";
  const cur = (await db.query(`select text_status from ${table} where id = $1`, [id])).rows[0];
  if (!cur) throw notFound("المحتوى");
  const published = type === "post" ? ", published_at = coalesce(published_at, now())" : "";
  switch (action) {
    case "approve":
      await db.query(`update ${table} set text_status = 'approved'${published} where id = $1`, [id]);
      await logHuman(db, userId, type, id, "approve", cur.text_status, "approved");
      break;
    case "reject":
      await db.query(`update ${table} set text_status = 'rejected' where id = $1`, [id]);
      await logHuman(db, userId, type, id, "reject", cur.text_status, "rejected");
      break;
    case "hide":
      await db.query(`update ${table} set hidden_by_admin = true where id = $1`, [id]);
      await logHuman(db, userId, type, id, "hide", null, "hidden");
      break;
    case "unhide":
    case "restore":
      await db.query(`update ${table} set hidden_by_admin = false, hidden_by_report = false where id = $1`, [id]);
      await logHuman(db, userId, type, id, "restore", null, "visible");
      break;
    case "approve_photo":
    case "reject_photo": {
      if (type !== "post") throw badRequest("إجراء غير صالح.");
      const to = action === "approve_photo" ? "approved" : "rejected";
      const r = await db.query("update posts set photo_status = $2 where id = $1 and include_photo returning id", [id, to]);
      if (!r.rowCount) throw badRequest("لا توجد صورة لهذا المنشور.");
      await logHuman(db, userId, "photo", id, action, "pending_human", to);
      break;
    }
  }
}

export async function adminRoutes(app: FastifyInstance) {
  app.get("/api/admin/queue", async (req) =>
    adminDb(req, async (db) => {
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
        await db.query("select id, target_type, reason, decision, action_taken, reviewer_note, reviewed_at from reports where status = 'resolved' order by reviewed_at desc limit 20")
      ).rows;
      return {
        posts: posts.map((p) => ({ ...p, photo_url: p.has_photo ? `/api/admin/posts/${p.id}/photo` : null })),
        comments,
        reports,
        resolved,
      };
    }),
  );

  app.post<{ Params: { id: string } }>("/api/admin/posts/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { action } = parse(PostAction, req.body);
    const a = requireAuth(req);
    await adminDb(req, (db) => applyToTarget(db, a.userId, "post", id, action));
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/admin/comments/:id", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const { action } = parse(CommentAction, req.body);
    const a = requireAuth(req);
    await adminDb(req, (db) => applyToTarget(db, a.userId, "comment", id, action));
    return { ok: true };
  });

  /** Reports are never deleted automatically; the reviewer documents a decision and action. */
  app.post<{ Params: { id: string } }>("/api/admin/reports/:id/resolve", async (req) => {
    const id = parse(z.string().uuid(), req.params.id);
    const b = parse(Resolve, req.body);
    const a = requireAuth(req);
    await adminDb(req, async (db) => {
      const r = (await db.query("select target_type, target_id, status from reports where id = $1", [id])).rows[0];
      if (!r) throw notFound("البلاغ");
      if (r.status === "resolved") throw badRequest("تمت معالجة هذا البلاغ مسبقًا.");
      if (b.action !== "none") await applyToTarget(db, a.userId, r.target_type, r.target_id, b.action);
      await db.query(
        "update reports set status = 'resolved', decision = $2, action_taken = $3, reviewer_note = $4, reviewed_by = $5, reviewed_at = now() where id = $1",
        [id, b.decision, b.action, b.note, a.userId],
      );
      // Dismissed and no other open safety report → lift the temporary hide.
      if (b.decision === "dismissed") {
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
    const key = await adminDb(req, async (db) => (await db.query("select m.photo_key from posts p join memories m on m.id = p.memory_id where p.id = $1 and p.include_photo", [id])).rows[0]?.photo_key);
    if (!key) throw notFound("الصورة");
    return storage().deliver(reply, key);
  });
}
