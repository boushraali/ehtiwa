import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, NotebookPen, Sparkles } from "lucide-react";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_EMOJI, ACTIVITY_TYPE_LABELS, LOCATIONS, LOCATION_LABELS, type ActivityType, type Location } from "@shared/constants";
import { api, ApiError } from "../../lib/api";
import { useTitle } from "../../lib/hooks";
import type { Activity } from "../../lib/types";
import { ActivityCard } from "../../components/Activity";
import { Alert, Button, Card, ChipGroup, Field, LinkButton, PageHeader, Spinner, fieldError } from "../../components/ui";

/** «أنفّذ نشاطًا» — choose a ready activity or enter one the family wants to do. */
export default function NewActivity() {
  useTitle("نشاط جديد");
  const [params, setParams] = useSearchParams();
  const mode = params.get("mode") ?? "choose";
  const saved = useQuery({ queryKey: ["saved"], queryFn: async () => (await api.get<{ activities: Activity[] }>("/api/activities/saved")).activities, enabled: mode === "ready" });
  const featured = useQuery({
    queryKey: ["library", {}],
    queryFn: async () => (await api.get<{ activities: Activity[] }>("/api/activities/library")).activities,
    enabled: mode === "ready",
  });

  if (mode === "choose")
    return (
      <div>
        <PageHeader title="هل لديكم نشاط جاهز أم تريدون أن يقترح لكم احتواء نشاطًا؟" />
        <div className="grid gap-4 md:grid-cols-2">
          <button onClick={() => setParams({ mode: "ready" })} className="card flex flex-col items-start gap-3 p-6 text-start transition hover:-translate-y-0.5">
            <NotebookPen className="h-8 w-8 text-teal-ink" aria-hidden />
            <span className="text-xl font-extrabold">📝 أنفّذ نشاطًا</span>
            <span className="text-muted-foreground">اختاروا نشاطًا من المكتبة أو من محفوظاتكم، أو أضيفوا نشاطًا نفذتموه أو تريدون تنفيذه.</span>
          </button>
          <Link to="/app/generate" className="card flex flex-col items-start gap-3 p-6 transition hover:-translate-y-0.5">
            <Sparkles className="h-8 w-8 text-secondary-ink" aria-hidden />
            <span className="text-xl font-extrabold">✨ ولّد نشاطًا</span>
            <span className="text-muted-foreground">أجيبوا عن أسئلة قصيرة واختاروا نوع النشاط، ونقترح فكرة مناسبة.</span>
          </Link>
        </div>
      </div>
    );

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="أنفّذ نشاطًا" subtitle="اختاروا نشاطًا ثم اضغطوا «ابدأ النشاط». بعد الانتهاء نسألكم أسئلة قصيرة اختيارية لتوثيق اللحظة." actions={<LinkButton to="/app/library" variant="outline"><BookOpen className="h-4 w-4" aria-hidden /> المكتبة كاملة</LinkButton>} />
      <CustomActivityForm />
      {saved.data && saved.data.length > 0 && (
        <section aria-labelledby="saved">
          <h2 id="saved" className="mb-3 text-xl font-extrabold">
            محفوظاتكم
          </h2>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {saved.data.slice(0, 6).map((a) => (
              <ActivityCard key={a.id} a={a} to={`/app/activities/${a.id}`} />
            ))}
          </ul>
        </section>
      )}
      <section aria-labelledby="ready">
        <h2 id="ready" className="mb-3 text-xl font-extrabold">
          الأنشطة الجاهزة
        </h2>
        {featured.isLoading ? (
          <Spinner />
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.data?.map((a) => (
              <ActivityCard key={a.id} a={a} to={`/app/activities/${a.id}`} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function CustomActivityForm() {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState<{ title: string; activityType: ActivityType; durationMinutes: number; location: Location; steps: string; materials: string }>({
    title: "",
    activityType: "art_home",
    durationMinutes: 20,
    location: "indoor",
    steps: "",
    materials: "",
  });
  const create = useMutation({
    mutationFn: () =>
      api.post<{ activity: Activity }>("/api/activities/custom", {
        title: f.title,
        activityType: f.activityType,
        durationMinutes: f.durationMinutes,
        location: f.location,
        steps: f.steps.split("\n").map((s) => s.trim()).filter(Boolean),
        materials: f.materials.split(/[،,\n]/).map((s) => s.trim()).filter(Boolean),
      }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["saved"] });
      nav(`/app/activities/${r.activity.id}`);
    },
  });
  if (!open)
    return (
      <Card className="flex flex-col items-start gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-lg font-extrabold">📝 أضيفوا نشاطكم</p>
          <p className="text-sm text-muted-foreground">نشاط تحبون تنفيذه أو نفذتموه، مثل «خبز الكعك معًا».</p>
        </div>
        <Button variant="outline" onClick={() => setOpen(true)}>
          إضافة نشاط
        </Button>
      </Card>
    );
  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <h2 className="text-lg font-extrabold">📝 أضيفوا نشاطكم</h2>
        {create.error && <Alert tone="error">{(create.error as ApiError).message}</Alert>}
        <Field label="اسم النشاط" error={fieldError(create.error, "title")}>
          {(p) => <input {...p} className="field-input" placeholder="مثال: خبز الكعك معًا" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />}
        </Field>
        <ChipGroup legend="نوع النشاط" options={ACTIVITY_TYPES.map((t) => ({ value: t, label: `${ACTIVITY_TYPE_EMOJI[t]} ${ACTIVITY_TYPE_LABELS[t]}` }))} value={f.activityType} onChange={(v) => setF({ ...f, activityType: v as ActivityType })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <ChipGroup legend="المدة" options={[10, 20, 30, 45, 60].map((m) => ({ value: m, label: `${m} د` }))} value={f.durationMinutes} onChange={(v) => setF({ ...f, durationMinutes: v as number })} />
          <ChipGroup legend="المكان" options={LOCATIONS.filter((l) => l !== "either").map((l) => ({ value: l, label: LOCATION_LABELS[l] }))} value={f.location} onChange={(v) => setF({ ...f, location: v as Location })} />
        </div>
        <Field label="الأدوات" optional hint="افصلوا بينها بفاصلة.">
          {(p) => <input {...p} className="field-input" value={f.materials} onChange={(e) => setF({ ...f, materials: e.target.value })} placeholder="دقيق، بيض، قوالب" />}
        </Field>
        <Field label="الخطوات" hint="كل خطوة في سطر." error={fieldError(create.error, "steps")}>
          {(p) => <textarea {...p} rows={5} className="field-input" value={f.steps} onChange={(e) => setF({ ...f, steps: e.target.value })} />}
        </Field>
        <div className="flex gap-2">
          <Button type="submit" loading={create.isPending}>
            حفظ ومتابعة
          </Button>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            إلغاء
          </Button>
        </div>
      </form>
    </Card>
  );
}
