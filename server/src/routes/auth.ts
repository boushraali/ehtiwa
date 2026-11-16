import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { asSystem } from "../db";
import { clearSessionCookie, createSession, familyDb, hashPassword, requireAuth, setSessionCookie, verifyPassword } from "../auth";
import { parse } from "../http";
import { HttpError } from "../errors";
import { levelFor } from "../../../shared/levels";

const Register = z.object({
  email: z.string().trim().toLowerCase().email("البريد الإلكتروني غير صحيح.").max(200),
  password: z.string().min(10, "كلمة المرور يجب أن تكون ١٠ أحرف على الأقل.").max(200),
  displayName: z.string().trim().min(1, "اكتبوا اسم ولي الأمر.").max(60),
  pseudonym: z.string().trim().min(2, "اكتبوا اسمًا مستعارًا للأسرة.").max(40),
  acceptPrivacy: z.literal(true, { error: "يلزم الموافقة على سياسة الخصوصية." }),
});

const Login = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(1).max(200),
});

// A real hash verified for unknown emails, so failed logins take the same time either way.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= hashPassword("timing-equaliser-not-a-real-password"));

export async function authRoutes(app: FastifyInstance) {
  const authLimit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/auth/register", authLimit, async (req, reply) => {
    const body = parse(Register, req.body);
    const passwordHash = await hashPassword(body.password);
    const token = await asSystem(async (db) => {
      const exists = await db.query("select 1 from users where email = $1", [body.email]);
      if (exists.rowCount) throw new HttpError(409, "EMAIL_TAKEN", "هذا البريد مسجل مسبقًا. جرّبوا تسجيل الدخول.");
      const fam = await db.query("insert into families (pseudonym) values ($1) returning id", [body.pseudonym]);
      const familyId = fam.rows[0].id as string;
      await db.query("insert into family_settings (family_id) values ($1)", [familyId]);
      const user = await db.query(
        "insert into users (family_id, email, password_hash, display_name, last_login_at) values ($1, $2, $3, $4, now()) returning id",
        [familyId, body.email, passwordHash, body.displayName],
      );
      return createSession(db, user.rows[0].id);
    });
    setSessionCookie(reply, token);
    return reply.code(201).send({ ok: true });
  });

  app.post("/api/auth/login", authLimit, async (req, reply) => {
    const body = parse(Login, req.body);
    const user = await asSystem(async (db) => (await db.query("select id, password_hash from users where email = $1", [body.email])).rows[0]);
    const ok = await verifyPassword(user?.password_hash ?? (await getDummyHash()), body.password);
    if (!user || !ok) throw new HttpError(401, "INVALID_CREDENTIALS", "البريد الإلكتروني أو كلمة المرور غير صحيحة.");
    const token = await asSystem(async (db) => {
      await db.query("update users set last_login_at = now() where id = $1", [user.id]);
      return createSession(db, user.id);
    });
    setSessionCookie(reply, token);
    return { ok: true };
  });

  app.post("/api/auth/logout", async (req, reply) => {
    if (req.auth) await familyDb(req, (db) => db.query("delete from sessions where id = $1", [req.auth!.sessionId]));
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get("/api/me", async (req) => {
    if (!req.auth) return { user: null };
    const a = requireAuth(req);
    return familyDb(req, async (db) => {
      const u = (await db.query("select id, email, display_name, role from users where id = $1", [a.userId])).rows[0];
      const f = (await db.query("select id, pseudonym, avatar, points_total, completed_total from families where id = $1", [a.familyId])).rows[0];
      const s = (await db.query("select community_enabled, stories_enabled from family_settings where family_id = $1", [a.familyId])).rows[0];
      const kids = (await db.query("select count(*)::int as n from children")).rows[0].n as number;
      const lp = levelFor(f.points_total, f.completed_total);
      return {
        user: { id: u.id, email: u.email, displayName: u.display_name, role: u.role },
        family: { id: f.id, pseudonym: f.pseudonym, avatar: f.avatar, childrenCount: kids },
        settings: { communityEnabled: s?.community_enabled ?? true, storiesEnabled: s?.stories_enabled ?? true },
        progress: {
          points: f.points_total,
          completed: f.completed_total,
          levelId: lp.level.id,
          nextLevelId: lp.next?.id ?? null,
          progress: lp.progress,
          remaining: lp.remaining,
        },
      };
    });
  });
}
