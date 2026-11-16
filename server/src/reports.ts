import { createHash } from "node:crypto";
import { z } from "zod";
import type { DbClient } from "./db";
import {
  ACTIVITY_TYPE_LABELS,
  ENGAGEMENT,
  ENGAGEMENT_LABELS,
  FEELINGS,
  FEELING_LABELS,
  PARTICIPATION,
  PARTICIPATION_LABELS,
  SURVEY_DURATION_MINUTES,
  type ActivityType,
  type SurveyDuration,
} from "../../shared/constants";
import { levelFor } from "../../shared/levels";
import { getLlm } from "./ai/provider";

export const REPORT_TZ = "Asia/Riyadh";

export interface MonthMetrics {
  month: string; // YYYY-MM
  activities: number;
  minutesApprox: number;
  minutesAnswered: number; // how many runs had a duration answer
  surveysAnswered: number;
  typeCounts: Partial<Record<ActivityType, number>>;
  distinctTypes: number;
  feelings: Record<string, number>;
  engagement: Record<string, number>;
  participation: Record<string, number>;
  fullParticipation: number;
  pointsEarned: number;
}

export interface MonthlyReport {
  current: MonthMetrics;
  previous: MonthMetrics;
  /** Comparison is shown only when both months have enough data. */
  comparable: boolean;
  totals: { points: number; completed: number; level: { id: string; name: string; emoji: string; badge: string } };
}

export function parseMonth(m: string | undefined): string {
  if (m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m)) return m;
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: REPORT_TZ }));
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function previousMonth(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** All numbers are computed here, in code, from the family's own survey answers. */
export async function computeMonth(db: DbClient, month: string, childId: string | null): Promise<MonthMetrics> {
  const start = `${month}-01`;
  const rows = (
    await db.query(
      `select r.id, r.activity_type, s.duration, s.feeling, s.engagement, s.participation, p.points
         from activity_runs r
         left join survey_responses s on s.run_id = r.id
         left join points_ledger p on p.run_id = r.id
        where r.status = 'completed'
          and (r.completed_at at time zone '${REPORT_TZ}') >= $1::date
          and (r.completed_at at time zone '${REPORT_TZ}') < ($1::date + interval '1 month')
          and ($2::uuid is null or exists (select 1 from run_children rc where rc.run_id = r.id and rc.child_id = $2))`,
      [start, childId],
    )
  ).rows as { activity_type: ActivityType; duration: SurveyDuration | null; feeling: string | null; engagement: string | null; participation: string | null; points: number | null }[];

  const count = <K extends string>(keys: readonly K[], pick: (r: (typeof rows)[number]) => string | null) => {
    const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<string, number>;
    for (const r of rows) {
      const v = pick(r);
      if (v && v in out) out[v]++;
    }
    return out;
  };

  const typeCounts: Partial<Record<ActivityType, number>> = {};
  for (const r of rows) typeCounts[r.activity_type] = (typeCounts[r.activity_type] ?? 0) + 1;
  const withDuration = rows.filter((r) => r.duration);
  const participation = count(PARTICIPATION, (r) => r.participation);

  return {
    month,
    activities: rows.length,
    minutesApprox: withDuration.reduce((sum, r) => sum + SURVEY_DURATION_MINUTES[r.duration!], 0),
    minutesAnswered: withDuration.length,
    surveysAnswered: rows.filter((r) => r.duration || r.feeling || r.engagement || r.participation).length,
    typeCounts,
    distinctTypes: Object.keys(typeCounts).length,
    feelings: count(FEELINGS, (r) => r.feeling),
    engagement: count(ENGAGEMENT, (r) => r.engagement),
    participation,
    fullParticipation: participation.full ?? 0,
    pointsEarned: rows.reduce((s, r) => s + (r.points ?? 0), 0),
  };
}

export async function buildReport(db: DbClient, familyId: string, month: string, childId: string | null): Promise<MonthlyReport> {
  const current = await computeMonth(db, month, childId);
  const previous = await computeMonth(db, previousMonth(month), childId);
  const fam = (await db.query("select points_total, completed_total from families where id = $1", [familyId])).rows[0];
  const lvl = levelFor(fam.points_total, fam.completed_total).level;
  return {
    current,
    previous,
    comparable: current.activities >= 1 && previous.activities >= 2,
    totals: { points: fam.points_total, completed: fam.completed_total, level: { id: lvl.id, name: lvl.name, emoji: lvl.emoji, badge: lvl.badge } },
  };
}

// ───────────── AI wording (optional) ─────────────

export const ReportSummarySchema = z.object({
  overview: z.string(),
  highlights: z.array(z.string()),
  suggestions: z.array(z.string()),
});
export type ReportSummary = z.infer<typeof ReportSummarySchema>;

/** Anonymous, numbers-only payload — labels are generic Arabic words, no names. */
export function anonymousSummaryInput(r: MonthlyReport) {
  const label = (m: Record<string, number>, labels: Record<string, string>) =>
    Object.fromEntries(Object.entries(m).filter(([, v]) => v > 0).map(([k, v]) => [labels[k] ?? k, v]));
  const describe = (m: MonthMetrics) => ({
    activitiesCompleted: m.activities,
    minutesRecordedApprox: m.minutesApprox,
    surveysAnswered: m.surveysAnswered,
    activityTypes: label(m.typeCounts as Record<string, number>, ACTIVITY_TYPE_LABELS),
    distinctTypes: m.distinctTypes,
    childFeelingAfterActivity: label(m.feelings, FEELING_LABELS),
    childEngagement: label(m.engagement, ENGAGEMENT_LABELS),
    participation: label(m.participation, PARTICIPATION_LABELS),
  });
  return {
    thisMonth: describe(r.current),
    previousMonth: r.comparable ? describe(r.previous) : null,
    familyLevel: r.totals.level.name,
  };
}

export const metricsHash = (input: unknown) => createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32);

const REPORT_SYSTEM = `You write a short monthly summary for a parent using the Arabic family-activity app «احتواء».
You receive numbers already computed by the app from the parent's own optional survey answers. Rules:
- Write in warm, simple Modern Standard Arabic for Saudi families.
- Use ONLY the numbers given. Never compute new statistics, percentages, or averages, and never invent values.
- If a field is missing or zero, do not guess; at most say there were few answers.
- This is descriptive, based on the parent's answers. Never diagnose, never assess the child's psychology or development, never judge the quality of the family relationship, and never promise outcomes.
- overview: 2–3 sentences. highlights: 2–3 short points grounded in the numbers. suggestions: 2–3 concrete, screen-free activity ideas for next month that add variety (e.g. activity types not tried yet).
- If previousMonth is present, you may mention the direction of change in words (more/fewer) without new numbers.`;

export async function writeSummary(report: MonthlyReport): Promise<{ summary: ReportSummary; model: string } | null> {
  const llm = getLlm();
  if (!llm) return null;
  const input = anonymousSummaryInput(report);
  const { output: summary, model } = await llm.generateStructured({
    system: REPORT_SYSTEM,
    user: JSON.stringify(input, null, 2),
    schema: ReportSummarySchema,
    maxTokens: 4000,
  });
  return { summary, model };
}
