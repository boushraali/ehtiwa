import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Trash2 } from "lucide-react";
import { api, ApiError } from "../../lib/api";
import { useMe, useStatus, useTitle } from "../../lib/hooks";
import { Alert, Button, Card, ChipGroup, Dialog, Field, PageHeader, Spinner, fieldError } from "../../components/ui";

const FAMILY_AVATARS = ["🌱", "🌿", "🌸", "🌻", "🌴", "🐪", "🦅", "⭐", "🌙", "🏡", "🎨", "📚"];

export default function Settings() {
  useTitle("إعدادات الأسرة والخصوصية");
  const me = useMe();
  if (me.isLoading || !me.data?.family) return <Spinner />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="إعدادات الأسرة والخصوصية" subtitle="تحكموا في كيفية ظهور أسرتكم، وفي بياناتكم بالكامل." />
      <FamilyCard />
      <PrivacyCard />
      <ServicesCard />
      <PasswordCard />
      <DataCard />
    </div>
  );
}

function FamilyCard() {
  const me = useMe();
  const qc = useQueryClient();
  const [pseudonym, setPseudonym] = useState(me.data!.family!.pseudonym);
  const [avatar, setAvatar] = useState(me.data!.family!.avatar);
  const save = useMutation({ mutationFn: () => api.patch("/api/family", { pseudonym, avatar }), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 className="text-lg font-extrabold">ملف الأسرة في المجتمع</h2>
        <Field label="الاسم المستعار للأسرة" hint="هذا كل ما يظهر للآخرين مع المستوى والشارة. لا تستخدموا أسماء الأطفال." error={fieldError(save.error, "pseudonym")}>
          {(p) => <input {...p} className="field-input" maxLength={40} value={pseudonym} onChange={(e) => setPseudonym(e.target.value)} />}
        </Field>
        <ChipGroup legend="رمز الأسرة" options={FAMILY_AVATARS.map((a) => ({ value: a, label: <span className="text-xl">{a}</span> }))} value={avatar} onChange={(v) => setAvatar((v as string) ?? "🌱")} />
        {save.isSuccess && <Alert tone="success">تم الحفظ.</Alert>}
        {save.error && <Alert tone="error">{(save.error as ApiError).message}</Alert>}
        <Button type="submit" className="self-start" loading={save.isPending}>
          حفظ
        </Button>
      </form>
    </Card>
  );
}

function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-border p-4">
      <span>
        <span className="block font-bold">{label}</span>
        <span className="text-sm text-muted-foreground">{hint}</span>
      </span>
      <input type="checkbox" role="switch" className="mt-1 h-6 w-6 accent-[var(--color-primary-strong)]" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function PrivacyCard() {
  const me = useMe();
  const qc = useQueryClient();
  const s = me.data!.settings!;
  const save = useMutation({ mutationFn: (patch: Partial<typeof s>) => api.patch("/api/family/settings", patch), onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }) });
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-lg font-extrabold">الخصوصية</h2>
      <Alert tone="info">كل الأنشطة والذكريات والصور خاصة افتراضيًا ولا تُنشر تلقائيًا أبدًا. النشر العام يتم لكل نشاط على حدة بعد المعاينة والتأكيد.</Alert>
      <Toggle
        label="المشاركة في مجتمع احتواء"
        hint="عند الإيقاف لا يمكن نشر منشورات أو تعليقات جديدة من حسابكم."
        checked={s.communityEnabled}
        disabled={save.isPending}
        onChange={(v) => save.mutate({ communityEnabled: v })}
      />
      <Toggle
        label="قصص الذكريات لمدة ٢٤ ساعة"
        hint="تظهر ذكرى كل نشاط جديد كقصة لأسرتكم فقط لمدة يوم (عند فتح مستوى «جذور المودة»)."
        checked={s.storiesEnabled}
        disabled={save.isPending}
        onChange={(v) => save.mutate({ storiesEnabled: v })}
      />
      {save.error && <Alert tone="error">{(save.error as ApiError).message}</Alert>}
    </Card>
  );
}

