import { useQuery } from "@tanstack/react-query";
import { BookOpen, CheckCircle2, CircleSlash, Flag, Image, Lock, MessageSquare, ShieldCheck, Users } from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../lib/api";
import { num } from "../lib/format";
import { Card, ErrorState, Pill, Spinner, cx } from "../components/ui";

export type AdminTab = "overview" | "reports" | "posts" | "comments" | "log" | "references";

interface Overview {
  role: "admin" | "moderator";
  counts: Record<
    | "families"
    | "publishedPosts"
    | "pendingPosts"
    | "flaggedPosts"
    | "pendingPhotos"
    | "pendingComments"
    | "openReports"
    | "childSafetyReports"
    | "decisions7d"
    | "referenceBooks"
    | "referenceReady"
    | "referencePassages",
    number
  >;
  services: { ai: string | null; images: string | null; ocr: string | null; moderation: string | null; storage: "local" | "oci" };
}

/** First screen of the admin panel: what needs attention, platform figures, and service status. */
export default function AdminOverview({ onOpen }: { onOpen: (tab: AdminTab) => void }) {
  const q = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api.get<Overview>("/api/admin/overview"), refetchInterval: 30_000 });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { counts: c, services: s, role } = q.data!;
  const waiting = c.pendingPosts + c.pendingPhotos + c.pendingComments + c.openReports;

  return (
    <div className="flex flex-col gap-8">
      <Card className="flex flex-col gap-4 bg-linear-to-bl from-primary-soft to-white p-5 md:flex-row md:items-center md:justify-between md:p-7">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-bold text-primary-ink">{role === "admin" ? "حساب مدير المنصة" : "حساب مشرف المجتمع"}</p>
          <h2 className="text-2xl font-extrabold">{waiting ? `${num(waiting)} عنصرًا ينتظر قرارًا بشريًا` : "لا شيء ينتظر المراجعة الآن ✅"}</h2>
          <p className="text-muted-foreground">كل قرار يُسجَّل باسم المراجع ووقته، ويرى صاحب المحتوى حالته وسبب الرفض.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Pill tone="teal">
            <Lock className="h-3.5 w-3.5" aria-hidden /> صلاحيات يتحقق منها الخادم
          </Pill>
          <Pill tone="blue">{num(c.decisions7d)} قرار مراجعة خلال ٧ أيام</Pill>
        </div>
      </Card>

      <Group title="يحتاج قرارًا الآن" hint="اضغطوا البطاقة للانتقال إلى القائمة.">
        <Tile icon={<Flag />} label="بلاغات مفتوحة" value={c.openReports} note={c.childSafetyReports ? `${num(c.childSafetyReports)} تخص سلامة طفل (مخفية مؤقتًا)` : "لا تُحذف تلقائيًا"} tone={c.childSafetyReports ? "danger" : c.openReports ? "sun" : "ok"} onClick={() => onOpen("reports")} />
        <Tile icon={<MessageSquare />} label="منشورات بانتظار المراجعة" value={c.pendingPosts} note={c.flaggedPosts ? `${num(c.flaggedPosts)} عليها مؤشرات من الفحص الآلي` : "لا تظهر للعامة قبل الاعتماد"} tone={c.pendingPosts ? "sun" : "ok"} onClick={() => onOpen("posts")} />
        <Tile icon={<Image />} label="صور بانتظار مراجعة بشرية" value={c.pendingPhotos} note="لا تُرسل الصور لأي نموذج" tone={c.pendingPhotos ? "sun" : "ok"} onClick={() => onOpen("posts")} />
        <Tile icon={<MessageSquare />} label="تعليقات بانتظار المراجعة" value={c.pendingComments} note="تظهر لكاتبها فقط حتى الاعتماد" tone={c.pendingComments ? "sun" : "ok"} onClick={() => onOpen("comments")} />
      </Group>

      <Group title="المنصة والمراجع">
        <Tile icon={<Users />} label="أسر مسجّلة" value={c.families} note="بأسماء مستعارة في المجتمع" />
        <Tile icon={<ShieldCheck />} label="منشورات منشورة في المجتمع" value={c.publishedPosts} note="بعد الاعتماد" />
        <Tile icon={<BookOpen />} label="مراجع جاهزة" value={c.referenceReady} note={`من ${num(c.referenceBooks)} مرجع مرفوع`} onClick={role === "admin" ? () => onOpen("references") : undefined} />
        <Tile icon={<BookOpen />} label="مقاطع قابلة للبحث" value={c.referencePassages} note="تُرسل المقاطع المرتبطة فقط للنموذج" />
      </Group>

      <Card className="flex items-start gap-3 border-teal/40 bg-teal-soft p-5">
        <Lock className="mt-1 h-5 w-5 shrink-0 text-teal-ink" aria-hidden />
        <div className="flex flex-col gap-1">
          <p className="font-extrabold">بيانات الأسر الخاصة محجوبة عن فريق المنصة — بالتصميم</p>
          <p className="text-sm leading-7">
            ملفات الأطفال، والأنشطة المنفذة، والاستبيانات، والذكريات والصور الخاصة لا تظهر في هذه اللوحة، ولا يستطيع المدير قراءتها؛ فقاعدة البيانات نفسها تعزل كل أسرة (Row-Level Security). يرى الفريق فقط ما اختارت
            الأسرة نشره في المجتمع أو ما أُبلغ عنه.
          </p>
        </div>
      </Card>

      <section className="flex flex-col gap-3">
        <h3 className="text-lg font-extrabold">حالة الخدمات</h3>
        <Card className="divide-y divide-border">
          <Service name="توليد الأنشطة والتقارير" value={s.ai} />
          <Service name="صور التلوين والمكعبات" value={s.images} />
          <Service name="استخراج نص المراجع (OCR)" value={s.ocr} />
          <Service name="الفحص الآلي لنصوص المجتمع" value={s.moderation} off="غير مفعّل — كل نص ينتظر مراجعًا بشريًا" />
          <Service name="تخزين الصور والملفات" value={s.storage === "oci" ? "Oracle Object Storage (حاوية خاصة، روابط مؤقتة)" : "تخزين محلي خاص (بيئة التطوير)"} />
        </Card>
      </section>

      <section className="grid gap-3 md:grid-cols-3">
        <Principle title="خصوصية الأطفال">لا تُرسل أسماء الأطفال أو صورهم إلى الذكاء الاصطناعي؛ العمر والاهتمامات العامة فقط.</Principle>
        <Principle title="مراجعة بشرية">الصور والمحتوى المشبوه لا يظهران للعامة قبل اعتماد مراجع مخوّل.</Principle>
        <Principle title="عزل البيانات">كل أسرة معزولة في قاعدة البيانات نفسها (Row-Level Security)، والصلاحيات تُفحص في الخادم.</Principle>
      </section>
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="text-lg font-extrabold">{title}</h3>
        {hint && <span className="text-sm text-muted-foreground">{hint}</span>}
      </div>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</ul>
    </section>
  );
}

