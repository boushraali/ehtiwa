// Integration tests against a real PostgreSQL (npm run dev:db). Creates a throwaway
// database "ehtiwa_test", runs migrations, and exercises the API in-process.
// AI and moderation providers are replaced with fakes — no network, no API keys.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import sharp from "sharp";
import type { FastifyInstance } from "fastify";
import { migrate } from "../scripts/migrate";
import type { AiActivity } from "../shared/activity";

const ADMIN_URL = process.env.DATABASE_ADMIN_URL ?? "postgres://postgres:postgres@localhost:5433/ehtiwa";
const TEST_DB = "ehtiwa_test";
// Roles are cluster-wide in PostgreSQL: reuse the dev password so running tests never
// changes the credentials the local dev server is using.
const APP_PW = process.env.DB_APP_PASSWORD ?? "change-me-locally";
const uploads = mkdtempSync(join(tmpdir(), "ehtiwa-test-"));

let app: FastifyInstance;
let mod: typeof import("../server/src/moderation");
let provider: typeof import("../server/src/ai/provider");
let imageProvider: typeof import("../server/src/ai/image-provider");
let db: typeof import("../server/src/db");

const adminUrlFor = (dbName: string) => {
  const u = new URL(ADMIN_URL);
  u.pathname = `/${dbName}`;
  return u.toString();
};

before(async () => {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  await c.query(`drop database if exists ${TEST_DB} with (force)`);
  await c.query(`create database ${TEST_DB} with encoding 'UTF8' lc_collate 'C' lc_ctype 'C' template template0`);
  await c.end();
  await migrate(adminUrlFor(TEST_DB), APP_PW, { log: false });

  const appUrl = new URL(adminUrlFor(TEST_DB));
  appUrl.username = "ehtiwa_app";
  appUrl.password = APP_PW;
  Object.assign(process.env, {
    NODE_ENV: "test",
    DATABASE_URL: appUrl.toString(),
    STORAGE_DRIVER: "local",
    STORAGE_LOCAL_DIR: uploads,
    ANTHROPIC_API_KEY: "",
    OPENAI_API_KEY: "",
    GEMINI_API_KEY: "",
    IMAGE_DAILY_LIMIT_PER_FAMILY: "3",
  });
  const { resetConfig } = await import("../server/src/config");
  resetConfig();
  const { buildApp } = await import("../server/src/app");
  mod = await import("../server/src/moderation");
  provider = await import("../server/src/ai/provider");
  imageProvider = await import("../server/src/ai/image-provider");
  db = await import("../server/src/db");
  app = await buildApp({ logger: false });
});

after(async () => {
  await app?.close();
  await db?.closePool();
  rmSync(uploads, { recursive: true, force: true });
});