/** Honest status of external services (never claims something works if it isn't configured). */
function ServicesCard() {
  const s = useStatus();
  if (!s.data) return null;
  const row = (label: string, ok: boolean, okText: string, offText: string) => (
    <li className="flex items-start gap-2">
      <span aria-hidden>{ok ? "🟢" : "⚪"}</span>
      <span>
        <span className="font-bold">{label}: </span>
        {ok ? okText : offText}
      </span>
    </li>
  );
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-lg font-extrabold">الخدمات المرتبطة</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {row("توليد الأنشطة والملخصات", s.data.ai.activityGeneration, `مفعّل (${s.data.ai.model}). نرسل أعمارًا واهتمامات وأرقامًا مجهولة فقط.`, "غير مفعّل على هذا الخادم.")}
        {row("رسم أوراق التلوين وصور البناء", s.data.images.enabled, `مفعّل (${s.data.images.model}). نرسل موضوع النشاط والعمر التقريبي فقط.`, "غير مفعّل على هذا الخادم.")}
        {row("المراجعة الآلية للنصوص", s.data.moderation.automatic, "مفعّلة، وأي مؤشر يُحال لمراجع بشري.", "غير مفعّلة — تُراجع المنشورات والتعليقات يدويًا قبل ظهورها.")}
        {row("تخزين الصور", true, s.data.storage === "oci" ? "مساحة تخزين خاصة مع روابط مؤقتة." : "تخزين محلي (بيئة تطوير).", "")}
      </ul>
    </Card>
  );
}

function PasswordCard() {
  const [f, setF] = useState({ current: "", next: "" });
  const save = useMutation({ mutationFn: () => api.post("/api/account/password", f), onSuccess: () => setF({ current: "", next: "" }) });
  return (
    <Card className="p-5">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <h2 className="text-lg font-extrabold">كلمة المرور</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="كلمة المرور الحالية">{(p) => <input {...p} type="password" autoComplete="current-password" dir="ltr" className="field-input" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />}</Field>
          <Field label="كلمة المرور الجديدة" hint="١٠ أحرف على الأقل." error={fieldError(save.error, "next")}>
            {(p) => <input {...p} type="password" autoComplete="new-password" dir="ltr" className="field-input" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />}
          </Field>
        </div>
        {save.isSuccess && <Alert tone="success">تم تغيير كلمة المرور وتسجيل الخروج من الأجهزة الأخرى.</Alert>}
        {save.error && <Alert tone="error">{(save.error as ApiError).message}</Alert>}
        <Button type="submit" variant="outline" className="self-start" loading={save.isPending}>
          تغيير كلمة المرور
        </Button>
      </form>
    </Card>
  );
}

function DataCard() {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmText, setConfirmText] = useState("");
  const qc = useQueryClient();
  const nav = useNavigate();
  const del = useMutation({
    mutationFn: () => api.del("/api/account", { password, confirm: confirmText }),
    onSuccess: () => {
      qc.clear();
      nav("/", { replace: true });
    },
  });
  useEffect(() => {
    if (!open) {
      setPassword("");
      setConfirmText("");
      del.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <Card className="flex flex-col gap-3 p-5">
      <h2 className="text-lg font-extrabold">بياناتكم</h2>
      <div className="flex flex-wrap gap-2">
        <a href="/api/account/export" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-white px-4 font-bold hover:bg-primary-soft" download>
          <Download className="h-4 w-4" aria-hidden /> تنزيل نسخة من بياناتنا
        </a>
        <Button variant="danger" onClick={() => setOpen(true)}>
          <Trash2 className="h-4 w-4" aria-hidden /> حذف الحساب وكل البيانات
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">يمكنكم أيضًا حذف أي صورة أو ذكرى منفردة من صفحة النشاط أو الأرشيف.</p>
      <Dialog open={open} onClose={() => setOpen(false)} title="حذف الحساب نهائيًا">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            del.mutate();
          }}
        >
          <Alert tone="error" title="لا يمكن التراجع عن هذا الإجراء">
            سيُحذف حساب الأسرة وملفات الأطفال والأنشطة والاستبيانات والذكريات والصور والنقاط والمنشورات والتعليقات نهائيًا.
          </Alert>
          <Field label="كلمة المرور">{(p) => <input {...p} type="password" autoComplete="current-password" dir="ltr" className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="اكتبوا كلمة «احذف» للتأكيد">{(p) => <input {...p} className="field-input" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} />}</Field>
          {del.error && <Alert tone="error">{(del.error as ApiError).message}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={confirmText !== "احذف" || !password} loading={del.isPending}>
              حذف نهائي
            </Button>
            <Button variant="outline" onClick={() => setOpen(false)}>
              إلغاء
            </Button>
          </div>
        </form>
      </Dialog>
    </Card>
  );
}
