import { useRef, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BookOpen, FileSearch, RefreshCw, Trash2, Upload } from "lucide-react";
import { api, ApiError, qs } from "../lib/api";
import type { ReferenceBook } from "../lib/types";
import { num, relative } from "../lib/format";
import { Alert, Button, Card, Dialog, EmptyState, ErrorState, Field, Pill, Spinner } from "../components/ui";

interface ListResponse {
  books: ReferenceBook[];
  ocr: { configured: boolean; model: string | null };
  pricing: { input: number; output: number };
}

const STATUS: Record<ReferenceBook["status"], { label: string; tone: "primary" | "sun" | "danger" | "blue" | "muted" }> = {
  uploaded: { label: "تم الرفع", tone: "muted" },
  needs_ocr: { label: "يحتاج OCR", tone: "sun" },
  processing: { label: "قيد المعالجة", tone: "blue" },
  ready: { label: "جاهز للاستخدام", tone: "primary" },
  failed: { label: "تعذّرت المعالجة", tone: "danger" },
};

/** «مكتبة المراجع»: reviewers upload books that grounded activities may draw on. Never public. */
export default function AdminReferences() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "references"],
    queryFn: () => api.get<ListResponse>("/api/admin/references"),
    // Poll while a book is being processed.
    refetchInterval: (query) => (query.state.data?.books.some((b) => b.processing || b.status === "processing") ? 4000 : false),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin", "references"] });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const data = q.data!;
  return (
    <div className="flex flex-col gap-5">
      <Alert tone="info" title="كيف تُستخدم المراجع؟">
        عند اختيار ولي الأمر «نشاط مستند إلى مرجع» نبحث في مقاطع الكتب الجاهزة هنا، ونرسل المقاطع المرتبطة فقط (لا الكتاب كاملًا) إلى نموذج الذكاء الاصطناعي، ونعرض اسم الكتاب ورقم الصفحة تحت النشاط. الملفات والنصوص
        المستخرجة خاصة بفريق المراجعة ولا تُعرض للعامة.
      </Alert>
      {!data.ocr.configured && (
        <Alert tone="warning" title="استخراج النص (OCR) غير مفعّل">
          الكتب المصوّرة أو ذات الترميز القديم تحتاج <code dir="ltr">GEMINI_API_KEY</code> على الخادم. يمكن رفعها الآن، لكنها لن تصبح جاهزة قبل ضبط المفتاح.
        </Alert>
      )}
      <UploadForm onDone={refresh} />
      {data.books.length === 0 ? (
        <EmptyState emoji="📚" title="لا توجد كتب مرجعية بعد" />
      ) : (
        <ul className="flex flex-col gap-4">
          {data.books.map((b) => (
            <BookCard key={b.id} book={b} ocr={data.ocr} pricing={data.pricing} onChange={refresh} />
          ))}
        </ul>
      )}
    </div>
  );
}

