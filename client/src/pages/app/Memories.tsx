import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Lock, Trash2 } from "lucide-react";
import { ACTIVITY_TYPE_EMOJI, FEELING_EMOJI, FEELING_LABELS, TEXT_STATUS_LABELS, type Feeling, type TextStatus } from "@shared/constants";
import { hasFeature } from "@shared/levels";
import { api } from "../../lib/api";
import { useMe, useTitle } from "../../lib/hooks";
import type { Memory, RunListItem } from "../../lib/types";
import { date, relative } from "../../lib/format";
import { Button, Card, Dialog, EmptyState, ErrorState, LinkButton, PageHeader, Pill, Spinner, cx } from "../../components/ui";

const useMemories = (view: "stories" | "archive" | "all", enabled = true) =>
  useQuery({ queryKey: ["memories", view], queryFn: async () => (await api.get<{ memories: Memory[] }>(`/api/memories?view=${view}`)).memories, enabled });

function useUnlocked() {
  const me = useMe();
  const p = me.data?.progress;
  return { stories: p ? hasFeature(p.points, p.completed, "stories") : false, archive: p ? hasFeature(p.points, p.completed, "archive") : false, me };
}

/** 24-hour stories, shown like short ephemeral stories (unlocked at «جذور المودة»). */
export function StoriesBar() {
  const { stories, me } = useUnlocked();
  const q = useMemories("stories", stories && me.data?.settings?.storiesEnabled !== false);
  const [index, setIndex] = useState<number | null>(null);
  if (!stories || !q.data?.length) return null;
  return (
    <section aria-labelledby="stories-h">
      <h2 id="stories-h" className="mb-3 text-xl font-extrabold">
        قصص اليوم <span className="text-sm font-normal text-muted-foreground">· تظهر لأسرتكم ٢٤ ساعة</span>
      </h2>
      <ul className="flex gap-3 overflow-x-auto pb-2">
        {q.data.map((m, i) => (
          <li key={m.id}>
            <button onClick={() => setIndex(i)} className="flex w-20 flex-col items-center gap-1 text-center" aria-label={`عرض قصة ${m.activityTitle}`}>
              <span className="flex h-18 w-18 items-center justify-center rounded-full bg-linear-to-tr from-sun via-primary to-secondary p-[3px]">
                <span className="flex h-full w-full items-center justify-center overflow-hidden rounded-full bg-white text-2xl">
                  {m.hasPhoto ? <img src={`/api/memories/${m.id}/photo`} alt="" className="h-full w-full object-cover" /> : <span aria-hidden>{ACTIVITY_TYPE_EMOJI[m.activityType]}</span>}
                </span>
              </span>
              <span className="line-clamp-1 text-xs font-bold">{m.activityTitle}</span>
            </button>
          </li>
        ))}
      </ul>
      <StoryViewer items={q.data} index={index} onIndex={setIndex} />
    </section>
  );
}

function StoryViewer({ items, index, onIndex }: { items: Memory[]; index: number | null; onIndex: (i: number | null) => void }) {
  const qc = useQueryClient();
  const archive = useMutation({
    mutationFn: (m: Memory) => api.patch(`/api/memories/${m.id}`, { archived: !m.archived }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["memories"] }),
  });
  const m = index != null ? items[index] : null;
  return (
    <Dialog open={m != null} onClose={() => onIndex(null)} title={m?.activityTitle ?? ""} wide>
      {m && (
        <div className="flex flex-col gap-3">
          <div className="flex gap-1" aria-hidden>
            {items.map((_, i) => (
              <span key={i} className={cx("h-1 flex-1 rounded-full", i <= index! ? "bg-primary-strong" : "bg-muted")} />
            ))}
          </div>
          {m.hasPhoto ? (
            <img src={`/api/memories/${m.id}/photo`} alt={m.caption ?? "صورة الذكرى"} className="max-h-[60vh] w-full rounded-xl object-contain" />
          ) : (
            <div className="flex h-56 items-center justify-center rounded-xl bg-linear-to-bl from-primary-soft to-sun-soft text-6xl" aria-hidden>
              {ACTIVITY_TYPE_EMOJI[m.activityType]}
            </div>
          )}
          {m.caption && <p className="text-lg leading-8">«{m.caption}»</p>}
          <p className="text-sm text-muted-foreground">
            {relative(m.createdAt)} {m.feeling && `· ${FEELING_EMOJI[m.feeling as Feeling]} ${FEELING_LABELS[m.feeling as Feeling]}`}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button variant={m.archived ? "outline" : "primary"} size="sm" onClick={() => archive.mutate(m)} loading={archive.isPending}>
              {m.archived ? "✓ محفوظة في الأرشيف" : "احفظوها في أرشيف الأسرة"}
            </Button>
            <div className="flex gap-1">
              <Button variant="ghost" size="sm" disabled={index === 0} onClick={() => onIndex(index! - 1)} aria-label="القصة السابقة">
                <ChevronRight className="h-5 w-5" aria-hidden />
              </Button>
              <Button variant="ghost" size="sm" disabled={index === items.length - 1} onClick={() => onIndex(index! + 1)} aria-label="القصة التالية">
                <ChevronLeft className="h-5 w-5" aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}

const TABS = [
  { id: "log", label: "سجل الأنشطة" },
  { id: "archive", label: "أرشيف الذكريات" },
] as const;

export default function Memories() {
  useTitle("سجل الأنشطة والذكريات");
  const [params, setParams] = useSearchParams();
  const tab = (params.get("tab") as "log" | "archive") ?? "log";
  const { archive: archiveUnlocked } = useUnlocked();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="سجل الأنشطة والذكريات"
        subtitle={
          <span className="flex items-center gap-1">
            <Lock className="h-4 w-4" aria-hidden /> كل ما هنا خاص بأسرتكم. لا يُنشر شيء تلقائيًا.
          </span>
        }
      />
      <StoriesBar />
      <div role="tablist" aria-label="عرض" className="flex gap-2 border-b border-border">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id })}
            className={cx("-mb-px border-b-2 px-4 py-2.5 font-bold", tab === t.id ? "border-primary-strong text-primary-ink" : "border-transparent text-muted-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">{tab === "log" ? <RunLog /> : archiveUnlocked ? <Archive /> : <ArchiveLocked />}</div>
    </div>
  );
}

