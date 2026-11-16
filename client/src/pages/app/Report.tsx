import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import {
  ACTIVITY_TYPE_EMOJI,
  ACTIVITY_TYPE_LABELS,
  ENGAGEMENT,
  ENGAGEMENT_LABELS,
  FEELINGS,
  FEELING_EMOJI,
  FEELING_LABELS,
  PARTICIPATION,
  PARTICIPATION_LABELS,
  type ActivityType,
} from "@shared/constants";
import { api, qs, ApiError } from "../../lib/api";
import { useChildren, useStatus, useTitle } from "../../lib/hooks";
import { monthLabel, num } from "../../lib/format";
import { LevelBadge } from "../../components/LevelBadge";
import { Alert, Button, Card, EmptyState, ErrorState, LinkButton, PageHeader, Spinner } from "../../components/ui";

interface Metrics {
  month: string;
  activities: number;
  minutesApprox: number;
  minutesAnswered: number;
  surveysAnswered: number;
  typeCounts: Partial<Record<ActivityType, number>>;
  distinctTypes: number;
  feelings: Record<string, number>;
  engagement: Record<string, number>;
  participation: Record<string, number>;
  fullParticipation: number;
  pointsEarned: number;
}
interface ReportResp {
  report: { current: Metrics; previous: Metrics; comparable: boolean; totals: { points: number; completed: number; level: { id: string; name: string; emoji: string } } };
  summary: { overview: string; highlights: string[]; suggestions: string[]; model: string; createdAt: string } | null;
}

