import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ImageIcon, Printer, RefreshCw, Trash2 } from "lucide-react";
import type { ImageKind } from "@shared/constants";
import { api, ApiError } from "../lib/api";
import { useStatus } from "../lib/hooks";
import { printElement } from "../lib/print";
import type { Activity, ActivityImage } from "../lib/types";
import { num } from "../lib/format";
import { Alert, Button, Card, Spinner } from "./ui";

const COPY: Record<ImageKind, { title: string; create: string; download: string; print: string; loading: string; alt: string }> = {
  coloring: {
    title: "🖍️ ورقة التلوين",
    create: "ارسم ورقة التلوين",
    download: "تحميل ورقة التلوين",
    print: "طباعة",
    loading: "نرسم لكم ورقة تلوين بخطوط واضحة…",
    alt: "ورقة تلوين بالأبيض والأسود",
  },
  blocks: {
    title: "🧱 صورة فكرة البناء",
    create: "ارسم صورة الفكرة",
    download: "تحميل الفكرة",
    print: "طباعة الخطوات",
    loading: "نرسم لكم صورة مرجعية لفكرة البناء…",
    alt: "صورة مرجعية لبناء بالمكعبات",
  },
};

/**
 * AI-generated visual for coloring/blocks activities. Generated on the server only, stored
 * privately for the family, never shared publicly. The activity stays usable if this fails.
 */