function UploadForm({ onDone }: { onDone: () => void }) {
  const [meta, setMeta] = useState({ title: "", publisher: "", ageMin: 3, ageMax: 6 });
  const file = useRef<HTMLInputElement>(null);
  const up = useMutation({
    mutationFn: () => {
      const f = new FormData();
      // Text fields first: the server reads them before the file stream.
      f.append("title", meta.title);
      f.append("publisher", meta.publisher);
      f.append("ageMin", String(meta.ageMin));
      f.append("ageMax", String(meta.ageMax));
      f.append("file", file.current!.files![0]);
      return api.upload("/api/admin/references", f);
    },
    onSuccess: () => {
      setMeta({ title: "", publisher: "", ageMin: 3, ageMax: 6 });
      if (file.current) file.current.value = "";
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!file.current?.files?.length || meta.title.trim().length < 2) return;
    up.mutate();
  };
  return (
    <Card as="section" className="flex flex-col gap-4 p-5">
      <h3 className="flex items-center gap-2 text-lg font-extrabold">
        <Upload className="h-5 w-5" aria-hidden /> إضافة مرجع (PDF أو DOCX أو TXT)
      </h3>
      <form className="grid gap-4 md:grid-cols-2" onSubmit={submit}>
        <Field label="اسم الكتاب">{(p) => <input {...p} className="field-input" value={meta.title} maxLength={200} onChange={(e) => setMeta({ ...meta, title: e.target.value })} />}</Field>
        <Field label="الناشر" optional>
          {(p) => <input {...p} className="field-input" value={meta.publisher} maxLength={200} onChange={(e) => setMeta({ ...meta, publisher: e.target.value })} />}
        </Field>
        <div className="flex gap-3">
          <Field label="من عمر">
            {(p) => <input {...p} type="number" min={1} max={18} className="field-input" value={meta.ageMin} onChange={(e) => setMeta({ ...meta, ageMin: Number(e.target.value) })} />}
          </Field>
          <Field label="إلى عمر">
            {(p) => <input {...p} type="number" min={1} max={18} className="field-input" value={meta.ageMax} onChange={(e) => setMeta({ ...meta, ageMax: Number(e.target.value) })} />}
          </Field>
        </div>
        <Field label="ملف المرجع" hint="PDF أو DOCX أو TXT. نتحقق من نوع الملف الفعلي وحجمه، ويُحفظ في التخزين الخاص.">
          {(p) => <input {...p} ref={file} type="file" accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" className="field-input" />}
        </Field>
        {up.error && <Alert tone="error" className="md:col-span-2">{(up.error as ApiError).message}</Alert>}
        <div className="md:col-span-2">
          <Button type="submit" loading={up.isPending}>
            رفع وفحص النص
          </Button>
          {up.isPending && <span className="ms-3 text-sm text-muted-foreground">نفحص طبقة النص في الصفحات… قد يستغرق ذلك دقيقة.</span>}
        </div>
      </form>
    </Card>
  );
}

function BookCard({ book: b, ocr, pricing, onChange }: { book: ReferenceBook; ocr: ListResponse["ocr"]; pricing: ListResponse["pricing"]; onChange: () => void }) {
  const [confirmOcr, setConfirmOcr] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [preview, setPreview] = useState(false);
  const replaceInput = useRef<HTMLInputElement>(null);
  const process = useMutation({ mutationFn: () => api.post(`/api/admin/references/${b.id}/process`), onSuccess: () => (setConfirmOcr(false), onChange()) });
  const remove = useMutation({ mutationFn: () => api.del(`/api/admin/references/${b.id}`), onSuccess: () => (setConfirmDelete(false), onChange()) });
  const replace = useMutation({
    mutationFn: (f: File) => {
      const fd = new FormData();
      fd.append("file", f);
      return api.upload(`/api/admin/references/${b.id}/replace`, fd);
    },
    onSuccess: onChange,
  });
  const busy = b.processing || b.status === "processing";
  const st = STATUS[busy ? "processing" : b.status];
  const done = b.pagesTextLayer + b.pagesOcr;
  const err = (process.error || remove.error || replace.error) as ApiError | null;

  return (
    <Card as="li" className="flex flex-col gap-3 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen className="h-5 w-5 text-primary-ink" aria-hidden />
        <span className="text-lg font-extrabold">{b.title}</span>
        <Pill tone={st.tone}>{st.label}</Pill>
        <Pill>
          أعمار {num(b.ageMin)}–{num(b.ageMax)}
        </Pill>
        <Pill tone="blue">{b.fileType.toUpperCase()}</Pill>
        <span className="text-xs text-muted-foreground">آخر تحديث {relative(b.updatedAt)}</span>
      </div>
      {b.publisher && <p className="text-sm text-muted-foreground">{b.publisher}</p>}
      <ul className="grid gap-2 text-sm sm:grid-cols-3">
        <li className="rounded-lg bg-muted p-2">
          {b.fileType === "pdf" ? "الصفحات" : "الأقسام"}: {num(b.pageCount)}
        </li>
        <li className="rounded-lg bg-muted p-2">
          {b.fileType === "pdf" ? `نص مستخرج: ${num(done)} صفحة (${num(b.pagesTextLayer)} من طبقة النص، ${num(b.pagesOcr)} بالـ OCR)` : `نص مستخرج من ${num(done)} قسم (بلا أرقام صفحات؛ يُستشهد بعنوان القسم)`}
        </li>
        <li className="rounded-lg bg-muted p-2">
          مقاطع للبحث: {num(b.chunkCount)}
          {b.pagesDuplicate > 0 && ` · ${num(b.pagesDuplicate)} صفحات مكررة مستبعدة`}
        </li>
      </ul>
      {busy && (
        <div className="flex flex-col gap-1" aria-live="polite">
          <progress className="w-full" max={b.pageCount} value={done} aria-label="تقدم المعالجة" />
          <span className="text-sm text-muted-foreground">
            نعالج الصفحات… {num(done)} من {num(b.pageCount)}
          </span>
        </div>
      )}
      {!busy && b.status === "needs_ocr" && (
        <Alert tone="warning" title={`${num(b.pagesPending)} صفحة تحتاج استخراج نص بالـ OCR`}>
          نص هذه الصفحات غير قابل للاستخراج مباشرة (صفحات ممسوحة ضوئيًا أو بخط عربي قديم الترميز). المعالجة تُرسل صفحات الكتاب فقط إلى Gemini، مرة واحدة.
        </Alert>
      )}
      {b.error && !busy && <Alert tone="error">{b.error}</Alert>}
      {err && <Alert tone="error">{err.message}</Alert>}

      <div className="flex flex-wrap gap-2">
        {!busy && (b.status === "needs_ocr" || b.status === "failed") && b.pagesPending > 0 && (
          <Button size="sm" onClick={() => setConfirmOcr(true)} disabled={!ocr.configured}>
            <RefreshCw className="h-4 w-4" aria-hidden /> معالجة بالـ OCR
          </Button>
        )}
        {b.chunkCount > 0 && (
          <Button size="sm" variant="outline" onClick={() => setPreview(true)}>
            <FileSearch className="h-4 w-4" aria-hidden /> مراجعة المقاطع
          </Button>
        )}
        <a className="inline-flex min-h-9 items-center rounded-xl border border-border bg-white px-3 text-sm font-bold hover:bg-primary-soft" href={`/api/admin/references/${b.id}/file`} target="_blank" rel="noreferrer">
          عرض الملف
        </a>
        <Button size="sm" variant="outline" disabled={busy} loading={replace.isPending} onClick={() => replaceInput.current?.click()}>
          استبدال الملف
        </Button>
        <input
          ref={replaceInput}
          type="file"
          accept=".pdf,.docx,.txt"
          className="sr-only"
          aria-label="اختيار ملف بديل"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) replace.mutate(f);
            e.target.value = "";
          }}
        />
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>
          <Trash2 className="h-4 w-4" aria-hidden /> حذف
        </Button>
      </div>

      <Dialog open={confirmOcr} onClose={() => setConfirmOcr(false)} title="تأكيد المعالجة بالـ OCR">
        <div className="flex flex-col gap-3">
          {b.ocrEstimate && (
            <p className="leading-7">
              سنعالج <strong>{num(b.ocrEstimate.pages)}</strong> صفحة باستخدام <code dir="ltr">{ocr.model}</code>. التقدير: نحو {num(b.ocrEstimate.inputTokens)} رمز إدخال و{num(b.ocrEstimate.outputTokens)} رمز إخراج،
              أي قرابة <strong dir="ltr">${b.ocrEstimate.usd}</strong> مرة واحدة (بافتراض {pricing.input}$ لكل مليون رمز إدخال و{pricing.output}$ لكل مليون رمز إخراج — تحققوا من الأسعار الحالية في حساب Google AI Studio).
            </p>
          )}
          <p className="text-sm text-muted-foreground">تُرسل صفحات الكتاب فقط، ولا تُرسل أي بيانات أسر أو أطفال. الصفحات المكتملة لا تُعالج مرة أخرى عند إعادة المحاولة.</p>
          <Button onClick={() => process.mutate()} loading={process.isPending}>
            ابدأ المعالجة
          </Button>
        </div>
      </Dialog>

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)} title="حذف الكتاب">
        <div className="flex flex-col gap-3">
          <p>سيُحذف الملف وكل الصفحات والمقاطع المستخرجة وفهرس البحث. الأنشطة التي وُلّدت سابقًا تبقى مع ذكر مصدرها.</p>
          <Button variant="danger" onClick={() => remove.mutate()} loading={remove.isPending}>
            حذف نهائي
          </Button>
        </div>
      </Dialog>

      {preview && <PassagesDialog bookId={b.id} fileType={b.fileType} onClose={() => setPreview(false)} />}
    </Card>
  );
}

