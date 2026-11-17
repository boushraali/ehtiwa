// Demo data for presentations (local/dev only): staff accounts + two families with community
// content waiting for review, so the admin panel shows real queues. Goes through the real API
// (in-process), so every rule — moderation, RLS, guards — applies exactly as in normal use.
//   npm run demo:seed
import pg from "pg";
import sharp from "sharp";
import { buildApp } from "../server/src/app";
import { closePool } from "../server/src/db";
import { hashPassword } from "../server/src/auth";

if (process.env.NODE_ENV === "production") {
  console.error("demo:seed is for local demos only and refuses to run in production.");
  process.exit(1);
}
const adminUrl = process.env.DATABASE_ADMIN_URL;
if (!adminUrl) {
  console.error("DATABASE_ADMIN_URL is required (see .env.example).");
  process.exit(1);
}

const PASSWORD = "Ehtiwa-Demo-2026";
const ACCOUNTS = {
  admin: { email: "admin@ehtiwa.demo", displayName: "مديرة المنصة", pseudonym: "فريق احتواء", role: "admin" },
  moderator: { email: "moderator@ehtiwa.demo", displayName: "مشرف المجتمع", pseudonym: "مراجعة المجتمع", role: "moderator" },
  palm: { email: "palm@ehtiwa.demo", displayName: "أم سارة", pseudonym: "أسرة النخلة", role: "parent" },
  oasis: { email: "oasis@ehtiwa.demo", displayName: "أبو يوسف", pseudonym: "أسرة الواحة", role: "parent" },
} as const;
type Key = keyof typeof ACCOUNTS;

const owner = new pg.Client({ connectionString: adminUrl, ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: true } : undefined });
await owner.connect();
const existing = (await owner.query("select email from users where email = any($1)", [Object.values(ACCOUNTS).map((a) => a.email)])).rows.map((r) => r.email as string);

const printAccess = () => {
  console.log("\n================ حسابات العرض (بيئة محلية فقط) ================");
  console.log(`كلمة المرور لكل الحسابات: ${PASSWORD}`);
  console.log(`  لوحة المدير      ${ACCOUNTS.admin.email}`);
  console.log(`  مشرف المجتمع     ${ACCOUNTS.moderator.email}`);
  console.log(`  أسرة النخلة      ${ACCOUNTS.palm.email}`);
  console.log(`  أسرة الواحة      ${ACCOUNTS.oasis.email}`);
  console.log("افتحوا http://localhost:5173/login وسجّلوا الدخول بحساب المدير — ستفتح لوحة المدير مباشرة.");
  console.log("===============================================================\n");
};

if (existing.length) {
  // Already seeded: just make sure the documented password and roles still work.
  const hash = await hashPassword(PASSWORD);
  for (const a of Object.values(ACCOUNTS)) await owner.query("update users set password_hash = $2, role = $3 where email = $1", [a.email, hash, a.role]);
  await owner.end();
  console.log("بيانات العرض موجودة مسبقًا؛ أُعيد ضبط كلمة المرور والأدوار فقط.");
  printAccess();
  process.exit(0);
}

const app = await buildApp({ logger: false });
let ip = 0;
const cookies: Partial<Record<Key, string>> = {};
const call = async (who: Key, method: string, url: string, body?: unknown, extraHeaders: Record<string, string> = {}, raw?: Buffer) => {
  const res = await app.inject({
    method: method as "GET",
    url,
    remoteAddress: `10.20.0.${Object.keys(ACCOUNTS).indexOf(who) + 1}`,
    payload: raw ?? (body as object),
    headers: { "x-ehtiwa": "1", cookie: cookies[who] ?? "", ...extraHeaders },
  });
  const json = res.body ? JSON.parse(res.body) : null;
  if (res.statusCode >= 400) throw new Error(`${method} ${url} → ${res.statusCode} ${json?.error?.code ?? ""}`);
  return json;
};

// 1) Accounts (registered through the API, then promoted with the owner connection).
for (const [key, a] of Object.entries(ACCOUNTS) as [Key, (typeof ACCOUNTS)[Key]][]) {
  const r = await app.inject({
    method: "POST",
    url: "/api/auth/register",
    remoteAddress: `10.30.0.${++ip}`,
    headers: { "x-ehtiwa": "1" },
    payload: { email: a.email, password: PASSWORD, displayName: a.displayName, pseudonym: a.pseudonym, acceptPrivacy: true },
  });
  if (r.statusCode !== 201) throw new Error(`register ${a.email} → ${r.statusCode}`);
  cookies[key] = String(r.headers["set-cookie"]).split(";")[0];
  if (a.role !== "parent") await owner.query("update users set role = $2 where email = $1", [a.email, a.role]);
}

