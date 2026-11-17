import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Globe2, ImagePlus, Lock, Trash2, XCircle } from "lucide-react";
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
  SURVEY_DURATIONS,
  SURVEY_DURATION_LABELS,
  TEXT_STATUS_LABELS,
  type TextStatus,
} from "@shared/constants";
import { GAMIFICATION } from "@shared/levels";
import { api, ApiError } from "../../lib/api";
import { useChildren, useMe, useTitle } from "../../lib/hooks";
import type { Progress, RunDetail } from "../../lib/types";
import { date, num } from "../../lib/format";
import { ActivityView } from "../../components/Activity";
import { ProgressCard, levelById } from "../../components/LevelBadge";
import { Alert, Button, Card, ChipGroup, Dialog, ErrorState, Field, LinkButton, PageHeader, Pill, Spinner } from "../../components/ui";

const MAX_MB = 8;
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";

export default function RunPage() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ["run", id], queryFn: async () => (await api.get<{ run: RunDetail }>(`/api/runs/${id}`)).run });
  const kids = useChildren();
  const [done, setDone] = useState<{ pointsAwarded: number; progress: Progress; leveledUp: boolean; photoError?: string } | null>(null);
  useTitle(q.data?.activityTitle ?? "النشاط");

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const run = q.data!;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={`${ACTIVITY_TYPE_EMOJI[run.activityType]} ${ACTIVITY_TYPE_LABELS[run.activityType]}`}
        title={run.activityTitle}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            {run.status === "in_progress" && <Pill tone="sun">⏳ قيد التنفيذ</Pill>}
            {run.status === "completed" && <Pill tone="primary">✅ مكتمل · {date(run.completedAt!)}</Pill>}
            {run.status === "cancelled" && <Pill tone="muted">ملغى</Pill>}
            {run.children.map((c) => (
              <Pill key={c.id} tone="teal">
                {c.avatar} {c.nickname}
              </Pill>
            ))}
          </span>
        }
      />

      {run.status === "in_progress" && <InProgress run={run} onCompleted={setDone} />}
      {run.status === "cancelled" && (
        <Alert tone="info" action={<LinkButton to="/app/activity" size="sm">اختيار نشاط آخر</LinkButton>}>
          تم إلغاء هذا النشاط ولم تُحتسب له نقاط.
        </Alert>
      )}
      {run.status === "completed" && (
        <>
          {done && <Celebration done={done} />}
          <Completed run={run} />
        </>
      )}

      {run.activity && (
        <details className="group" open={run.status === "in_progress"}>
          <summary className="flex cursor-pointer list-none items-center gap-2 text-lg font-extrabold">
            <ChevronDown className="h-5 w-5 transition group-open:rotate-180" aria-hidden /> تفاصيل النشاط
          </summary>
          <div className="mt-4">
            <ActivityView activity={run.activity} kids={kids.data} />
          </div>
        </details>
      )}
    </div>
  );
}

// ───────────── In progress → completion survey ─────────────
function InProgress({ run, onCompleted }: { run: RunDetail; onCompleted: (d: { pointsAwarded: number; progress: Progress; leveledUp: boolean; photoError?: string }) => void }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const nav = useNavigate();
  const cancel = useMutation({
    mutationFn: () => api.post(`/api/runs/${run.id}/cancel`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["runs"] });
      nav("/app");
    },
  });
  if (!open)
    return (
      <Card className="flex flex-col gap-4 bg-linear-to-bl from-sun-soft to-white p-5 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="text-lg font-extrabold">استمتعوا بوقتكم معًا 🌿</p>
          <p className="text-muted-foreground">عند الانتهاء اضغطوا «أنجزنا النشاط» لتوثيق اللحظة وكسب {num(GAMIFICATION.pointsPerCompletedActivity)} نقاط.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" onClick={() => setOpen(true)}>
            <CheckCircle2 className="h-5 w-5" aria-hidden /> أنجزنا النشاط
          </Button>
          <Button variant="ghost" onClick={() => confirm("إلغاء هذا النشاط؟ لن تُحتسب نقاط.") && cancel.mutate()} loading={cancel.isPending}>
            <XCircle className="h-5 w-5" aria-hidden /> إلغاء النشاط
          </Button>
        </div>
      </Card>
    );
  return <CompleteForm run={run} onCompleted={onCompleted} />;
}