// ───────── helpers ─────────
type Agent = { cookie: string; familyId: string };
async function call(agent: Agent | null, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.inject({
    method: method as "GET",
    url,
    payload: body as object,
    headers: { "x-ehtiwa": "1", ...(agent ? { cookie: agent.cookie } : {}), ...headers },
  });
  return { status: res.statusCode, json: res.body ? (() => { try { return JSON.parse(res.body); } catch { return null; } })() : null, res };
}
let n = 0;
async function register(pseudonym: string): Promise<Agent> {
  const email = `p${++n}-${Date.now()}@example.com`;
  const r = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    // Distinct client IPs so the (intentional) per-IP auth rate limit doesn't trip.
    remoteAddress: `10.0.0.${n}`,
    headers: { "x-ehtiwa": "1" },
    payload: { email, password: "correct-horse-battery", displayName: "ولي أمر", pseudonym, acceptPrivacy: true },
  });
  assert.equal(r.statusCode, 201, r.body);
  const cookie = String(r.headers["set-cookie"]).split(";")[0];
  const me = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
  return { cookie, familyId: JSON.parse(me.body).family.id, ...{ email } } as Agent & { email: string };
}
async function makeAdmin(agent: Agent) {
  const c = new pg.Client({ connectionString: adminUrlFor(TEST_DB) });
  await c.connect();
  await c.query("update users set role = 'admin' where family_id = $1", [agent.familyId]);
  await c.end();
}
async function libraryActivityId(agent: Agent) {
  const r = await call(agent, "GET", "/api/activities/library");
  return r.json.activities[0].id as string;
}
async function completedRun(agent: Agent, childIds: string[] = []) {
  const start = await call(agent, "POST", "/api/runs", { activityId: await libraryActivityId(agent), childIds });
  assert.equal(start.status, 201, JSON.stringify(start.json));
  const id = start.json.run.id as string;
  const done = await call(agent, "POST", `/api/runs/${id}/complete`, { survey: { duration: "15_30", feeling: "happy", engagement: "high", participation: "full" }, caption: "ذكرى جميلة" });
  assert.equal(done.status, 200, JSON.stringify(done.json));
  return { id, done: done.json };
}
async function pngBuffer() {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: { r: 120, g: 200, b: 160 } } })
    .png()
    .withMetadata({ exif: { IFD0: { Copyright: "secret-location-test" } } })
    .toBuffer();
}
function multipart(buf: Buffer, filename = "photo.png", type = "image/png") {
  const boundary = "----ehtiwaTestBoundary";
  const head = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="${filename}"\r\nContent-Type: ${type}\r\n\r\n`);
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, buf, tail]), contentType: `multipart/form-data; boundary=${boundary}` };
}

// ───────── tests ─────────
test("CSRF header is required for state-changing requests", async () => {
  const r = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "a@b.co", password: "x" } });
  assert.equal(r.statusCode, 403);
});

test("unauthenticated users cannot read family data", async () => {
  const r = await call(null, "GET", "/api/children");
  assert.equal(r.status, 401);
});

test("families are isolated (API + RLS)", async () => {
  const a = await register("أسرة النخلة");
  const b = await register("أسرة الواحة");
  const child = await call(a, "POST", "/api/children", { nickname: "سارة", birthYear: new Date().getFullYear() - 6, interests: ["الحيوانات"] });
  assert.equal(child.status, 201);
  const childId = child.json.child.id;

  assert.equal((await call(b, "GET", "/api/children")).json.children.length, 0);
  assert.equal((await call(b, "PUT", `/api/children/${childId}`, { nickname: "x", birthYear: 2019 })).status, 404);
  assert.equal((await call(b, "DELETE", `/api/children/${childId}`)).status, 404);

  const { id: runId } = await completedRun(a, [childId]);
  assert.equal((await call(b, "GET", `/api/runs/${runId}`)).status, 404);

  // Directly at the database layer: family B's context sees none of A's rows.
  const rows = await db.withCtx({ kind: "family", familyId: b.familyId, userId: "00000000-0000-0000-0000-000000000000" }, async (c) => {
    const out: Record<string, number> = {};
    for (const t of ["children", "activity_runs", "survey_responses", "memories", "points_ledger", "run_children"])
      out[t] = (await c.query(`select count(*)::int as n from ${t}`)).rows[0].n;
    return out;
  });
  assert.deepEqual(rows, { children: 0, activity_runs: 0, survey_responses: 0, memories: 0, points_ledger: 0, run_children: 0 });

  // B cannot insert rows into A's family.
  await assert.rejects(
    db.withCtx({ kind: "family", familyId: b.familyId, userId: "00000000-0000-0000-0000-000000000000" }, (c) =>
      c.query("insert into children (family_id, nickname, birth_year) values ($1, 'x', 2018)", [a.familyId]),
    ),
  );
});

test("points are awarded exactly once per completed activity", async () => {
  const a = await register("أسرة السدرة");
  const { id, done } = await completedRun(a);
  assert.equal(done.pointsAwarded, 10);
  assert.equal(done.progress.points, 10);
  const again = await call(a, "POST", `/api/runs/${id}/complete`, { survey: { feeling: "calm" } });
  assert.equal(again.json.pointsAwarded, 0);
  assert.equal(again.json.alreadyCompleted, true);
  assert.equal(again.json.progress.points, 10);
  // Families can never edit their cached totals directly.
  await assert.rejects(
    db.withCtx({ kind: "family", familyId: a.familyId, userId: "00000000-0000-0000-0000-000000000000" }, (c) => c.query("update families set points_total = 9999 where id = $1", [a.familyId])),
  );
});

test("photos: validated, metadata stripped, private to the family", async () => {
  const a = await register("أسرة الصورة");
  const b = await register("أسرة أخرى");
  const { id } = await completedRun(a);
  const bad = multipart(Buffer.from("not an image at all"), "x.png");
  const badRes = await app.inject({ method: "POST", url: `/api/runs/${id}/photo`, payload: bad.payload, headers: { "x-ehtiwa": "1", cookie: a.cookie, "content-type": bad.contentType } });
  assert.equal(badRes.statusCode, 400);

  const good = multipart(await pngBuffer());
  const up = await app.inject({ method: "POST", url: `/api/runs/${id}/photo`, payload: good.payload, headers: { "x-ehtiwa": "1", cookie: a.cookie, "content-type": good.contentType } });
  assert.equal(up.statusCode, 200, up.body);
  const memoryId = JSON.parse(up.body).memoryId;

  const mine = await app.inject({ method: "GET", url: `/api/memories/${memoryId}/photo`, headers: { cookie: a.cookie } });
  assert.equal(mine.statusCode, 200);
  const meta = await sharp(mine.rawPayload).metadata();
  assert.equal(meta.format, "webp");
  assert.equal(meta.exif, undefined, "EXIF must be stripped");

  const theirs = await app.inject({ method: "GET", url: `/api/memories/${memoryId}/photo`, headers: { cookie: b.cookie } });
  assert.equal(theirs.statusCode, 404);
});

test("AI generation: not configured → clear 503; configured → only anonymous data is sent", async () => {
  const a = await register("أسرة التجربة");
  const kid = (await call(a, "POST", "/api/children", { nickname: "ريم", birthYear: new Date().getFullYear() - 5, interests: ["الفضاء"] })).json.child;

  provider.setLlm(null);
  const off = await call(a, "POST", "/api/activities/generate", { childIds: [kid.id], activityType: "puzzle", durationMinutes: 20, location: "indoor" });
  assert.equal(off.status, 503);
  assert.equal(off.json.error.code, "AI_NOT_CONFIGURED");

  let seen = "";
  const fake: AiActivity = {
    title: "لغز النجوم",
    activityType: "puzzle",
    ageRange: { min: 4, max: 7 },
    difficulty: "easy",
    durationMinutes: 20,
    location: "indoor",
    goal: "فرصة للتفكير معًا",
    materials: [{ name: "ورق", optional: false }],
    steps: ["اجلسوا معًا", "اقرأوا اللغز", "فكروا في الإجابة"],
    roles: [],
    materialAlternatives: [{ missing: "ورق", alternative: "سبورة" }],
    safetyNotes: ["أشرفوا على الطفل"],
    parentQuestions: ["ما رأيك؟"],
    puzzle: { question: "ما الكوكب الذي نعيش عليه؟", hint: "انظر حولك", answer: "الأرض" },
    printable: null,
    story: null,
    assumptions: [],
  };
  provider.setLlm({
    provider: "fake",
    model: "fake-model",
    async generateStructured({ system, user }) {
      seen = system + user;
      return { output: fake as never, model: "fake-model" };
    },
  });
  const on = await call(a, "POST", "/api/activities/generate", {
    childIds: [kid.id],
    activityType: "puzzle",
    durationMinutes: 20,
    location: "indoor",
    mood: "ريم متعبة اليوم، رقمي 0551234567",
  });
  assert.equal(on.status, 201, JSON.stringify(on.json));
  assert.equal(on.json.activity.content.puzzle.answer, "الأرض");
  assert.ok(!seen.includes("ريم"), "child nickname must never reach the model");
  assert.ok(!seen.includes("0551234567"), "phone numbers must be scrubbed");
  assert.ok(!seen.includes(a.familyId), "no account identifiers");
  assert.ok(seen.includes('"age": 5'), "age is sent");

  // Unsafe output is rejected after one retry.
  provider.setLlm({ provider: "fake", model: "fake", generateStructured: async () => ({ output: { ...fake, materials: [{ name: "سكين", optional: false }] } as never, model: "fake" }) });
  const unsafe = await call(a, "POST", "/api/activities/generate", { ages: [5], activityType: "puzzle", durationMinutes: 20, location: "indoor" });
  assert.equal(unsafe.status, 502);
  provider.setLlm(undefined);
});

test("community: pending until moderated, child names blocked, reports hide content", async () => {
  const a = await register("أسرة المنشور");
  const b = await register("أسرة القارئ");
  const admin = await register("فريق المراجعة");
  await makeAdmin(admin);
  const kid = (await call(a, "POST", "/api/children", { nickname: "يوسف", birthYear: 2019 })).json.child;
  const { id: runId } = await completedRun(a, [kid.id]);

  // Must confirm after preview.
  assert.equal((await call(a, "POST", "/api/community/posts", { runId, caption: "مرحبا" })).status, 400);
  // Child name / phone are rejected server-side.
  const named = await call(a, "POST", "/api/community/posts", { runId, caption: "استمتع يوسف كثيرًا", confirmPublic: true });
  assert.equal(named.status, 422);

  // No moderator configured → stays pending_review, invisible to others.
  mod.setModerator(null);
  const p = await call(a, "POST", "/api/community/posts", { runId, caption: "بنينا مدينة صغيرة من الكرتون", confirmPublic: true });
  assert.equal(p.status, 201);
  assert.equal(p.json.post.textStatus, "pending_review");
  const postId = p.json.post.id;
  assert.equal((await call(b, "GET", "/api/community/feed")).json.posts.length, 0);

  // Owners can never approve their own content, even with direct SQL.
  await assert.rejects(
    db.withCtx({ kind: "family", familyId: a.familyId, userId: "00000000-0000-0000-0000-000000000000" }, (c) => c.query("update posts set text_status = 'approved' where id = $1", [postId])),
  );

  // Non-admins can't use the review API.
  assert.equal((await call(b, "GET", "/api/admin/queue")).status, 403);
  const queue = await call(admin, "GET", "/api/admin/queue");
  assert.ok(queue.json.posts.some((x: { id: string }) => x.id === postId));
  assert.equal((await call(admin, "POST", `/api/admin/posts/${postId}`, { action: "approve" })).status, 200);
  const feed = (await call(b, "GET", "/api/community/feed")).json.posts;
  assert.equal(feed.length, 1);
  assert.equal(JSON.stringify(feed).includes("يوسف"), false, "no child data in the public feed");

  // Likes never change points.
  const before = (await call(a, "GET", "/api/me")).json.progress.points;
  await call(b, "POST", `/api/community/posts/${postId}/like`);
  assert.equal((await call(a, "GET", "/api/me")).json.progress.points, before);

  // A child-safety report hides it immediately.
  const rep = await call(b, "POST", "/api/community/reports", { targetType: "post", targetId: postId, reason: "personal_info" });
  assert.equal(rep.status, 201);
  assert.equal(rep.json.hidden, true);
  assert.equal((await call(b, "GET", "/api/community/feed")).json.posts.length, 0);
  assert.equal((await call(b, "POST", "/api/community/reports", { targetType: "post", targetId: postId, reason: "other" })).status, 409);

  // Reviewer documents a decision; dismissing restores it. Reports are kept.
  const reportId = (await call(admin, "GET", "/api/admin/queue")).json.reports[0].id;
  assert.equal((await call(admin, "POST", `/api/admin/reports/${reportId}/resolve`, { decision: "dismissed", action: "restore", note: "لا توجد معلومات شخصية" })).status, 200);
  assert.equal((await call(b, "GET", "/api/community/feed")).json.posts.length, 1);
  assert.equal((await call(admin, "GET", "/api/admin/queue")).json.resolved.length >= 1, true);
});

test("moderation: flagged → needs_review; provider failure → stays pending_review", async () => {
  const a = await register("أسرة الفحص");
  const r1 = await completedRun(a);
  const r2 = await completedRun(a);
  const r3 = await completedRun(a);

  mod.setModerator({ name: "fake", check: async () => ({ flagged: true, categories: ["harassment"] }) });
  assert.equal((await call(a, "POST", "/api/community/posts", { runId: r1.id, caption: "نص للفحص", confirmPublic: true })).json.post.textStatus, "needs_review");

  mod.setModerator({ name: "fake", check: async () => { throw new Error("timeout"); } });
  assert.equal((await call(a, "POST", "/api/community/posts", { runId: r2.id, caption: "نص آخر", confirmPublic: true })).json.post.textStatus, "pending_review");

  mod.setModerator({ name: "fake", check: async () => ({ flagged: false, categories: [] }) });
  assert.equal((await call(a, "POST", "/api/community/posts", { runId: r3.id, caption: "نص لطيف", confirmPublic: true })).json.post.textStatus, "approved");
  mod.setModerator(undefined);
});

test("monthly report numbers are computed from survey answers", async () => {
  const a = await register("أسرة التقرير");
  await completedRun(a);
  await completedRun(a);
  const r = await call(a, "GET", "/api/reports/monthly");
  assert.equal(r.status, 200);
  const c = r.json.report.current;
  assert.equal(c.activities, 2);
  assert.equal(c.minutesApprox, 44); // 2 × midpoint of 15–30
  assert.equal(c.feelings.happy, 2);
  assert.equal(c.fullParticipation, 2);
  assert.equal(c.pointsEarned, 20);
});

test("account deletion removes the family's data and photos", async () => {
  const a = await register("أسرة الحذف");
  const { id } = await completedRun(a);
  const good = multipart(await pngBuffer());
  await app.inject({ method: "POST", url: `/api/runs/${id}/photo`, payload: good.payload, headers: { "x-ehtiwa": "1", cookie: a.cookie, "content-type": good.contentType } });
  assert.equal((await call(a, "DELETE", "/api/account", { password: "wrong", confirm: "احذف" })).status, 400);
  assert.equal((await call(a, "DELETE", "/api/account", { password: "correct-horse-battery", confirm: "احذف" })).status, 200);
  const c = new pg.Client({ connectionString: adminUrlFor(TEST_DB) });
  await c.connect();
  const left = (await c.query("select count(*)::int as n from activity_runs where family_id = $1", [a.familyId])).rows[0].n;
  await c.end();
  assert.equal(left, 0);
  assert.equal((await call(a, "GET", "/api/me")).json.user, null);
});

test("activity images: coloring pages & blocks ideas — private, validated, B&W A4, anonymous prompts", async () => {
  const a = await register("أسرة الرسم");
  const b = await register("أسرة الجيران");
  await call(a, "POST", "/api/children", { nickname: "ريم", birthYear: new Date().getFullYear() - 5 });
  const lib = (await call(a, "GET", "/api/activities/library")).json.activities as { id: string; activityType: string }[];
  const coloring = lib.find((x) => x.activityType === "coloring")!;
  const blocks = lib.find((x) => x.activityType === "blocks")!;
  const puzzle = lib.find((x) => x.activityType === "puzzle")!;

  // Not configured → clear setup error, no image.
  imageProvider.setImageProvider(null);
  const off = await call(a, "POST", `/api/activities/${coloring.id}/image`);
  assert.equal(off.status, 503);
  assert.equal(off.json.error.code, "IMAGES_NOT_CONFIGURED");
  assert.equal((await call(a, "GET", `/api/activities/${coloring.id}/image`)).json.image, null);

  // Fake provider returns a COLOURFUL image; we capture the prompt.
  let prompt = "";
  const colourful = await sharp({ create: { width: 900, height: 1200, channels: 3, background: { r: 230, g: 120, b: 40 } } })
    .composite([{ input: await sharp({ create: { width: 400, height: 400, channels: 3, background: { r: 10, g: 60, b: 200 } } }).png().toBuffer(), top: 300, left: 250 }])
    .png()
    .toBuffer();
  imageProvider.setImageProvider({
    provider: "fake",
    model: "fake-image",
    async generateImage(p) {
      prompt = p;
      return { data: colourful, mime: "image/png", model: "fake-image" };
    },
  });

  assert.equal((await call(a, "POST", `/api/activities/${puzzle.id}/image`)).status, 400, "only coloring/blocks");

  const made = await call(a, "POST", `/api/activities/${coloring.id}/image`);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.match(prompt, /black-and-white coloring page/);
  assert.match(prompt, /no text/i);

  const file = await app.inject({ method: "GET", url: `/api/activities/${coloring.id}/image/file`, headers: { cookie: a.cookie } });
  assert.equal(file.statusCode, 200);
  assert.equal(file.headers["content-type"], "image/png");
  const { data, info } = await sharp(file.rawPayload).raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [1654, 2339], "A4 page");
  const values = new Set<number>();
  for (let i = 0; i < data.length; i++) values.add(data[i]);
  assert.ok([...values].every((v) => v === 0 || v === 255), `pure black & white, got ${[...values].slice(0, 5)}`);

  const dl = await app.inject({ method: "GET", url: `/api/activities/${coloring.id}/image/file?download=1`, headers: { cookie: a.cookie } });
  assert.match(String(dl.headers["content-disposition"]), /attachment; filename="ehtiwa-coloring-page.png"/);

  // Another family can't see or fetch it.
  assert.equal((await call(b, "GET", `/api/activities/${coloring.id}/image`)).json.image, null);
  assert.equal((await app.inject({ method: "GET", url: `/api/activities/${coloring.id}/image/file`, headers: { cookie: b.cookie } })).statusCode, 404);

  // Blocks idea → webp reference image.
  const bl = await call(a, "POST", `/api/activities/${blocks.id}/image`);
  assert.equal(bl.status, 201);
  assert.match(prompt, /generic, unbranded toy building blocks/);
  const bf = await app.inject({ method: "GET", url: `/api/activities/${blocks.id}/image/file`, headers: { cookie: a.cookie } });
  assert.equal(bf.headers["content-type"], "image/webp");

  // A family-written activity mentioning the child: the nickname never reaches the image service.
  const custom = await call(a, "POST", "/api/activities/custom", { title: "رسمة ريم للحديقة", activityType: "coloring", durationMinutes: 20, location: "indoor", steps: ["لوّنوا الرسمة"] });
  assert.equal((await call(a, "POST", `/api/activities/${custom.json.activity.id}/image`)).status, 201);
  assert.ok(!prompt.includes("ريم"), "child nickname must be scrubbed from the image prompt");

  // Daily cap (3 in tests), checked with a fresh family so the per-minute rate limit doesn't interfere.
  const c = await register("أسرة الحد اليومي");
  for (let i = 0; i < 3; i++) assert.equal((await call(c, "POST", `/api/activities/${coloring.id}/image`)).status, 201);
  const capped = await call(c, "POST", `/api/activities/${coloring.id}/image`);
  assert.equal(capped.status, 429);
  assert.equal(capped.json.error.code, "IMAGE_LIMIT");

  // Delete.
  assert.equal((await call(a, "DELETE", `/api/activities/${coloring.id}/image`)).status, 200);
  assert.equal((await call(a, "GET", `/api/activities/${coloring.id}/image`)).json.image, null);
  imageProvider.setImageProvider(undefined);
});
