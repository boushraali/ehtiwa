import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { useTitle } from "../../lib/hooks";
import type { Progress } from "../../lib/types";
import { date, num } from "../../lib/format";
import { ProgressCard } from "../../components/LevelBadge";
import { Card, ErrorState, PageHeader, Spinner } from "../../components/ui";
import { LevelsTrack } from "../public/sections";

export default function Levels() {
  useTitle("مستويات الأسرة والشارات");
  const q = useQuery({
    queryKey: ["levels"],
    queryFn: () => api.get<{ mine: (Progress & { history: { points: number; reason: string; createdAt: string; activityTitle: string | null }[] }) | null }>("/api/levels"),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const mine = q.data!.mine!;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="مستويات الأسرة والشارات" subtitle="تتقدم الأسرة بإكمال الأنشطة. النقاط لا تتأثر بالنشر العام أو الإعجابات أو التعليقات أو رفع الصور." />
      <Card className="p-5 md:p-6">
        <ProgressCard progress={mine} />
      </Card>
      <div className="-mx-4">
        <LevelsTrack currentId={mine.levelId} />
      </div>
      <section aria-labelledby="hist">
        <h2 id="hist" className="mb-3 text-xl font-extrabold">
          سجل النقاط
        </h2>
        {mine.history.length === 0 ? (
          <p className="text-muted-foreground">لا نقاط بعد. أكملوا أول نشاط لتكسبوا نقاطكم الأولى.</p>
        ) : (
          <Card className="divide-y divide-border">
            {mine.history.map((h, i) => (
              <div key={i} className="flex items-center justify-between p-3">
                <span>
                  <span className="font-bold">{h.activityTitle ?? "نشاط مكتمل"}</span>
                  <span className="block text-xs text-muted-foreground">{date(h.createdAt)}</span>
                </span>
                <span className="font-extrabold text-primary-ink">+{num(h.points)}</span>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}