function CompleteForm({ run, onCompleted }: { run: RunDetail; onCompleted: (d: { pointsAwarded: number; progress: Progress; leveledUp: boolean; photoError?: string }) => void }) {
  const qc = useQueryClient();
  const me = useMe();
  const [s, setS] = useState<{ duration: string | null; feeling: string | null; engagement: string | null; participation: string | null; note: string }>({
    duration: null,
    feeling: null,
    engagement: null,
    participation: null,
    note: "",
  });
  const [caption, setCaption] = useState("");
  const [archive, setArchive] = useState(false);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const preview = useMemo(() => (photo ? URL.createObjectURL(photo) : null), [photo]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const complete = useMutation({
    mutationFn: async () => {
      const r = await api.post<{ pointsAwarded: number; progress: Progress; leveledUp: boolean }>(`/api/runs/${run.id}/complete`, {
        survey: { ...s, note: s.note.trim() || null },
        caption: caption.trim() || null,
        saveToArchive: archive,
      });
      let photoError: string | undefined;
      if (photo) {
        const fd = new FormData();
        fd.append("photo", photo);
        // Points never depend on the photo; an upload failure is reported but the activity stays completed.
        await api.upload(`/api/runs/${run.id}/photo`, fd).catch((e: ApiError) => (photoError = e.message));
      }
      return { ...r, photoError };
    },
    onSuccess: (r) => {
      onCompleted(r);
      qc.invalidateQueries({ queryKey: ["run", run.id] });
      qc.invalidateQueries({ queryKey: ["runs"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      qc.invalidateQueries({ queryKey: ["memories"] });
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
  });

  const pick = (f: File | null) => {
    setPhotoErr(null);
    if (!f) return setPhoto(null);
    if (!ACCEPT.split(",").includes(f.type)) return setPhotoErr("صيغة غير مدعومة. اختاروا صورة JPG أو PNG أو WebP.");
    if (f.size > MAX_MB * 1024 * 1024) return setPhotoErr(`حجم الصورة أكبر من ${MAX_MB} ميغابايت.`);
    setPhoto(f);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    complete.mutate();
  };
  const archiveUnlocked = me.data?.progress && levelById(me.data.progress.levelId).id !== "seed";

  return (
    <form onSubmit={submit} className="card flex flex-col gap-6 p-5 md:p-6" noValidate>
      <div>
        <h2 className="text-xl font-extrabold">وثّقوا «{run.activityTitle}»</h2>
        <p className="text-sm text-muted-foreground">كل الأسئلة اختيارية — يمكنكم التأكيد مباشرة. الإجابات خاصة بأسرتكم وتُستخدم لملخصكم الشهري فقط.</p>
      </div>
      {complete.error && <Alert tone="error">{(complete.error as ApiError).message}</Alert>}
      <ChipGroup optional legend="مدة النشاط" options={SURVEY_DURATIONS.map((d) => ({ value: d, label: SURVEY_DURATION_LABELS[d] }))} value={s.duration} onChange={(v) => setS({ ...s, duration: v as string | null })} />
      <ChipGroup
        optional
        legend="كيف كان شعور الطفل بعد النشاط؟"
        options={FEELINGS.map((f) => ({ value: f, label: `${FEELING_EMOJI[f]} ${FEELING_LABELS[f]}` }))}
        value={s.feeling}
        onChange={(v) => setS({ ...s, feeling: v as string | null })}
      />
      <ChipGroup optional legend="كيف كان تفاعل الطفل؟" options={ENGAGEMENT.map((x) => ({ value: x, label: ENGAGEMENT_LABELS[x] }))} value={s.engagement} onChange={(v) => setS({ ...s, engagement: v as string | null })} />
      <ChipGroup
        optional
        legend="هل شارك الطفل طوال النشاط؟"
        options={PARTICIPATION.map((x) => ({ value: x, label: PARTICIPATION_LABELS[x] }))}
        value={s.participation}
        onChange={(v) => setS({ ...s, participation: v as string | null })}
      />
      <Field label="ملاحظة خاصة" optional hint="تبقى لكم فقط ولا تُرسل لأي خدمة.">
        {(p) => <textarea {...p} rows={2} maxLength={500} className="field-input" value={s.note} onChange={(e) => setS({ ...s, note: e.target.value })} />}
      </Field>

      <fieldset className="flex flex-col gap-3 rounded-2xl bg-muted p-4">
        <legend className="sr-only">ذكرى النشاط</legend>
        <p className="font-bold">🖼️ ذكرى النشاط <span className="text-sm font-normal text-muted-foreground">(اختياري — لا تؤثر على النقاط)</span></p>
        <Field label="وصف قصير للذكرى" optional>
          {(p) => <input {...p} maxLength={500} className="field-input" placeholder="استمتعنا بهذا النشاط معًا" value={caption} onChange={(e) => setCaption(e.target.value)} />}
        </Field>
        <div className="flex flex-col gap-2">
          <label className="flex w-fit cursor-pointer items-center gap-2 rounded-xl border border-dashed border-primary-strong bg-white px-4 py-3 font-bold hover:bg-primary-soft">
            <ImagePlus className="h-5 w-5" aria-hidden />
            {photo ? "تغيير الصورة" : "إضافة صورة"}
            <input type="file" accept={ACCEPT} className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          </label>
          <p className="text-xs text-muted-foreground">JPG أو PNG أو WebP حتى {MAX_MB} ميغابايت. نزيل بيانات الموقع من الصورة، وتبقى خاصة بأسرتكم.</p>
          {photoErr && <p className="text-sm font-bold text-danger">{photoErr}</p>}
          {preview && (
            <div className="flex items-end gap-3">
              <img src={preview} alt="معاينة صورة النشاط" className="h-28 w-28 rounded-xl object-cover" />
              <Button variant="ghost" size="sm" onClick={() => setPhoto(null)}>
                إزالة
              </Button>
            </div>
          )}
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5 accent-[var(--color-primary-strong)]" checked={archive} onChange={(e) => setArchive(e.target.checked)} />
          احفظوا الذكرى في الأرشيف الخاص بالأسرة {!archiveUnlocked && <span className="text-muted-foreground">(يظهر الأرشيف عند الوصول إلى «جذور المودة»)</span>}
        </label>
        <p className="flex items-center gap-1 text-sm text-primary-ink">
          <Lock className="h-4 w-4" aria-hidden /> الذكرى خاصة بأسرتكم. يمكنكم مشاركتها لاحقًا بعد المعاينة.
        </p>
      </fieldset>

      <Button type="submit" size="lg" loading={complete.isPending}>
        تأكيد التوثيق
      </Button>
    </form>
  );
}

function Celebration({ done }: { done: { pointsAwarded: number; progress: Progress; leveledUp: boolean; photoError?: string } }) {
  const level = levelById(done.progress.levelId);
  return (
    <Card className="flex flex-col gap-4 bg-linear-to-bl from-primary-soft via-white to-sun-soft p-6" >
      <div role="status">
        <p className="text-2xl font-extrabold">{done.pointsAwarded > 0 ? `أحسنتم! +${num(done.pointsAwarded)} نقاط 🎉` : "تم حفظ التوثيق ✅"}</p>
        {done.leveledUp && <p className="mt-1 text-lg font-bold text-primary-ink">وصلتم إلى مستوى «{level.name}» {level.emoji}</p>}
      </div>
      <ProgressCard progress={done.progress} />
      {done.photoError && <Alert tone="warning" title="لم تُرفع الصورة">{done.photoError} اكتمل النشاط واحتُسبت النقاط، ويمكنكم إضافة الصورة من الأسفل.</Alert>}
      <div className="flex flex-wrap gap-2">
        <LinkButton to="/app/activity" variant="outline">نشاط آخر</LinkButton>
        <LinkButton to="/app/report" variant="ghost">ملخص وقتنا معًا</LinkButton>
      </div>
    </Card>
  );
}

// ───────────── Completed: memory, photo, sharing ─────────────
function Completed({ run }: { run: RunDetail }) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["run", run.id] });
    qc.invalidateQueries({ queryKey: ["memories"] });
  };
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const upload = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append("photo", f);
      return api.upload(`/api/runs/${run.id}/photo`, fd);
    },
    onSuccess: refresh,
    onError: (e: ApiError) => setPhotoErr(e.message),
  });
  const removePhoto = useMutation({ mutationFn: () => api.del(`/api/memories/${run.memory!.id}/photo`), onSuccess: refresh });
  const toggleArchive = useMutation({ mutationFn: (archived: boolean) => api.patch(`/api/memories/${run.memory!.id}`, { archived }), onSuccess: refresh });
  const pick = (f?: File | null) => {
    setPhotoErr(null);
    if (!f) return;
    if (!ACCEPT.split(",").includes(f.type)) return setPhotoErr("صيغة غير مدعومة. اختاروا صورة JPG أو PNG أو WebP.");
    if (f.size > MAX_MB * 1024 * 1024) return setPhotoErr(`حجم الصورة أكبر من ${MAX_MB} ميغابايت.`);
    upload.mutate(f);
  };
  const m = run.memory;
  const s = run.survey;

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card className="flex flex-col gap-4 p-5">
        <h2 className="text-lg font-extrabold">🖼️ ذكرى النشاط</h2>
        {m?.hasPhoto ? (
          <img src={`/api/memories/${m.id}/photo?v=${encodeURIComponent(m.createdAt)}`} alt={m.caption ?? `صورة نشاط ${run.activityTitle}`} className="max-h-80 w-full rounded-xl object-cover" />
        ) : (
          <p className="text-sm text-muted-foreground">لا توجد صورة. إضافة الصورة اختيارية ولا تؤثر على النقاط.</p>
        )}
        {m?.caption && <p className="leading-8">«{m.caption}»</p>}
        {photoErr && <Alert tone="error">{photoErr}</Alert>}
        {m && (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-xl border border-border bg-white px-3 text-sm font-bold hover:bg-primary-soft">
              <ImagePlus className="h-4 w-4" aria-hidden /> {upload.isPending ? "جارٍ الرفع…" : m.hasPhoto ? "استبدال الصورة" : "إضافة صورة"}
              <input type="file" accept={ACCEPT} className="sr-only" disabled={upload.isPending} onChange={(e) => pick(e.target.files?.[0])} />
            </label>
            {m.hasPhoto && (
              <Button variant="ghost" size="sm" onClick={() => confirm("حذف الصورة نهائيًا؟") && removePhoto.mutate()} loading={removePhoto.isPending}>
                <Trash2 className="h-4 w-4" aria-hidden /> حذف الصورة
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={() => toggleArchive.mutate(!m.archived)} loading={toggleArchive.isPending}>
              {m.archived ? "إزالة من الأرشيف" : "حفظ في أرشيف الأسرة"}
            </Button>
          </div>
        )}
        {s && (s.feeling || s.duration || s.engagement || s.participation) && (
          <div className="flex flex-wrap gap-2 text-sm">
            {s.duration && <Pill>⏱️ {SURVEY_DURATION_LABELS[s.duration as keyof typeof SURVEY_DURATION_LABELS]}</Pill>}
            {s.feeling && <Pill tone="sun">{FEELING_EMOJI[s.feeling as keyof typeof FEELING_EMOJI]} {FEELING_LABELS[s.feeling as keyof typeof FEELING_LABELS]}</Pill>}
            {s.engagement && <Pill tone="teal">{ENGAGEMENT_LABELS[s.engagement as keyof typeof ENGAGEMENT_LABELS]}</Pill>}
            {s.participation && <Pill tone="blue">{PARTICIPATION_LABELS[s.participation as keyof typeof PARTICIPATION_LABELS]}</Pill>}
          </div>
        )}
      </Card>
      <ShareCard run={run} />
    </div>
  );
}