// 2) Families, children and completed activities.
const year = new Date().getFullYear();
const sara = (await call("palm", "POST", "/api/children", { nickname: "سارة", birthYear: year - 6, interests: ["الرسم", "الحيوانات"] })).child.id;
const yousef = (await call("oasis", "POST", "/api/children", { nickname: "يوسف", birthYear: year - 5, interests: ["المكعبات", "الفضاء"] })).child.id;
const library = (await call("palm", "GET", "/api/activities/library")).activities as { id: string; title: string }[];
const complete = async (who: Key, child: string, activityId: string, feeling: string) => {
  const run = (await call(who, "POST", "/api/runs", { activityId, childIds: [child] })).run.id as string;
  await call(who, "POST", `/api/runs/${run}/complete`, { survey: { duration: "15_30", feeling, engagement: "high", participation: "full" }, caption: "وقت جميل معًا" });
  return run;
};
const palmRun1 = await complete("palm", sara, library[0].id, "happy");
const palmRun2 = await complete("palm", sara, library[1].id, "excited");
const oasisRun1 = await complete("oasis", yousef, library[2].id, "happy");
const oasisRun2 = await complete("oasis", yousef, library[3].id, "calm");
await complete("oasis", yousef, library[4].id, "happy");

// A colourful illustration stands in for a family photo (no real child images in demo data).
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600"><rect width="900" height="600" fill="#e8f7f1"/>
<rect x="330" y="380" width="240" height="90" rx="12" fill="#f6c945"/><rect x="360" y="290" width="180" height="90" rx="12" fill="#46b3a5"/>
<rect x="390" y="200" width="120" height="90" rx="12" fill="#5b8def"/><circle cx="160" cy="130" r="70" fill="#f6c945"/></svg>`;
const photo = await sharp(Buffer.from(svg)).png().toBuffer();
const boundary = "----ehtiwaDemo";
const form = Buffer.concat([
  Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="photo"; filename="tower.png"\r\nContent-Type: image/png\r\n\r\n`),
  photo,
  Buffer.from(`\r\n--${boundary}--\r\n`),
]);
await call("palm", "POST", `/api/runs/${palmRun2}/photo`, undefined, { "content-type": `multipart/form-data; boundary=${boundary}` }, form);

// 3) Community: one published post (approved by the moderator), others waiting for review.
const published = (await call("palm", "POST", "/api/community/posts", { runId: palmRun1, caption: "قضينا مساءً ممتعًا في نشاط اليوم، وضحكنا كثيرًا 🌿", confirmPublic: true })).post.id as string;
if ((await call("moderator", "GET", "/api/admin/queue")).posts.some((p: { id: string }) => p.id === published))
  await call("moderator", "POST", `/api/admin/posts/${published}`, { action: "approve" });
await call("palm", "POST", "/api/community/posts", { runId: palmRun2, caption: "بنينا برجًا ملوّنًا من المكعبات، وكانت ابنتنا فخورة جدًا بما صنعته!", includePhoto: true, confirmPublic: true, confirmPhotoConsent: true });
await call("oasis", "POST", "/api/community/posts", { runId: oasisRun1, caption: "تجربة رائعة نقترحها على كل الأسر في عطلة نهاية الأسبوع.", confirmPublic: true });
const rejected = (await call("oasis", "POST", "/api/community/posts", { runId: oasisRun2, caption: "استمتعنا كثيرًا! راسلوني على الخاص لأرسل لكم صور النشاط كاملة.", confirmPublic: true })).post.id as string;
await call("admin", "POST", `/api/admin/posts/${rejected}`, { action: "reject", reason: "المنصة لا تدعم التواصل الخاص بين الأسر حفاظًا على الخصوصية. أعيدوا النشر دون طلب التواصل." });
await call("oasis", "POST", `/api/community/posts/${published}/comments`, { body: "فكرة جميلة! سنجربها مع أطفالنا هذا الأسبوع." });
await call("oasis", "POST", "/api/community/reports", { targetType: "post", targetId: published, reason: "other", details: "أرجو التأكد من أن الوصف لا يكشف معلومات شخصية." });

await app.close();
await closePool();
await owner.end();
console.log("تم إنشاء بيانات العرض: حسابات فريق، أسرتان، أنشطة مكتملة، منشورات وصورة وتعليق وبلاغ بانتظار المراجعة.");
printAccess();