function PassagesDialog({ bookId, fileType, onClose }: { bookId: string; fileType: ReferenceBook["fileType"]; onClose: () => void }) {
  const unit = fileType === "pdf" ? "صفحة" : "قسم";
  const [page, setPage] = useState("");
  const q = useQuery({
    queryKey: ["admin", "references", bookId, "passages", page],
    queryFn: () => api.get<{ passages: { page: number; section: string | null; text: string }[] }>(`/api/admin/references/${bookId}/passages${qs({ page: page || undefined })}`),
  });
  return (
    <Dialog open onClose={onClose} title="مراجعة المقاطع المستخرجة" wide>
      <div className="flex flex-col gap-3">
        <label className="flex items-center gap-2 text-sm font-bold">
          {unit}
          <input className="field-input w-24" type="number" min={1} value={page} onChange={(e) => setPage(e.target.value)} placeholder="الكل" />
        </label>
        {q.isLoading ? (
          <Spinner />
        ) : (
          <ul className="flex max-h-[60vh] flex-col gap-2 overflow-y-auto">
            {q.data?.passages.map((p, i) => (
              <li key={i} className="rounded-lg bg-muted p-3 text-sm leading-7">
                <p className="mb-1 font-bold">
                  {unit} {num(p.page)}
                  {p.section ? ` · ${p.section}` : ""}
                </p>
                <p className="whitespace-pre-line">{p.text}</p>
              </li>
            ))}
            {q.data && !q.data.passages.length && <li className="text-muted-foreground">لا مقاطع لهذه الصفحة.</li>}
          </ul>
        )}
      </div>
    </Dialog>
  );
}