function ShareCard({ run }: { run: RunDetail }) {
  const me = useMe();
  const kids = useChildren();
  const qc = useQueryClient();
  const [visibility, setVisibility] = useState<"private" | "public">("private");
  const [caption, setCaption] = useState(run.memory?.caption ?? "");
  const [withPhoto, setWithPhoto] = useState(false);
  const [photoConsent, setPhotoConsent] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const post = useMutation({
    mutationFn: () => api.post<{ post: { id: string; textStatus: TextStatus } }>("/api/community/posts", { runId: run.id, caption, includePhoto: withPhoto, confirmPublic: true, confirmPhotoConsent: photoConsent }),
    onSuccess: () => {
      setPreviewOpen(false);
      qc.invalidateQueries({ queryKey: ["run", run.id] });
      qc.invalidateQueries({ queryKey: ["community"] });
    },
  });

  // Gentle local warning when a child's nickname appears (the server enforces it too).
  const nameHit = kids.data?.find((k) => k.nickname.trim().length >= 2 && caption.includes(k.nickname.trim()));

  if (run.post)
    return (
      <Card className="flex flex-col gap-3 p-5">
        <h2 className="text-lg font-extrabold">🌍 المشاركة في المجتمع</h2>
        <p>
          حالة المنشور: <Pill tone={run.post.textStatus === "approved" ? "primary" : run.post.textStatus === "rejected" ? "danger" : "sun"}>{TEXT_STATUS_LABELS[run.post.textStatus as TextStatus]}</Pill>
        </p>
        {run.post.photoStatus === "pending_human" && <p className="text-sm text-muted-foreground">الصورة تنتظر مراجعة بشرية قبل ظهورها للعامة.</p>}
        {run.post.photoStatus === "rejected" && <p className="text-sm text-muted-foreground">لم تُعتمد الصورة للنشر العام، وبقيت خاصة بأسرتكم.</p>}
        {run.post.hidden && <p className="text-sm text-muted-foreground">المنشور مخفي مؤقتًا قيد المراجعة.</p>}
        {run.post.reviewReason && (
          <p className="rounded-lg bg-danger-soft p-3 text-sm">
            <span className="font-bold">سبب قرار المراجعة: </span>
            {run.post.reviewReason}
          </p>
        )}
        {run.post.photoReviewReason && (
          <p className="rounded-lg bg-danger-soft p-3 text-sm">
            <span className="font-bold">سبب عدم اعتماد الصورة: </span>
            {run.post.photoReviewReason}
          </p>
        )}
        <Link to="/app/community?tab=mine" className="text-sm font-bold text-primary-ink hover:underline">
          منشوراتي في المجتمع
        </Link>
      </Card>
    );

  return (
    <Card className="flex flex-col gap-4 p-5">
      <h2 className="text-lg font-extrabold">خصوصية المشاركة</h2>
      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">اختيار الخصوصية</legend>
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-[:checked]:border-primary-strong has-[:checked]:bg-primary-soft">
          <input type="radio" name="vis" className="mt-1.5 h-4 w-4" checked={visibility === "private"} onChange={() => setVisibility("private")} />
          <span>
            <span className="flex items-center gap-1 font-bold">
              <Lock className="h-4 w-4" aria-hidden /> خاص بالعائلة
            </span>
            <span className="text-sm text-muted-foreground">الذكرى محفوظة لأسرتكم فقط (الافتراضي).</span>
          </span>
        </label>
        <label className={`flex cursor-pointer items-start gap-3 rounded-xl border border-border p-3 has-[:checked]:border-secondary has-[:checked]:bg-secondary-soft ${me.data?.settings?.communityEnabled === false ? "opacity-50" : ""}`}>
          <input type="radio" name="vis" className="mt-1.5 h-4 w-4" checked={visibility === "public"} disabled={me.data?.settings?.communityEnabled === false} onChange={() => setVisibility("public")} />
          <span>
            <span className="flex items-center gap-1 font-bold">
              <Globe2 className="h-4 w-4" aria-hidden /> عام في مجتمع احتواء
            </span>
            <span className="text-sm text-muted-foreground">
              يظهر باسم أسرتكم المستعار فقط، بعد المعاينة والتأكيد والمراجعة. {me.data?.settings?.communityEnabled === false && "(المشاركة متوقفة من الإعدادات)"}
            </span>
          </span>
        </label>
      </fieldset>

      {visibility === "public" && (
        <div className="flex flex-col gap-3">
          <Field label="نص المنشور" hint="لا تكتبوا أسماء الأطفال أو أي معلومات شخصية (مدرسة، حي، رقم…).">
            {(p) => <textarea {...p} rows={3} maxLength={500} className="field-input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="قضينا عصرًا جميلًا نبني مدينتنا الصغيرة!" />}
          </Field>
          {nameHit && <Alert tone="warning">يبدو أن النص يحتوي اسم «{nameHit.nickname}». احذفوه لحماية خصوصية طفلكم.</Alert>}
          {run.memory?.hasPhoto && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={withPhoto} onChange={(e) => (setWithPhoto(e.target.checked), setPhotoConsent(false))} />
              <span>إرفاق صورة النشاط بالمنشور</span>
            </label>
          )}
          <Button variant="secondary" onClick={() => setPreviewOpen(true)} disabled={!caption.trim()}>
            معاينة قبل النشر
          </Button>
          <p className="text-xs text-muted-foreground">لا تُمنح نقاط إضافية مقابل النشر أو الإعجابات أو التعليقات.</p>
        </div>
      )}

      <Dialog open={previewOpen} onClose={() => setPreviewOpen(false)} title="معاينة المنشور العام" wide>
        <div className="flex flex-col gap-4">
          <Alert tone="info">راجعوا النص وتأكدوا من عدم تضمين أسماء الأطفال أو معلوماتهم الشخصية. بيانات التوثيق والملاحظات الخاصة لا تُنشر.</Alert>
          <Card className="flex flex-col gap-3 p-4">
            <p className="font-bold">
              {me.data?.family?.avatar} {me.data?.family?.pseudonym}
            </p>
            {withPhoto && run.memory?.hasPhoto && <img src={`/api/memories/${run.memory.id}/photo`} alt="الصورة المرفقة بالمنشور" className="max-h-72 w-full rounded-xl object-cover" />}
            <p className="whitespace-pre-line leading-8">{caption}</p>
            <p className="text-sm text-muted-foreground">
              {ACTIVITY_TYPE_EMOJI[run.activityType]} {ACTIVITY_TYPE_LABELS[run.activityType]}
            </p>
          </Card>
          {withPhoto && (
            <label className="flex items-start gap-2 rounded-xl bg-sun-soft p-3 text-sm">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={photoConsent} onChange={(e) => setPhotoConsent(e.target.checked)} />
              <span>
                بصفتي ولي الأمر، أوافق صراحةً على نشر هذه الصورة في مجتمع احتواء، وأؤكد أنها لا تكشف هوية الطفل أو مكانه. أعلم أنها ستنتظر مراجعة بشرية قبل ظهورها.
              </span>
            </label>
          )}
          {post.error && (
            <Alert tone="error" title={(post.error as ApiError).message}>
              {(post.error as ApiError).details?.problems?.join(" ")}
            </Alert>
          )}
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => post.mutate()} loading={post.isPending} disabled={withPhoto && !photoConsent}>
              تأكيد النشر في المجتمع
            </Button>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>
              العودة للتعديل
            </Button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}
