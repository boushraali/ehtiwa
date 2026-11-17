import { useEffect, useRef, useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { BookOpen, Bookmark, BookmarkCheck, Pencil, RefreshCw, Sparkles } from "lucide-react";
import {
  ACTIVITY_TYPES,
  ACTIVITY_TYPE_EMOJI,
  ACTIVITY_TYPE_LABELS,
  AGE_MAX,
  AGE_MIN,
  COMMON_MATERIALS,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  INTERESTS,
  LOCATIONS,
  LOCATION_LABELS,
  TIME_LABELS,
  TIME_OPTIONS,
  type ActivityType,
  type Difficulty,
  type Location,
} from "@shared/constants";
import { api, qs, ApiError } from "../../lib/api";
import { useChildren, useStatus, useTitle } from "../../lib/hooks";
import type { Activity } from "../../lib/types";
import { years } from "../../lib/format";
import { ActivityView } from "../../components/Activity";
import { StartRunButton } from "../../components/StartRun";
import { Alert, Button, Card, ChipGroup, Field, LinkButton, PageHeader } from "../../components/ui";

interface Answers {
  childIds: string[];
  allChildren: boolean;
  ages: number[];
  interests: string[];
  activityType: ActivityType | null;
  difficulty: Difficulty;
  durationMinutes: number;
  location: Location;
  materials: string[];
  mood: string;
  mode: "general" | "reference";
}
const DEFAULTS: Answers = { childIds: [], allChildren: false, ages: [], interests: [], activityType: null, difficulty: "easy", durationMinutes: 20, location: "indoor", materials: [], mood: "", mode: "general" };
const STORE = "ehtiwa.generate.answers";

function loadAnswers(): Answers {
  try {
    const raw = sessionStorage.getItem(STORE);
    return raw ? { ...DEFAULTS, ...JSON.parse(raw) } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

export default function Generate() {
  useTitle("ولّد نشاطًا");
  const kids = useChildren();
  const status = useStatus();
  const qc = useQueryClient();
  const [a, setA] = useState<Answers>(loadAnswers);
  const refBooks = status.data?.references.books ?? [];
  const refAvailable = (status.data?.references.readyBooks ?? 0) > 0;
  // A saved «reference» choice is ignored if no book is ready any more.
  const refMode = a.mode === "reference" && refAvailable;
  const [result, setResult] = useState<Activity | null>(null);
  const [fallback, setFallback] = useState<Activity | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [custom, setCustom] = useState({ interest: "", material: "" });
  const resultRef = useRef<HTMLDivElement>(null);

  // Keep answers if the request fails or the parent navigates away and back.
  useEffect(() => {
    try {
      sessionStorage.setItem(STORE, JSON.stringify(a));
    } catch {
      /* storage unavailable */
    }
  }, [a]);

  const gen = useMutation({
    mutationFn: () =>
      api.post<{ activity: Activity }>("/api/activities/generate", {
        childIds: a.allChildren ? [] : a.childIds,
        allChildren: a.allChildren,
        ages: a.allChildren || a.childIds.length ? [] : a.ages,
        interests: a.interests,
        activityType: a.activityType,
        difficulty: a.difficulty,
        durationMinutes: a.durationMinutes,
        location: a.location,
        materials: a.materials,
        mood: a.mood.trim() || undefined,
        mode: refMode ? "reference" : "general",
      }),
    onSuccess: (r) => {
      setResult(r.activity);
      setFallback(null);
      requestAnimationFrame(() => resultRef.current?.focus());
    },
  });

  const save = useMutation({
    mutationFn: (saved: boolean) => api.post(`/api/activities/${result!.id}/save`, { saved }),
    onSuccess: (_d, saved) => {
      setResult((r) => (r ? { ...r, saved } : r));
      qc.invalidateQueries({ queryKey: ["saved"] });
    },
  });

  const libraryMatch = useMutation({
    mutationFn: async () => {
      const age = a.ages[0] ?? kids.data?.find((k) => a.childIds.includes(k.id))?.age ?? kids.data?.[0]?.age;
      return (await api.get<{ activity: Activity | null }>(`/api/activities/library/match${qs({ type: a.activityType, age, location: a.location, maxDuration: a.durationMinutes })}`)).activity;
    },
    onSuccess: (act) => {
      setFallback(act);
      requestAnimationFrame(() => resultRef.current?.focus());
    },
  });

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (gen.isPending) return; // no double submits
    if (!a.activityType) return setFormError("اختاروا نوع النشاط.");
    if (!a.allChildren && !a.childIds.length && !a.ages.length) return setFormError("اختاروا طفلًا أو أكثر، أو حددوا العمر.");
    setFormError(null);
    setResult(null);
    gen.mutate();
  };

  const refErrorCode = gen.error instanceof ApiError && ["REFERENCE_NO_MATCH", "REFERENCE_NOT_READY"].includes(gen.error.code) ? gen.error.code : null;
  const notConfigured = (gen.error instanceof ApiError && gen.error.code === "AI_NOT_CONFIGURED") || status.data?.ai.activityGeneration === false;
  const hasKids = !!kids.data?.length;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="✨ ولّد نشاطًا" subtitle="أجيبوا عن أسئلة قصيرة، ونقترح نشاطًا واقعيًا بعيدًا عن الشاشات يناسب أعمار أطفالكم ووقتكم وأدواتكم." />

      {status.data && !status.data.ai.activityGeneration && (
        <Alert tone="warning" title="التوليد بالذكاء الاصطناعي غير مفعّل على هذا الخادم بعد">
          يحتاج مسؤول المنصة إلى ضبط مفتاح مزوّد الذكاء الاصطناعي (مثل <code dir="ltr">GEMINI_API_KEY</code>) على الخادم. حتى ذلك الحين يمكنكم عرض نشاط من مكتبة احتواء يطابق اختياراتكم — وسيظهر بوضوح أنه ليس مولّدًا بالذكاء الاصطناعي.
        </Alert>
      )}

      <form onSubmit={submit} className="card flex flex-col gap-6 p-5 md:p-6" noValidate aria-describedby={formError ? "gen-err" : undefined}>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-bold">مصدر فكرة النشاط</legend>
          <div className="grid gap-3 md:grid-cols-2">
            <label className={`flex cursor-pointer flex-col gap-1 rounded-2xl border-2 p-4 ${!refMode ? "border-primary-strong bg-primary-soft" : "border-border bg-white"}`}>
              <span className="flex items-center gap-2 font-bold">
                <input type="radio" name="mode" checked={!refMode} onChange={() => setA({ ...a, mode: "general" })} />
                <Sparkles className="h-4 w-4" aria-hidden /> نشاط عام (بدون مرجع)
              </span>
              <span className="text-sm text-muted-foreground">نشاط أصلي من الذكاء الاصطناعي يعتمد على اختياراتكم فقط، ولا يُنسب إلى كتاب أو دراسة أو جهة. للمعلومات المتخصصة اختاروا «نشاط مستند إلى مرجع».</span>
            </label>
            <label
              className={`flex flex-col gap-1 rounded-2xl border-2 p-4 ${refMode ? "border-primary-strong bg-primary-soft" : "border-border bg-white"} ${refAvailable ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}
            >
              <span className="flex items-center gap-2 font-bold">
                <input type="radio" name="mode" checked={refMode} disabled={!refAvailable} onChange={() => setA({ ...a, mode: "reference" })} />
                <BookOpen className="h-4 w-4" aria-hidden /> نشاط مستند إلى مرجع
              </span>
              <span className="text-sm text-muted-foreground">
                {refAvailable
                  ? `فكرة النشاط ومعلوماته مأخوذة من كتاب مرجعي معتمد في احتواء${refBooks.length ? `: «${refBooks.map((b) => b.title).join("»، «")}»` : ""}، ويظهر المصدر ورقم الصفحة تحت النشاط.`
                  : "لا يوجد كتاب مرجعي جاهز على المنصة بعد."}
              </span>
            </label>
          </div>
          {refMode && refBooks.length > 0 && (
            <p className="text-sm text-muted-foreground">
              المرجع مخصص لأعمار {refBooks.map((b) => `${b.ageMin}–${b.ageMax}`).join("، ")} سنوات؛ قد لا نجد محتوى مناسبًا لأعمار أو أنواع أخرى.
            </p>
          )}
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-bold">لمن النشاط؟</legend>
          {hasKids ? (
            <>
              <label className="chip w-fit">
                <input type="checkbox" className="sr-only" checked={a.allChildren} onChange={(e) => setA({ ...a, allChildren: e.target.checked, childIds: [] })} />
                👨‍👩‍👧‍👦 اقترح نشاطًا يناسب جميع أطفالي
              </label>
              {!a.allChildren && (
                <div className="flex flex-wrap gap-2" role="group" aria-label="اختيار الأطفال (اختياري)">
                  {kids.data!.map((k) => (
                    <label key={k.id} className="chip">
                      <input
                        type="checkbox"
                        className="sr-only"
                        checked={a.childIds.includes(k.id)}
                        onChange={(e) => setA({ ...a, childIds: e.target.checked ? [...a.childIds, k.id] : a.childIds.filter((x) => x !== k.id) })}
                      />
                      {k.avatar} {k.nickname} · {years(k.age)}
                    </label>
                  ))}
                </div>
              )}
              <p className="text-sm text-muted-foreground">اختيار الطفل اختياري. لا نرسل أسماء الأطفال — نرسل الأعمار فقط.</p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              لا توجد ملفات أطفال بعد — حددوا العمر بالأسفل، أو <LinkButton to="/app/children" variant="ghost" size="sm">أضيفوا ملف طفل</LinkButton>
            </p>
          )}
          {!a.allChildren && !a.childIds.length && (
            <ChipGroup
              legend="العمر أو الأعمار"
              multiple
              options={Array.from({ length: AGE_MAX - AGE_MIN + 1 }, (_, i) => AGE_MIN + i).map((n) => ({ value: n, label: years(n) }))}
              value={a.ages}
              onChange={(v) => setA({ ...a, ages: ((v as number[]) ?? []).slice(0, 8) })}
              hint="اختاروا عمرًا لكل طفل مشارك."
            />
          )}
        </fieldset>

        <ChipGroup
          legend="نوع النشاط"
          options={ACTIVITY_TYPES.map((t) => ({ value: t, label: `${ACTIVITY_TYPE_EMOJI[t]} ${ACTIVITY_TYPE_LABELS[t]}` }))}
          value={a.activityType}
          onChange={(v) => setA({ ...a, activityType: v as ActivityType })}
          error={formError && !a.activityType ? "اختاروا نوع النشاط." : undefined}
        />

        <ChipGroup
          legend="الاهتمامات"
          optional
          multiple
          hint={hasKids ? "إن تركتموها فارغة نستخدم اهتمامات الأطفال المختارين." : undefined}
          options={[...new Set([...INTERESTS, ...a.interests])].map((i) => ({ value: i, label: i }))}
          value={a.interests}
          onChange={(v) => setA({ ...a, interests: ((v as string[]) ?? []).slice(0, 6) })}
        />
        <AddCustom
          label="إضافة اهتمام آخر"
          value={custom.interest}
          onChange={(interest) => setCustom({ ...custom, interest })}
          onAdd={(v) => !a.interests.includes(v) && setA({ ...a, interests: [...a.interests, v].slice(0, 6) })}
        />

        <div className="grid gap-6 md:grid-cols-3">
          <ChipGroup legend="مستوى الصعوبة" options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABELS[d] }))} value={a.difficulty} onChange={(v) => setA({ ...a, difficulty: v as Difficulty })} />
          <ChipGroup legend="الوقت المتاح" options={TIME_OPTIONS.map((t) => ({ value: t, label: TIME_LABELS[t] }))} value={a.durationMinutes} onChange={(v) => setA({ ...a, durationMinutes: v as number })} />
          <ChipGroup legend="المكان" options={LOCATIONS.map((l) => ({ value: l, label: LOCATION_LABELS[l] }))} value={a.location} onChange={(v) => setA({ ...a, location: v as Location })} />
        </div>

        <ChipGroup
          legend="الأدوات المتوفرة"
          optional
          multiple
          hint="إن لم تحددوا شيئًا، نقترح نشاطًا بأدوات منزلية بسيطة."
          options={[...new Set([...COMMON_MATERIALS, ...a.materials])].map((m) => ({ value: m, label: m }))}
          value={a.materials}
          onChange={(v) => setA({ ...a, materials: ((v as string[]) ?? []).slice(0, 15) })}
        />
        <AddCustom
          label="إضافة أداة أخرى"
          value={custom.material}
          onChange={(material) => setCustom({ ...custom, material })}
          onAdd={(v) => !a.materials.includes(v) && setA({ ...a, materials: [...a.materials, v].slice(0, 15) })}
        />

        <Field label="مزاج الطفل أو رغبتكم" optional hint="مثال: نريد نشاطًا هادئًا قبل النوم. لا تكتبوا أسماء أو معلومات شخصية.">
          {(p) => <input {...p} className="field-input" maxLength={160} value={a.mood} onChange={(e) => setA({ ...a, mood: e.target.value })} />}
        </Field>

        {formError && (
          <p id="gen-err" role="alert" className="font-bold text-danger">
            {formError}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" size="lg" loading={gen.isPending} disabled={gen.isPending}>
            <Sparkles className="h-5 w-5" aria-hidden /> {gen.isPending ? "نجهز النشاط…" : "اعرض النشاط المقترح"}
          </Button>
          <Button variant="ghost" onClick={() => setA(DEFAULTS)} disabled={gen.isPending}>
            مسح الإجابات
          </Button>
        </div>
      </form>

      <div aria-live="polite" ref={resultRef} tabIndex={-1} className="flex flex-col gap-4 outline-none">
        {gen.isPending && (
          <Card className="flex flex-col items-center gap-3 p-10 text-center">
            <span className="animate-bounce text-4xl" aria-hidden>
              🌿
            </span>
            <p className="text-lg font-bold">نجهز لكم نشاطًا يناسب يومكم…</p>
            <p className="text-sm text-muted-foreground">قد يستغرق ذلك بضع ثوانٍ. إجاباتكم محفوظة.</p>
          </Card>
        )}

        {gen.error && !gen.isPending && refErrorCode && (
          <Alert tone="info" title={refErrorCode === "REFERENCE_NO_MATCH" ? "لا يوجد محتوى مناسب في المرجع" : "المرجع غير متاح"}>
            {(gen.error as ApiError).message} إجاباتكم محفوظة.
          </Alert>
        )}

        {gen.error && !gen.isPending && !refErrorCode && (
          <Alert
            tone={notConfigured ? "warning" : "error"}
            title={notConfigured ? "التوليد غير متاح الآن" : "لم نتمكن من تجهيز النشاط"}
            action={
              <div className="flex flex-wrap gap-2">
                {!notConfigured && (
                  <Button size="sm" onClick={() => submit()}>
                    <RefreshCw className="h-4 w-4" aria-hidden /> إعادة المحاولة
                  </Button>
                )}
                {!refMode && (
                  <Button size="sm" variant="outline" onClick={() => libraryMatch.mutate()} loading={libraryMatch.isPending}>
                    اعرض نشاطًا من المكتبة يطابق اختياراتي
                  </Button>
                )}
              </div>
            }
          >
            {(gen.error as ApiError).message} إجاباتكم محفوظة.
          </Alert>
        )}

        {fallback && (
          <>
            <Alert tone="info" title="وضع تجريبي معلن: نشاط من مكتبة احتواء">
              هذا النشاط مكتوب مسبقًا في مكتبة احتواء وتم اختياره لأنه الأقرب لاختياراتكم. <strong>ليس مولّدًا بالذكاء الاصطناعي.</strong>
            </Alert>
            <div className="flex flex-wrap gap-2">
              <StartRunButton activityId={fallback.id} preselected={a.childIds} />
            </div>
            <ActivityView activity={fallback} kids={kids.data} />
          </>
        )}

        {result && !gen.isPending && (
          <>
            <div className="no-print flex flex-wrap gap-2">
              <StartRunButton activityId={result.id} preselected={(result.content.childLabels ?? []).map((l) => l.childId).filter(Boolean) as string[]} />
              <Button variant="outline" size="lg" onClick={() => save.mutate(!result.saved)} loading={save.isPending}>
                {result.saved ? <BookmarkCheck className="h-5 w-5" aria-hidden /> : <Bookmark className="h-5 w-5" aria-hidden />}
                {result.saved ? "محفوظ" : "حفظ النشاط"}
              </Button>
              <Button variant="outline" size="lg" onClick={() => submit()}>
                <RefreshCw className="h-5 w-5" aria-hidden /> نشاط آخر
              </Button>
              <Button variant="ghost" size="lg" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
                <Pencil className="h-5 w-5" aria-hidden /> تعديل الإجابات
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {result.content.reference
                ? "اقتراح مولّد بالذكاء الاصطناعي ومستند إلى المرجع المذكور أسفل النشاط"
                : "اقتراح مولّد بالذكاء الاصطناعي"}{" "}
              ({result.aiModel}) ومراجَع آليًا للسلامة. راجعوه قبل التنفيذ وأشرفوا على الأطفال دائمًا.
            </p>
            <ActivityView activity={result} kids={kids.data} autoImage />
          </>
        )}
      </div>
    </div>
  );
}

function AddCustom({ label, value, onChange, onAdd }: { label: string; value: string; onChange: (v: string) => void; onAdd: (v: string) => void }) {
  return (
    <div className="-mt-3 flex max-w-md gap-2">
      <input
        className="field-input"
        placeholder={`${label}…`}
        aria-label={label}
        value={value}
        maxLength={30}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            if (value.trim()) onAdd(value.trim());
            onChange("");
          }
        }}
      />
      <Button
        variant="outline"
        onClick={() => {
          if (value.trim()) onAdd(value.trim());
          onChange("");
        }}
      >
        إضافة
      </Button>
    </div>
  );
}
