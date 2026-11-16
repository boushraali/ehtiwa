import { config } from "./config";
import { asSystem, type DbClient } from "./db";
import { findPersonalInfo } from "./ai/privacy";

/**
 * Automated TEXT screening for community posts/comments. It is a first filter only:
 * it can miss things or over-flag, it is not a child-abuse/CSAM detector, and it never
 * sees photos. Every flagged item goes to a human reviewer; failures never approve.
 */
export interface TextModerator {
  readonly name: string;
  /** Throws on network/API failure. */
  check(text: string): Promise<{ flagged: boolean; categories: string[] }>;
}

class OpenAiModerator implements TextModerator {
  readonly name: string;
  constructor(
    private apiKey: string,
    private model: string,
  ) {
    this.name = `openai:${model}`;
  }
  async check(text: string) {
    const res = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.apiKey}` },
      // Only the post/comment text is sent — no names, account data or images.
      body: JSON.stringify({ model: this.model, input: text }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`moderation http ${res.status}`);
    const json = (await res.json()) as { results?: { flagged: boolean; categories: Record<string, boolean> }[] };
    const r = json.results?.[0];
    if (!r) throw new Error("moderation: empty result");
    return { flagged: r.flagged, categories: Object.entries(r.categories).filter(([, v]) => v).map(([k]) => k) };
  }
}

let moderator: TextModerator | null | undefined;
export function getModerator(): TextModerator | null {
  if (moderator !== undefined) return moderator;
  const c = config();
  moderator = c.MODERATION_PROVIDER === "openai" && c.OPENAI_API_KEY ? new OpenAiModerator(c.OPENAI_API_KEY, c.OPENAI_MODERATION_MODEL) : null;
  return moderator;
}
export function setModerator(m: TextModerator | null | undefined) {
  moderator = m;
}

type Target = "post" | "comment";
const TABLE: Record<Target, "posts" | "comments"> = { post: "posts", comment: "comments" };
const TEXT_COL: Record<Target, "caption" | "body"> = { post: "caption", comment: "body" };
export const MAX_MODERATION_ATTEMPTS = 6;

async function log(db: DbClient, target: Target, id: string, from: string, to: string, action: string, categories: string[] = []) {
  await db.query(
    "insert into moderation_log (target_type, target_id, actor, from_status, to_status, action, flagged_categories) values ($1, $2, 'auto', $3, $4, $5, $6)",
    [target, id, from, to, action, categories],
  );
}

/**
 * pending_review → approved | needs_review, or stays pending_review on failure.
 * Runs under the 'system' RLS context.
 */
export async function moderateTarget(target: Target, id: string): Promise<string> {
  const table = TABLE[target];
  const row = await asSystem(async (db) => {
    const r = await db.query(`select ${TEXT_COL[target]} as text, text_status from ${table} where id = $1`, [id]);
    return r.rows[0] as { text: string; text_status: string } | undefined;
  });
  if (!row || row.text_status !== "pending_review") return row?.text_status ?? "missing";

  // 1) Local personal-information screen first (data minimisation: flagged text is not sent out).
  const pii = findPersonalInfo(row.text);
  if (pii.length) {
    await asSystem(async (db) => {
      await db.query(`update ${table} set text_status = 'needs_review' where id = $1 and text_status = 'pending_review'`, [id]);
      await log(db, target, id, "pending_review", "needs_review", "local_personal_info", pii.map((p) => `pii:${p.kind}`));
    });
    return "needs_review";
  }

  // 2) External text moderation. Not configured → stays pending for a human.
  const mod = getModerator();
  if (!mod) return "pending_review";
  let result: { flagged: boolean; categories: string[] };
  try {
    result = await mod.check(row.text);
  } catch {
    await asSystem((db) => db.query(`update ${table} set moderation_attempts = moderation_attempts + 1 where id = $1`, [id]));
    return "pending_review"; // failure is NOT approval
  }
  const next = result.flagged ? "needs_review" : "approved";
  await asSystem(async (db) => {
    const extra = target === "post" && next === "approved" ? ", published_at = now()" : "";
    await db.query(`update ${table} set text_status = $2, moderation_attempts = moderation_attempts + 1${extra} where id = $1 and text_status = 'pending_review'`, [id, next]);
    await log(db, target, id, "pending_review", next, result.flagged ? "auto_flagged" : "auto_approved", result.categories);
  });
  return next;
}

/** Background retry for items left in pending_review (e.g. after a timeout). */
export function startModerationWorker(intervalMs = 60_000): () => void {
  let running = false;
  const tick = async () => {
    if (running || !getModerator()) return;
    running = true;
    try {
      for (const target of ["post", "comment"] as const) {
        const ids = await asSystem(async (db) => {
          const r = await db.query(
            `select id from ${TABLE[target]} where text_status = 'pending_review' and moderation_attempts < $1
               and created_at < now() - interval '20 seconds' order by created_at limit 25`,
            [MAX_MODERATION_ATTEMPTS],
          );
          return r.rows.map((x) => x.id as string);
        });
        for (const id of ids) await moderateTarget(target, id).catch(() => {});
      }
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => void tick(), intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
