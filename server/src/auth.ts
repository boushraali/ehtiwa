import { createHash, randomBytes } from "node:crypto";
import { hash, verify } from "@node-rs/argon2";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { asSystem, withCtx, type DbClient } from "./db";
import { config } from "./config";
import { forbidden, unauthorized } from "./errors";

export const SESSION_COOKIE = "ehtiwa_session";
const SESSION_DAYS = 30;

export interface AuthInfo {
  userId: string;
  familyId: string;
  role: "parent" | "moderator" | "admin";
  sessionId: string;
}

declare module "fastify" {
  interface FastifyRequest {
    auth: AuthInfo | null;
  }
}

// argon2id with OWASP-recommended parameters.
export const hashPassword = (password: string) => hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
export const verifyPassword = (stored: string, password: string) => verify(stored, password).catch(() => false);

const tokenHash = (token: string) => createHash("sha256").update(token).digest();

export async function createSession(db: DbClient, userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.query("insert into sessions (user_id, token_hash, expires_at) values ($1, $2, now() + $3::interval)", [
    userId,
    tokenHash(token),
    `${SESSION_DAYS} days`,
  ]);
  return token;
}

export function setSessionCookie(reply: FastifyReply, token: string) {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: config().isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export function clearSessionCookie(reply: FastifyReply) {
  reply.clearCookie(SESSION_COOKIE, { path: "/" });
}

export async function authPlugin(app: FastifyInstance) {
  app.decorateRequest("auth", null);
  app.addHook("onRequest", async (req) => {
    req.auth = null;
    const token = req.cookies[SESSION_COOKIE];
    if (!token || token.length > 100) return;
    const row = await asSystem(async (db) => {
      const r = await db.query(
        `select s.id as session_id, u.id as user_id, u.family_id, u.role
           from sessions s join users u on u.id = s.user_id
          where s.token_hash = $1 and s.expires_at > now()`,
        [tokenHash(token)],
      );
      return r.rows[0];
    });
    if (row) req.auth = { userId: row.user_id, familyId: row.family_id, role: row.role, sessionId: row.session_id };
  });
}

export function requireAuth(req: FastifyRequest): AuthInfo {
  if (!req.auth) throw unauthorized();
  return req.auth;
}

/** Run queries as the signed-in family (RLS restricts every row to that family). */
export function familyDb<T>(req: FastifyRequest, fn: (db: DbClient) => Promise<T>): Promise<T> {
  const a = requireAuth(req);
  return withCtx({ kind: "family", familyId: a.familyId, userId: a.userId }, fn);
}

/** Platform administrators only (reference library, everything a moderator can do). */
export function adminDb<T>(req: FastifyRequest, fn: (db: DbClient) => Promise<T>): Promise<T> {
  const a = requireAuth(req);
  if (a.role !== "admin") throw forbidden();
  return withCtx({ kind: "admin", familyId: a.familyId, userId: a.userId }, fn);
}

/** Community reviewers: moderators and admins. Roles are granted with `npm run admin:create`. */
export function reviewDb<T>(req: FastifyRequest, fn: (db: DbClient) => Promise<T>): Promise<T> {
  const a = requireAuth(req);
  if (a.role !== "admin" && a.role !== "moderator") throw forbidden();
  return withCtx({ kind: a.role, familyId: a.familyId, userId: a.userId }, fn);
}

export async function purgeExpiredSessions() {
  await asSystem((db) => db.query("delete from sessions where expires_at < now()"));
}
