import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { INTERESTS } from "@shared/constants";
import { api, ApiError } from "../../lib/api";
import { useChildren, useTitle } from "../../lib/hooks";
import type { Child } from "../../lib/types";
import { years } from "../../lib/format";
import { Alert, Button, Card, ChipGroup, Dialog, EmptyState, ErrorState, Field, LinkButton, PageHeader, Pill, Spinner, fieldError } from "../../components/ui";

const AVATARS = ["🧒", "👧", "👦", "👶", "🧕", "🦁", "🐪", "🦅", "🐢", "🌟", "🚀", "🌼"];

export default function Children() {
  useTitle("ملفات الأطفال");
  const [params] = useSearchParams();
  const kids = useChildren();
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Child | "new" | null>(null);
  const [deleting, setDeleting] = useState<Child | null>(null);
  const del = useMutation({
    mutationFn: (id: string) => api.del(`/api/children/${id}`),
    onSuccess: () => {
      setDeleting(null);
      qc.invalidateQueries({ queryKey: ["children"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
  });

  return (
    <div>
      <PageHeader
        title="ملفات الأطفال"
        subtitle="ملف مستقل لكل طفل يتضمن العمر والاهتمامات لاقتراح أنشطة مناسبة. هذه البيانات خاصة بأسرتكم، ولا تظهر في المجتمع ولا تُرسل أسماؤها لأي نموذج ذكاء اصطناعي."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden /> إضافة طفل
          </Button>
        }
      />
      {params.get("welcome") && (
        <Alert tone="success" title="تم إنشاء حساب أسرتكم 🎉" className="mb-6" action={<LinkButton to="/app" variant="outline" size="sm">تخطّي الآن</LinkButton>}>
          ابدؤوا بإضافة ملف طفل واحد على الأقل. يكفي اسم مختصر أو لقب، وسنة الميلاد، واهتمامات قليلة.
        </Alert>
      )}
      {kids.isLoading ? (
        <Spinner />
      ) : kids.error ? (
        <ErrorState error={kids.error} onRetry={() => kids.refetch()} />
      ) : !kids.data?.length ? (
        <EmptyState emoji="👧🧒" title="لم تُضف ملفات أطفال بعد" action={<Button onClick={() => setEditing("new")}>إضافة أول طفل</Button>}>
          يمكنكم أيضًا توليد الأنشطة بتحديد العمر يدويًا دون إنشاء ملف.
        </EmptyState>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kids.data.map((k) => (
            <Card as="li" key={k.id} className="flex flex-col gap-3 p-5">
              <div className="flex items-center gap-3">
                <span className="text-4xl" aria-hidden>
                  {k.avatar}
                </span>
                <div>
                  <h2 className="text-lg font-extrabold">{k.nickname}</h2>
                  <p className="text-sm text-muted-foreground">{years(k.age)}</p>
                </div>
              </div>
              {k.interests.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {k.interests.map((i) => (
                    <Pill key={i} tone="primary">
                      {i}
                    </Pill>
                  ))}
                </div>
              )}
              <div className="mt-auto flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setEditing(k)} aria-label={`تعديل ملف ${k.nickname}`}>
                  <Pencil className="h-4 w-4" aria-hidden /> تعديل
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setDeleting(k)} aria-label={`حذف ملف ${k.nickname}`}>
                  <Trash2 className="h-4 w-4" aria-hidden /> حذف
                </Button>
              </div>
            </Card>
          ))}
        </ul>
      )}

      <Dialog open={!!editing} onClose={() => setEditing(null)} title={editing === "new" ? "إضافة طفل" : "تعديل ملف الطفل"}>
        {editing && <ChildForm child={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}
      </Dialog>

      <Dialog open={!!deleting} onClose={() => setDeleting(null)} title="حذف ملف الطفل">
        <p className="leading-8">
          سيُحذف ملف «{deleting?.nickname}» وربطه بالأنشطة. تبقى سجلات الأنشطة والنقاط كما هي. لا يمكن التراجع عن هذا الإجراء.
        </p>
        {del.error && <Alert tone="error">{(del.error as ApiError).message}</Alert>}
        <div className="mt-4 flex gap-2">
          <Button variant="danger" loading={del.isPending} onClick={() => deleting && del.mutate(deleting.id)}>
            نعم، احذف
          </Button>
          <Button variant="outline" onClick={() => setDeleting(null)}>
            إلغاء
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

function ChildForm({ child, onDone }: { child: Child | null; onDone: () => void }) {
  const qc = useQueryClient();
  const thisYear = new Date().getFullYear();
  const [f, setF] = useState({
    nickname: child?.nickname ?? "",
    birthYear: child?.birthYear ?? thisYear - 5,
    birthMonth: child?.birthMonth ?? null,
    interests: child?.interests ?? [],
    avatar: child?.avatar ?? "🧒",
  });
  const [custom, setCustom] = useState("");
  const save = useMutation({
    mutationFn: () => (child ? api.put(`/api/children/${child.id}`, f) : api.post("/api/children", f)),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["children"] });
      qc.invalidateQueries({ queryKey: ["me"] });
      onDone();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const allInterests = [...new Set([...INTERESTS, ...f.interests])];

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      {save.error && <Alert tone="error">{(save.error as ApiError).message}</Alert>}
      <Field label="الاسم المختصر أو اللقب" hint="يظهر لكم فقط. لا يُرسل لأي خدمة خارجية ولا يظهر في المجتمع." error={fieldError(save.error, "nickname")}>
        {(p) => <input {...p} className="field-input" value={f.nickname} onChange={(e) => setF({ ...f, nickname: e.target.value })} maxLength={30} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="سنة الميلاد" error={fieldError(save.error, "birthYear")}>
          {(p) => (
            <select {...p} className="field-input" value={f.birthYear} onChange={(e) => setF({ ...f, birthYear: Number(e.target.value) })}>
              {Array.from({ length: 15 }, (_, i) => thisYear - i).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="شهر الميلاد" optional hint="لحساب العمر بدقة أكبر.">
          {(p) => (
            <select {...p} className="field-input" value={f.birthMonth ?? ""} onChange={(e) => setF({ ...f, birthMonth: e.target.value ? Number(e.target.value) : null })}>
              <option value="">—</option>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <ChipGroup legend="رمز الملف" options={AVATARS.map((a) => ({ value: a, label: <span className="text-xl">{a}</span> }))} value={f.avatar} onChange={(v) => setF({ ...f, avatar: (v as string) ?? "🧒" })} />
      <ChipGroup legend="الاهتمامات" multiple optional options={allInterests.map((i) => ({ value: i, label: i }))} value={f.interests} onChange={(v) => setF({ ...f, interests: (v as string[]) ?? [] })} />
      <div className="flex gap-2">
        <input className="field-input" placeholder="اهتمام آخر…" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="إضافة اهتمام آخر" maxLength={30} />
        <Button
          variant="outline"
          onClick={() => {
            const v = custom.trim();
            if (v && !f.interests.includes(v)) setF({ ...f, interests: [...f.interests, v] });
            setCustom("");
          }}
        >
          إضافة
        </Button>
      </div>
      <Button type="submit" size="lg" loading={save.isPending}>
        {child ? "حفظ التعديلات" : "إضافة الطفل"}
      </Button>
    </form>
  );
}