function RunLog() {
  const q = useQuery({ queryKey: ["runs", "all"], queryFn: async () => (await api.get<{ runs: RunListItem[] }>("/api/runs?limit=100")).runs });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length)
    return (
      <EmptyState title="لا توجد أنشطة بعد" action={<LinkButton to="/app/activity">ابدؤوا أول نشاط</LinkButton>}>
        كل نشاط تبدؤونه يظهر هنا مع حالته وذكرياته.
      </EmptyState>
    );
  return (
    <ul className="flex flex-col gap-3">
      {q.data.map((r) => (
        <Card as="li" key={r.id} className="p-4">
          <Link to={`/app/runs/${r.id}`} className="flex items-center gap-4 hover:text-primary-ink">
            {r.hasPhoto && r.memoryId ? (
              <img src={`/api/memories/${r.memoryId}/photo`} alt="" className="h-16 w-16 rounded-xl object-cover" loading="lazy" />
            ) : (
              <span className="flex h-16 w-16 items-center justify-center rounded-xl bg-muted text-2xl" aria-hidden>
                {ACTIVITY_TYPE_EMOJI[r.activityType]}
              </span>
            )}
            <span className="flex-1">
              <span className="block font-bold">{r.activityTitle}</span>
              <span className="text-sm text-muted-foreground">
                {r.status === "completed" ? date(r.completedAt!) : r.status === "in_progress" ? `بدأ ${relative(r.startedAt)}` : "ملغى"}
                {r.children.length > 0 && ` · ${r.children.join("، ")}`}
              </span>
              {r.caption && <span className="mt-1 block line-clamp-1 text-sm">«{r.caption}»</span>}
            </span>
            <span className="flex flex-col items-end gap-1">
              {r.status === "in_progress" && <Pill tone="sun">قيد التنفيذ</Pill>}
              {r.status === "completed" && <Pill tone="primary">مكتمل</Pill>}
              {r.status === "cancelled" && <Pill>ملغى</Pill>}
              {r.feeling && <span aria-label={FEELING_LABELS[r.feeling as Feeling]}>{FEELING_EMOJI[r.feeling as Feeling]}</span>}
              {r.postStatus && <Pill tone="blue">🌍 {TEXT_STATUS_LABELS[r.postStatus as TextStatus]}</Pill>}
            </span>
          </Link>
        </Card>
      ))}
    </ul>
  );
}

function Archive() {
  const q = useMemories("archive");
  const qc = useQueryClient();
  const [index, setIndex] = useState<number | null>(null);
  const del = useMutation({ mutationFn: (id: string) => api.del(`/api/memories/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["memories"] }) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length)
    return <EmptyState emoji="🗂️" title="الأرشيف فارغ">احفظوا الذكريات التي تحبونها في أرشيف الأسرة من صفحة النشاط أو من القصص.</EmptyState>;
  return (
    <>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {q.data.map((m, i) => (
          <li key={m.id} className="card overflow-hidden">
            <button className="block w-full text-start" onClick={() => setIndex(i)} aria-label={`عرض ذكرى ${m.activityTitle}`}>
              {m.hasPhoto ? (
                <img src={`/api/memories/${m.id}/photo`} alt="" className="aspect-square w-full object-cover" loading="lazy" />
              ) : (
                <span className="flex aspect-square w-full items-center justify-center bg-linear-to-bl from-primary-soft to-sun-soft text-5xl" aria-hidden>
                  {ACTIVITY_TYPE_EMOJI[m.activityType]}
                </span>
              )}
              <span className="block p-3">
                <span className="block line-clamp-1 font-bold">{m.activityTitle}</span>
                <span className="text-xs text-muted-foreground">{date(m.createdAt)}</span>
              </span>
            </button>
            <div className="px-3 pb-3">
              <Button variant="ghost" size="sm" onClick={() => confirm("حذف هذه الذكرى وصورتها نهائيًا؟ يبقى سجل النشاط والنقاط.") && del.mutate(m.id)} aria-label={`حذف ذكرى ${m.activityTitle}`}>
                <Trash2 className="h-4 w-4" aria-hidden /> حذف
              </Button>
            </div>
          </li>
        ))}
      </ul>
      <StoryViewer items={q.data} index={index} onIndex={setIndex} />
    </>
  );
}

function ArchiveLocked() {
  const { me } = useUnlocked();
  return (
    <EmptyState emoji="🌿" title="يُفتح الأرشيف في مستوى «جذور المودة»" action={<LinkButton to="/app/levels" variant="outline">المستويات والشارات</LinkButton>}>
      {me.data?.progress ? `بقي ${me.data.progress.remaining} نقطة. ` : ""}ذكرياتكم محفوظة في سجل الأنشطة حتى ذلك الحين.
    </EmptyState>
  );
}