export function ActivityImagePanel({ activity, kind, autoGenerate = false }: { activity: Activity; kind: ImageKind; autoGenerate?: boolean }) {
  const status = useStatus();
  const qc = useQueryClient();
  const key = ["activity-image", activity.id];
  const sheetRef = useRef<HTMLDivElement>(null);
  const copy = COPY[kind];
  const enabled = status.data?.images.enabled ?? false;

  const q = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<{ image: ActivityImage | null }>(`/api/activities/${activity.id}/image`)).image,
  });
  const gen = useMutation({
    mutationFn: async () => (await api.post<{ image: ActivityImage }>(`/api/activities/${activity.id}/image`)).image,
    onSuccess: (img) => qc.setQueryData(key, img),
  });
  const del = useMutation({
    mutationFn: () => api.del(`/api/activities/${activity.id}/image`),
    onSuccess: () => qc.setQueryData(key, null),
  });

  // Auto-draw once for a freshly generated activity (no double requests).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoGenerate && enabled && q.isSuccess && !q.data && !autoStarted.current && !gen.isPending) {
      autoStarted.current = true;
      gen.mutate();
    }
  }, [autoGenerate, enabled, q.isSuccess, q.data, gen]);

  const image = q.data;
  const c = activity.content;
  const steps = c.printable?.instructions?.length ? c.printable.instructions : c.steps;

  return (
    <section aria-labelledby={`img-${activity.id}`} className="flex flex-col gap-3">
      <h3 id={`img-${activity.id}`} className="text-lg font-extrabold">
        {copy.title}
      </h3>

      {status.isLoading || q.isLoading ? (
        <Spinner label="جارٍ التحقق من الصورة…" />
      ) : !enabled && !image ? (
        <Alert tone="warning" title="توليد الصور غير مفعّل على هذا الخادم بعد">
          يحتاج مسؤول المنصة إلى ضبط خدمة توليد الصور (<code dir="ltr">IMAGE_PROVIDER</code> و <code dir="ltr">GEMINI_API_KEY</code>). يمكنكم تنفيذ النشاط الآن باستخدام{" "}
          {kind === "coloring" ? "دليل الرسم والإطار القابل للطباعة بالأسفل" : "الخطوات وقائمة القطع"}.
        </Alert>
      ) : gen.isPending ? (
        <Card className="flex flex-col items-center gap-3 p-8 text-center" >
          <span className="animate-bounce text-4xl" aria-hidden>
            {kind === "coloring" ? "🖍️" : "🧱"}
          </span>
          <p role="status" className="font-bold">
            {copy.loading}
          </p>
          <p className="text-sm text-muted-foreground">قد يستغرق ذلك حتى دقيقة. النشاط محفوظ ويمكنكم قراءة خطواته الآن.</p>
        </Card>
      ) : image ? (
        <div className="flex flex-col gap-3">
          {kind === "blocks" && (
            <Alert tone="info">الصورة نموذج إلهامي، وقد يختلف البناء الفعلي حسب أنواع المكعبات المتاحة لديكم. استخدموا ما يتوفر وغيّروا بحرية.</Alert>
          )}
          <div ref={sheetRef} className="card flex flex-col gap-4 p-4">
            {kind === "blocks" && <h4 className="text-center text-xl font-extrabold">{c.printable?.title ?? c.title}</h4>}
            <img
              src={image.url}
              alt={`${copy.alt}: ${c.title}`}
              width={image.width}
              height={image.height}
              className={`print-full mx-auto w-full rounded-xl bg-white object-contain ${kind === "coloring" ? "max-w-md border border-border" : "max-w-xl"}`}
            />
            {kind === "blocks" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="font-bold">القطع</p>
                  <ul className="list-inside list-disc text-sm leading-7">
                    {c.materials.map((m, i) => (
                      <li key={i}>
                        {m.name} {m.optional && <span className="text-muted-foreground">(اختياري)</span>}
                      </li>
                    ))}
                  </ul>
                  {c.materialAlternatives.length > 0 && (
                    <>
                      <p className="mt-2 font-bold">بدائل منزلية</p>
                      <ul className="list-inside list-disc text-sm leading-7">
                        {c.materialAlternatives.map((m, i) => (
                          <li key={i}>
                            {m.missing} ← {m.alternative}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
                <div>
                  <p className="font-bold">خطوات البناء</p>
                  <ol className="list-inside list-decimal text-sm leading-7">
                    {steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground">
            رسم أصلي مولّد بالذكاء الاصطناعي ({image.model}) من موضوع النشاط واختياراتكم فقط{activity.content.reference ? " (موضوع مستوحى من المرجع المذكور أسفل النشاط؛ الرسم نفسه ليس منقولًا من الكتاب)" : " — ليس مستندًا إلى مرجع أو ملف"}، ولم يُرسل أي اسم أو صورة لطفلكم. الصورة خاصة بأسرتكم.
          </p>
          <div className="no-print flex flex-wrap gap-2">
            <a href={image.downloadUrl} download className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-4 font-bold text-primary-foreground hover:bg-primary-strong hover:text-white">
              <Download className="h-4 w-4" aria-hidden /> {copy.download}
            </a>
            <Button variant="outline" onClick={() => printElement(sheetRef.current)}>
              <Printer className="h-4 w-4" aria-hidden /> {copy.print}
            </Button>
            {enabled && (
              <Button variant="ghost" onClick={() => confirm("رسم صورة جديدة بدل الحالية؟") && gen.mutate()}>
                <RefreshCw className="h-4 w-4" aria-hidden /> رسم جديد
              </Button>
            )}
            <Button variant="ghost" onClick={() => confirm("حذف الصورة نهائيًا؟ يبقى النشاط كما هو.") && del.mutate()} loading={del.isPending}>
              <Trash2 className="h-4 w-4" aria-hidden /> حذف الصورة
            </Button>
          </div>
        </div>
      ) : (
        <Card className="flex flex-col items-start gap-3 p-5">
          <p className="flex items-center gap-2 text-muted-foreground">
            <ImageIcon className="h-5 w-5" aria-hidden />
            {kind === "coloring"
              ? "نرسم لكم ورقة تلوين أصلية بالأبيض والأسود بخطوط سميكة، جاهزة للطباعة على A4."
              : "نرسم لكم صورة مرجعية بسيطة لفكرة البناء، مع القطع والخطوات للطباعة."}
          </p>
          <Button onClick={() => gen.mutate()}>{copy.create}</Button>
          <p className="text-xs text-muted-foreground">نرسل لخدمة الرسم موضوع النشاط والعمر التقريبي فقط.</p>
        </Card>
      )}

      {gen.error && !gen.isPending && (
        <Alert
          tone={(gen.error as ApiError).code === "IMAGE_LIMIT" || (gen.error as ApiError).code === "IMAGES_NOT_CONFIGURED" ? "warning" : "error"}
          title="لم نتمكن من رسم الصورة"
          action={
            enabled &&
            (gen.error as ApiError).code !== "IMAGE_LIMIT" && (
              <Button size="sm" variant="outline" onClick={() => gen.mutate()}>
                <RefreshCw className="h-4 w-4" aria-hidden /> إعادة المحاولة
              </Button>
            )
          }
        >
          {(gen.error as ApiError).message}
        </Alert>
      )}
      {del.error && <Alert tone="error">{(del.error as ApiError).message}</Alert>}
      {image && kind === "coloring" && <p className="text-xs text-muted-foreground">مقاس الصفحة {num(image.width)}×{num(image.height)} بكسل (A4).</p>}
    </section>
  );
}
