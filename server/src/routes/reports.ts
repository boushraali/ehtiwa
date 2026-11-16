import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { familyDb, requireAuth } from "../auth";
import { parse } from "../http";
import { HttpError } from "../errors";
import { anonymousSummaryInput, buildReport, metricsHash, parseMonth, writeSummary } from "../reports";
import { AiError } from "../ai/provider";

const Q = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
  childId: z.string().uuid().optional(),
});

export async function reportRoutes(app: FastifyInstance) {
  app.get("/api/reports/monthly", async (req) => {
    const q = parse(Q, req.query);
    const a = requireAuth(req);
    const month = parseMonth(q.month);
    return familyDb(req, async (db) => {
      const report = await buildReport(db, a.familyId, month, q.childId ?? null);
      const hash = metricsHash(anonymousSummaryInput(report));
      const cached = (
        await db.query("select summary, ai_model, metrics_hash, created_at from monthly_reports where month = $1::date and child_id is not distinct from $2", [`${month}-01`, q.childId ?? null])
      ).rows[0];
      return { report, summary: cached && cached.metrics_hash === hash ? { ...cached.summary, model: cached.ai_model, createdAt: cached.created_at } : null };
    });
  });

  /** AI wording only. Every number shown in the report is computed by the app, not the model. */
  app.post("/api/reports/monthly/summary", { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (req) => {
    const q = parse(Q, req.body);
    const a = requireAuth(req);
    const month = parseMonth(q.month);
    const report = await familyDb(req, (db) => buildReport(db, a.familyId, month, q.childId ?? null));
    if (report.current.activities === 0) throw new HttpError(400, "NO_DATA", "لا توجد أنشطة مكتملة في هذا الشهر لكتابة ملخص عنها.");
    let out;
    try {
      out = await writeSummary(report);
    } catch (e) {
      req.log.warn({ code: e instanceof AiError ? e.code : "unknown" }, "report summary failed");
      throw new HttpError(503, "AI_UNAVAILABLE", "تعذّر كتابة الملخص الآن. الأرقام أعلاه محسوبة وصحيحة، ويمكنكم المحاولة لاحقًا.");
    }
    if (!out) throw new HttpError(503, "AI_NOT_CONFIGURED", "كتابة الملخص بالذكاء الاصطناعي غير مفعّلة على هذا الخادم. الأرقام المعروضة محسوبة من إجاباتكم.");
    const hash = metricsHash(anonymousSummaryInput(report));
    await familyDb(req, (db) =>
      db.query(
        `insert into monthly_reports (family_id, month, child_id, metrics_hash, summary, ai_model) values ($1, $2::date, $3, $4, $5, $6)
         on conflict (family_id, month, coalesce(child_id, '00000000-0000-0000-0000-000000000000'::uuid))
         do update set metrics_hash = excluded.metrics_hash, summary = excluded.summary, ai_model = excluded.ai_model, created_at = now()`,
        [a.familyId, `${month}-01`, q.childId ?? null, hash, JSON.stringify(out.summary), out.model],
      ),
    );
    return { summary: { ...out.summary, model: out.model, createdAt: new Date().toISOString() } };
  });
}
