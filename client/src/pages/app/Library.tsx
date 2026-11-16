import { useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bookmark, BookmarkCheck, Trash2 } from "lucide-react";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABELS, LOCATIONS, LOCATION_LABELS, type ActivityType, type Location } from "@shared/constants";
import { api, qs, ApiError } from "../../lib/api";
import { useChildren, useTitle } from "../../lib/hooks";
import type { Activity } from "../../lib/types";
import { ActivityCard, ActivityView } from "../../components/Activity";
import { StartRunButton } from "../../components/StartRun";
import { Alert, Button, EmptyState, ErrorState, PageHeader, Spinner } from "../../components/ui";

export default function Library() {
  useTitle("مكتبة الأنشطة");
  const [f, setF] = useState<{ type?: ActivityType; age?: number; location?: Location; maxDuration?: number; q?: string }>({});
  const lib = useQuery({ queryKey: ["library", f], queryFn: async () => (await api.get<{ activities: Activity[] }>(`/api/activities/library${qs(f)}`)).activities });
  const saved = useQuery({ queryKey: ["saved"], queryFn: async () => (await api.get<{ activities: Activity[] }>("/api/activities/saved")).activities });

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="مكتبة الأنشطة" subtitle="أنشطة جاهزة بخطوات واضحة وأدوات بسيطة وتنبيهات سلامة. اختاروا ما يناسب يومكم." />

      <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5" role="search" aria-label="تصفية الأنشطة" onSubmit={(e) => e.preventDefault()}>
        <label className="flex flex-col gap-1 text-sm font-bold">
          بحث
          <input className="field-input" placeholder="اسم أو اهتمام…" value={f.q ?? ""} onChange={(e) => setF({ ...f, q: e.target.value || undefined })} />
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          نوع النشاط
          <select className="field-input" value={f.type ?? ""} onChange={(e) => setF({ ...f, type: (e.target.value || undefined) as ActivityType })}>
            <option value="">الكل</option>
            {ACTIVITY_TYPES.map((t) => (
              <option key={t} value={t}>
                {ACTIVITY_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          العمر
          <select className="field-input" value={f.age ?? ""} onChange={(e) => setF({ ...f, age: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">كل الأعمار</option>
            {Array.from({ length: 13 }, (_, i) => i + 2).map((a) => (
              <option key={a} value={a}>
                {a} سنوات
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          المكان
          <select className="field-input" value={f.location ?? ""} onChange={(e) => setF({ ...f, location: (e.target.value || undefined) as Location })}>
            <option value="">أي مكان</option>
            {LOCATIONS.filter((l) => l !== "either").map((l) => (
              <option key={l} value={l}>
                {LOCATION_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm font-bold">
          المدة القصوى
          <select className="field-input" value={f.maxDuration ?? ""} onChange={(e) => setF({ ...f, maxDuration: e.target.value ? Number(e.target.value) : undefined })}>
            <option value="">أي مدة</option>
            {[15, 20, 30, 45, 60].map((m) => (
              <option key={m} value={m}>
                حتى {m} دقيقة
              </option>
            ))}
          </select>
        </label>
      </form>

      <section aria-labelledby="lib-h" aria-live="polite">
        <h2 id="lib-h" className="sr-only">
          نتائج المكتبة
        </h2>
        {lib.isLoading ? (
          <Spinner />
        ) : lib.error ? (
          <ErrorState error={lib.error} onRetry={() => lib.refetch()} />
        ) : !lib.data?.length ? (
          <EmptyState emoji="🔍" title="لا توجد أنشطة بهذه التصفية" action={<Button variant="outline" onClick={() => setF({})}>مسح التصفية</Button>}>
            جرّبوا تصفية أوسع، أو اطلبوا نشاطًا مولّدًا يناسب اختياراتكم.
          </EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {lib.data.map((a) => (
              <ActivityCard key={a.id} a={a} to={`/app/activities/${a.id}`} />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="saved-h">
        <h2 id="saved-h" className="mb-3 text-xl font-extrabold">
          أنشطة محفوظة لأسرتكم
        </h2>
        {saved.isLoading ? (
          <Spinner />
        ) : !saved.data?.length ? (
          <p className="text-muted-foreground">لا توجد أنشطة محفوظة بعد. احفظوا الأنشطة المولّدة أو أضيفوا نشاطًا خاصًا بكم.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {saved.data.map((a) => (
              <ActivityCard key={a.id} a={a} to={`/app/activities/${a.id}`} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function ActivityDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const kids = useChildren();
  const q = useQuery({ queryKey: ["activity", id], queryFn: async () => (await api.get<{ activity: Activity }>(`/api/activities/${id}`)).activity });
  useTitle(q.data?.title ?? "النشاط");
  const save = useMutation({
    mutationFn: (saved: boolean) => api.post(`/api/activities/${id}/save`, { saved }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["activity", id] });
      qc.invalidateQueries({ queryKey: ["saved"] });
    },
  });
  const del = useMutation({
    mutationFn: () => api.del(`/api/activities/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["saved"] });
      nav("/app/library");
    },
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const a = q.data!;
  const own = a.source !== "library";
  return (
    <div className="flex flex-col gap-6">
      <div className="no-print flex flex-wrap items-center gap-2">
        <StartRunButton activityId={a.id} preselected={(a.content.childLabels ?? []).map((l) => l.childId).filter(Boolean) as string[]} />
        {own && (
          <Button variant="outline" size="lg" onClick={() => save.mutate(!a.saved)} loading={save.isPending}>
            {a.saved ? <BookmarkCheck className="h-5 w-5" aria-hidden /> : <Bookmark className="h-5 w-5" aria-hidden />}
            {a.saved ? "محفوظ" : "حفظ النشاط"}
          </Button>
        )}
        {own && (
          <Button variant="ghost" size="lg" onClick={() => confirm("حذف هذا النشاط من أنشطتكم؟") && del.mutate()} loading={del.isPending}>
            <Trash2 className="h-5 w-5" aria-hidden /> حذف
          </Button>
        )}
      </div>
      {(save.error || del.error) && <Alert tone="error">{((save.error || del.error) as ApiError).message}</Alert>}
      <ActivityView activity={a} kids={kids.data} />
    </div>
  );
}