function Tile({ icon, label, value, note, tone = "neutral", onClick }: { icon: ReactNode; label: string; value: number; note?: string; tone?: "neutral" | "ok" | "sun" | "danger"; onClick?: () => void }) {
  const ring = { neutral: "ring-border", ok: "ring-primary/40", sun: "ring-sun", danger: "ring-danger" }[tone];
  const body = (
    <>
      <span className="flex items-center gap-2 text-sm font-bold text-muted-foreground [&>svg]:h-4 [&>svg]:w-4" aria-hidden>
        {icon}
      </span>
      <span className="text-sm font-bold">{label}</span>
      <span className="text-4xl font-extrabold tabular-nums">{num(value)}</span>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </>
  );
  const cls = cx("flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-white p-4 text-start ring-2", ring);
  return (
    <li>
      {onClick ? (
        <button type="button" onClick={onClick} className={cx(cls, "transition hover:-translate-y-0.5 hover:shadow-md")}>
          {body}
        </button>
      ) : (
        <div className={cls}>{body}</div>
      )}
    </li>
  );
}

function Service({ name, value, off = "غير مفعّل — يحتاج مفتاحًا على الخادم" }: { name: string; value: string | null; off?: string }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
      <span className="font-bold">{name}</span>
      {value ? (
        <span className="flex items-center gap-1 text-primary-ink">
          <CheckCircle2 className="h-4 w-4" aria-hidden /> <span dir="auto">{value}</span>
        </span>
      ) : (
        <span className="flex items-center gap-1 text-muted-foreground">
          <CircleSlash className="h-4 w-4" aria-hidden /> {off}
        </span>
      )}
    </div>
  );
}

function Principle({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="flex flex-col gap-1 p-4">
      <p className="flex items-center gap-2 font-extrabold">
        <ShieldCheck className="h-4 w-4 text-primary-ink" aria-hidden /> {title}
      </p>
      <p className="text-sm leading-7 text-muted-foreground">{children}</p>
    </Card>
  );
}