const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
const shift = (m: string, delta: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(y, mo - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

export default function Report() {
  useTitle("ملخص وقتنا معًا");
  const [month, setMonth] = useState(thisMonth());
  const [childId, setChildId] = useState<string>("");
  const kids = useChildren();
  const status = useStatus();
  const qc = useQueryClient();
  const key = ["report", month, childId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<ReportResp>(`/api/reports/monthly${qs({ month, childId })}`) });
  const summarize = useMutation({
    mutationFn: () => api.post<{ summary: ReportResp["summary"] }>("/api/reports/monthly/summary", { month, childId: childId || undefined }),
    onSuccess: (r) => qc.setQueryData<ReportResp>(key, (old) => (old ? { ...old, summary: r.summary } : old)),
  });
  const atCurrent = month >= thisMonth();

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="ملخص وقتنا معًا" subtitle="أثر لحظاتكم كما سجّلتموها: عدد الأنشطة، والوقت الذي اخترتم تسجيله، ومشاعر الطفل وتفاعله بعد النشاط." />

      <div className="card flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" onClick={() => setMonth(shift(month, -1))} aria-label="الشهر السابق">
            <ChevronRight className="h-5 w-5" aria-hidden />
          </Button>
          <p className="min-w-36 text-center text-lg font-extrabold" aria-live="polite">
            {monthLabel(month)}
          </p>
          <Button variant="ghost" size="sm" onClick={() => setMonth(shift(month, 1))} disabled={atCurrent} aria-label="الشهر التالي">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </Button>
        </div>
        {!!kids.data?.length && (
          <label className="flex items-center gap-2 text-sm font-bold">
            الطفل
            <select className="field-input w-auto" value={childId} onChange={(e) => setChildId(e.target.value)}>
              <option value="">كل الأسرة</option>
              {kids.data.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.avatar} {k.nickname}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : q.data!.report.current.activities === 0 ? (
        <EmptyState emoji="📅" title="لا أنشطة مكتملة في هذا الشهر" action={<LinkButton to="/app/activity">ابدؤوا نشاطًا</LinkButton>}>
          يظهر الملخص بعد إكمال نشاط واحد على الأقل.
        </EmptyState>
      ) : (
        <ReportBody data={q.data!} />
      )}

      {q.data && q.data.report.current.activities > 0 && (
        <Card className="flex flex-col gap-4 p-5">
          <h2 className="flex items-center gap-2 text-xl font-extrabold">
            <Sparkles className="h-5 w-5 text-secondary-ink" aria-hidden /> قراءة الشهر واقتراحات الشهر القادم
          </h2>
          {q.data.summary ? (
            <div className="flex flex-col gap-3">
              <p className="leading-8">{q.data.summary.overview}</p>
              {q.data.summary.highlights.length > 0 && (
                <ul className="list-inside list-disc leading-8">
                  {q.data.summary.highlights.map((h, i) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              )}
              {q.data.summary.suggestions.length > 0 && (
                <div>
                  <p className="font-bold">💡 أفكار للشهر القادم</p>
                  <ul className="list-inside list-disc leading-8">
                    {q.data.summary.suggestions.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}
              <p className="text-xs text-muted-foreground">صاغ هذا النص نموذج ذكاء اصطناعي ({q.data.summary.model}) من الأرقام أعلاه فقط، دون أسماء أو صور أو بيانات تعريفية.</p>
            </div>
          ) : status.data && !status.data.ai.reportSummaries ? (
            <Alert tone="info">كتابة الملخص بالذكاء الاصطناعي غير مفعّلة على هذا الخادم. الأرقام أعلاه محسوبة مباشرة من إجاباتكم.</Alert>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <p className="text-muted-foreground">نرسل للنموذج أرقام الشهر فقط (مجهولة الهوية) ليكتب شرحًا بسيطًا واقتراحات.</p>
              <Button variant="secondary" onClick={() => summarize.mutate()} loading={summarize.isPending}>
                اكتب لنا ملخصًا
              </Button>
              {summarize.error && <Alert tone="error">{(summarize.error as ApiError).message}</Alert>}
            </div>
          )}
        </Card>
      )}

      <p className="rounded-xl bg-muted p-4 text-sm leading-7 text-muted-foreground">
        هذا الملخص وصفي ويعتمد على إجابات ولي الأمر الاختيارية بعد كل نشاط. لا يمثل تشخيصًا نفسيًا ولا قياسًا مباشرًا للعلاقة الأسرية. الدقائق تقريبية ومحسوبة من فئات المدة المختارة.
      </p>
    </div>
  );
}

function ReportBody({ data }: { data: ReportResp }) {
  const { current: c, previous: p, comparable, totals } = data.report;
  const typeRows = Object.entries(c.typeCounts)
    .sort((a, b) => b[1]! - a[1]!)
    .map(([k, v]) => ({ label: `${ACTIVITY_TYPE_EMOJI[k as ActivityType]} ${ACTIVITY_TYPE_LABELS[k as ActivityType]}`, value: v! }));
  const rows = (keys: readonly string[], counts: Record<string, number>, labels: Record<string, string>, emoji?: Record<string, string>) =>
    keys.map((k) => ({ label: `${emoji?.[k] ?? ""} ${labels[k]}`.trim(), value: counts[k] ?? 0 })).filter((r) => r.value > 0);

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="أنشطة معًا" value={c.activities} prev={comparable ? p.activities : null} />
        <StatTile label="دقيقة مسجّلة تقريبًا" value={c.minutesApprox} prev={comparable ? p.minutesApprox : null} note={c.minutesAnswered < c.activities ? `من ${num(c.minutesAnswered)} نشاط أُجيب عن مدته` : undefined} />
        <StatTile label="أنواع مختلفة جرّبتموها" value={c.distinctTypes} prev={comparable ? p.distinctTypes : null} />
        <Card className="flex items-center gap-3 p-4">
          <LevelBadge levelId={totals.level.id} size={52} />
          <div>
            <p className="text-sm text-muted-foreground">مستوى الأسرة</p>
            <p className="font-extrabold">{totals.level.name}</p>
            <p className="text-sm text-muted-foreground">
              {num(totals.points)} نقطة · +{num(c.pointsEarned)} هذا الشهر
            </p>
          </div>
        </Card>
      </div>
      {!comparable && <p className="-mt-3 text-sm text-muted-foreground">لا تظهر المقارنة بالشهر السابق إلا عند توفر نشاطين على الأقل فيه.</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <BarList title="أنواع الأنشطة" rows={typeRows} total={c.activities} />
        <BarList
          title="شعور الطفل بعد النشاط"
          rows={rows(FEELINGS, c.feelings, FEELING_LABELS, FEELING_EMOJI)}
          total={c.activities}
          empty="لم تُسجّل إجابات عن الشعور هذا الشهر."
        />
        <BarList title="تفاعل الطفل" rows={rows(ENGAGEMENT, c.engagement, ENGAGEMENT_LABELS)} total={c.activities} empty="لم تُسجّل إجابات عن التفاعل هذا الشهر." />
        <BarList title="المشاركة خلال النشاط" rows={rows(PARTICIPATION, c.participation, PARTICIPATION_LABELS)} total={c.activities} empty="لم تُسجّل إجابات عن المشاركة هذا الشهر." />
      </div>
    </>
  );
}

function StatTile({ label, value, prev, note }: { label: string; value: number; prev: number | null; note?: string }) {
  const diff = prev == null ? null : value - prev;
  return (
    <Card className="p-4">
      <p className="text-3xl font-extrabold">{num(value)}</p>
      <p className="text-sm text-muted-foreground">{label}</p>
      {diff != null && (
        <p className="mt-1 text-sm font-bold text-foreground">
          {diff > 0 ? `▲ ${num(diff)} عن الشهر السابق` : diff < 0 ? `▼ ${num(-diff)} عن الشهر السابق` : "مثل الشهر السابق"}
        </p>
      )}
      {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
    </Card>
  );
}

/** Single-series horizontal bars: one hue, value printed as text (the list doubles as the table view). */
function BarList({ title, rows, total, empty }: { title: string; rows: { label: string; value: number }[]; total: number; empty?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Card className="p-5">
      <h3 className="mb-3 text-lg font-extrabold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty ?? "لا بيانات."}</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map((r) => (
            <li key={r.label} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-3 text-sm" title={`${r.label}: ${num(r.value)} من ${num(total)} نشاط`}>
              <span className="truncate">{r.label}</span>
              <span className="h-2.5 rounded-full bg-muted" aria-hidden>
                <span className="block h-full rounded-full bg-primary-strong" style={{ width: `${(r.value / max) * 100}%` }} />
              </span>
              <span className="font-bold tabular-nums">
                {num(r.value)} <span className="sr-only">من {num(total)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
