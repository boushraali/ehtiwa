import pg from "pg";
import { config } from "./config";

export type DbClient = pg.PoolClient;

/**
 * The security context a query runs under. It is written into transaction-local
 * settings that the RLS policies in db/migrations/002_rls.sql read.
 */
export type DbCtx =
  | { kind: "family"; familyId: string; userId: string }
  | { kind: "admin"; familyId: string; userId: string }
  | { kind: "moderator"; familyId: string; userId: string }
  | { kind: "system" };

let pool: pg.Pool | null = null;

export function getPool(): pg.Pool {
  if (!pool) {
    const c = config();
    pool = new pg.Pool({
      connectionString: c.DATABASE_URL,
      ssl: c.DATABASE_SSL ? { rejectUnauthorized: true } : undefined,
      max: 10,
      idleTimeoutMillis: 30_000,
      // Never log query parameters (they may contain family data).
    });
    pool.on("error", (err) => console.error("pg pool error:", err.message));
  }
  return pool;
}

export async function closePool() {
  await pool?.end();
  pool = null;
}

/** Run `fn` inside one transaction with the given RLS context. */
export async function withCtx<T>(ctx: DbCtx, fn: (db: DbClient) => Promise<T>): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("begin");
    await client.query(
      "select set_config('app.ctx', $1, true), set_config('app.family_id', $2, true), set_config('app.user_id', $3, true)",
      [ctx.kind, ctx.kind === "system" ? "" : ctx.familyId, ctx.kind === "system" ? "" : ctx.userId],
    );
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export const asSystem = <T>(fn: (db: DbClient) => Promise<T>) => withCtx({ kind: "system" }, fn);
