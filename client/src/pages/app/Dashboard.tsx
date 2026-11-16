import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { NotebookPen, Sparkles, PlayCircle, Plus } from "lucide-react";
import { ACTIVITY_TYPE_EMOJI, FEELING_EMOJI, type Feeling } from "@shared/constants";
import { api } from "../../lib/api";
import { useChildren, useMe, useTitle } from "../../lib/hooks";
import type { RunListItem } from "../../lib/types";
import { relative, years } from "../../lib/format";
import { ProgressCard } from "../../components/LevelBadge";
import { Card, EmptyState, ErrorState, LinkButton, PageHeader, Spinner } from "../../components/ui";
import { StoriesBar } from "./Memories";

export default function Dashboard() {
  useTitle("لوحة الأسرة");
  const me = useMe();
  const kids = useChildren();
  const runs = useQuery({ queryKey: ["runs", "recent"], queryFn: async () => (await api.get<{ runs: RunListItem[] }>("/api/runs?limit=6")).runs });

  if (me.isLoading) return <Spinner />;
  if (me.error) return <ErrorState error={me.error} onRetry={() => me.refetch()} />;
  const m = me.data!;
  const inProgress = runs.data?.filter((r) => r.status === "in_progress") ?? [];
  const recent = runs.data?.filter((r) => r.status === "completed") ?? [];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={`${m.family?.avatar} ${m.family?.pseudonym}`} title={`أهلًا ${m.user?.displayName} 👋`} subtitle="ماذا تحبون أن تفعلوا معًا اليوم؟" />

      <div className="grid gap-4 md:grid-cols-2">
        <Link to="/app/activity?mode=ready" className="card group flex items-center gap-4 p-6 transition hover:-translate-y-0.5 hover:border-teal">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-soft text-teal-ink">
            <NotebookPen className="h-7 w-7" aria-hidden />
          </span>
          <span>
            <span className="block text-xl font-extrabold">أنفّذ نشاطًا</span>
            <span className="text-sm text-muted-foreground">نشاط جاهز من المكتبة أو نشاط تضيفونه بأنفسكم</span>
          </span>
        </Link>
        <Link to="/app/generate" className="card group flex items-center gap-4 p-6 transition hover:-translate-y-0.5 hover:border-secondary">
          <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary-soft text-secondary-ink">
            <Sparkles className="h-7 w-7" aria-hidden />
          </span>
          <span>
            <span className="block text-xl font-extrabold">ولّد نشاطًا</span>
            <span className="text-sm text-muted-foreground">أسئلة قصيرة، ثم فكرة مناسبة ليومكم</span>
          </span>
        </Link>
      </div>

      {inProgress.length > 0 && (
        <section aria-labelledby="ongoing">
          <h2 id="ongoing" className="mb-3 text-xl font-extrabold">
            أنشطة قيد التنفيذ
          </h2>
          <ul className="grid gap-3 md:grid-cols-2">
            {inProgress.map((r) => (
              <Card as="li" key={r.id} className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="font-bold">
                    {ACTIVITY_TYPE_EMOJI[r.activityType]} {r.activityTitle}
                  </p>
                  <p className="text-sm text-muted-foreground">بدأ {relative(r.startedAt)}</p>
                </div>
                <LinkButton to={`/app/runs/${r.id}`} size="sm">
                  <PlayCircle className="h-4 w-4" aria-hidden /> متابعة
                </LinkButton>
              </Card>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="flex flex-col gap-6">
          <StoriesBar />
          <section aria-labelledby="recent">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="recent" className="text-xl font-extrabold">
                آخر الأنشطة
              </h2>
              <Link to="/app/memories" className="text-sm font-bold text-primary-ink hover:underline">
                سجل الأنشطة والذكريات
              </Link>
            </div>
            {runs.isLoading ? (
              <Spinner />
            ) : runs.error ? (
              <ErrorState error={runs.error} onRetry={() => runs.refetch()} />
            ) : recent.length === 0 ? (
              <EmptyState title="لا أنشطة مكتملة بعد" action={<LinkButton to="/app/generate">اقترحوا لي أول نشاط</LinkButton>}>
                أكملوا أول نشاط لتكسبوا ١٠ نقاط وتبدأ ذكريات أسرتكم هنا.
              </EmptyState>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {recent.map((r) => (
                  <Card as="li" key={r.id} className="p-4">
                    <Link to={`/app/runs/${r.id}`} className="flex items-start gap-3 hover:text-primary-ink">
                      <span className="text-2xl" aria-hidden>
                        {ACTIVITY_TYPE_EMOJI[r.activityType]}
                      </span>
                      <span>
                        <span className="block font-bold">{r.activityTitle}</span>
                        <span className="text-sm text-muted-foreground">
                          {relative(r.completedAt!)} {r.feeling && <span aria-hidden>· {FEELING_EMOJI[r.feeling as Feeling]}</span>}
                        </span>
                      </span>
                    </Link>
                  </Card>
                ))}
              </ul>
            )}
          </section>
        </div>

        <aside className="flex flex-col gap-6">
          {m.progress && (
            <Card className="p-5">
              <ProgressCard progress={m.progress} compact />
              <Link to="/app/levels" className="mt-3 inline-block text-sm font-bold text-primary-ink hover:underline">
                المستويات والشارات
              </Link>
            </Card>
          )}
          <Card className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-extrabold">أطفالنا</h2>
              <Link to="/app/children" className="flex items-center gap-1 text-sm font-bold text-primary-ink hover:underline">
                <Plus className="h-4 w-4" aria-hidden /> إدارة
              </Link>
            </div>
            {kids.data?.length ? (
              <ul className="flex flex-col gap-2">
                {kids.data.map((k) => (
                  <li key={k.id} className="flex items-center gap-2">
                    <span className="text-2xl" aria-hidden>
                      {k.avatar}
                    </span>
                    <span className="font-bold">{k.nickname}</span>
                    <span className="text-sm text-muted-foreground">{years(k.age)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">
                أضيفوا ملف طفل لتحصلوا على اقتراحات تناسب عمره.{" "}
                <Link to="/app/children" className="font-bold text-primary-ink underline">
                  إضافة طفل
                </Link>
              </p>
            )}
          </Card>
        </aside>
      </div>
    </div>
  );
}
