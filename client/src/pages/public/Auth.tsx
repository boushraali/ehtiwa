import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "../../lib/api";
import { useTitle } from "../../lib/hooks";
import { Alert, Button, Card, Field, fieldError } from "../../components/ui";
import { Logo } from "../../components/Layout";

function safeNext(n: string | null) {
  return n && n.startsWith("/") && !n.startsWith("//") ? n : "/app";
}

export function Login() {
  useTitle("تسجيل الدخول");
  const [params] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/auth/login", { email, password });
      await qc.invalidateQueries();
      // Staff accounts land on their panel unless they were heading somewhere specific.
      const role = (await api.get<{ user: { role: string } | null }>("/api/me")).user?.role;
      const fallback = role === "admin" || role === "moderator" ? "/admin" : "/app";
      nav(params.get("next") ? safeNext(params.get("next")) : fallback, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="أهلًا بعودتكم" subtitle="سجّلوا الدخول لمتابعة أنشطة أسرتكم.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error != null && <Alert tone="error">{error instanceof ApiError ? error.message : "تعذّر تسجيل الدخول."}</Alert>}
        <Field label="البريد الإلكتروني">{(p) => <input {...p} type="email" autoComplete="email" required className="field-input" value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />}</Field>
        <Field label="كلمة المرور">
          {(p) => <input {...p} type="password" autoComplete="current-password" required className="field-input" value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />}
        </Field>
        <Button type="submit" size="lg" loading={busy}>
          تسجيل الدخول
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          ليس لديكم حساب؟{" "}
          <Link to="/register" className="font-bold text-primary-ink hover:underline">
            أنشئوا حساب أسرة
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

export function Register() {
  useTitle("إنشاء حساب أسرة");
  const nav = useNavigate();
  const qc = useQueryClient();
  const [f, setF] = useState({ displayName: "", pseudonym: "", email: "", password: "", acceptPrivacy: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/auth/register", f);
      await qc.invalidateQueries();
      nav("/app/children?welcome=1", { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="أنشئوا حساب أسرتكم" subtitle="خطوة واحدة، ثم أضيفوا ملفات أطفالكم.">
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {error != null && <Alert tone="error">{error instanceof ApiError ? error.message : "تعذّر إنشاء الحساب."}</Alert>}
        <Field label="اسم ولي الأمر" hint="يظهر لكم فقط داخل الحساب." error={fieldError(error, "displayName")}>
          {(p) => <input {...p} autoComplete="name" className="field-input" value={f.displayName} onChange={set("displayName")} />}
        </Field>
        <Field label="اسم الأسرة المستعار" hint="يظهر في مجتمع احتواء، مثل «أسرة النخلة». لا تستخدموا أسماء الأطفال." error={fieldError(error, "pseudonym")}>
          {(p) => <input {...p} className="field-input" value={f.pseudonym} onChange={set("pseudonym")} placeholder="أسرة النخلة" />}
        </Field>
        <Field label="البريد الإلكتروني" error={fieldError(error, "email")}>
          {(p) => <input {...p} type="email" autoComplete="email" className="field-input" value={f.email} onChange={set("email")} dir="ltr" />}
        </Field>
        <Field label="كلمة المرور" hint="١٠ أحرف على الأقل." error={fieldError(error, "password")}>
          {(p) => <input {...p} type="password" autoComplete="new-password" className="field-input" value={f.password} onChange={set("password")} dir="ltr" />}
        </Field>
        <label className="flex items-start gap-3 rounded-xl bg-muted p-3 text-sm">
          <input type="checkbox" className="mt-1.5 h-5 w-5 accent-[var(--color-primary-strong)]" checked={f.acceptPrivacy} onChange={set("acceptPrivacy")} />
          <span>
            قرأت{" "}
            <Link to="/privacy" target="_blank" className="font-bold text-primary-ink underline">
              كيف تحمي احتواء خصوصية الأطفال
            </Link>{" "}
            وأوافق عليها.
          </span>
        </label>
        {fieldError(error, "acceptPrivacy") && <p className="text-sm text-danger">{fieldError(error, "acceptPrivacy")}</p>}
        <Button type="submit" size="lg" loading={busy}>
          إنشاء الحساب
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          لديكم حساب؟{" "}
          <Link to="/login" className="font-bold text-primary-ink hover:underline">
            سجّلوا الدخول
          </Link>
        </p>
      </form>
    </AuthShell>
  );
}

function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col gap-6 px-4 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Logo className="h-14" />
        <h1 className="text-2xl font-extrabold">{title}</h1>
        <p className="text-muted-foreground">{subtitle}</p>
      </div>
      <Card className="p-5 md:p-6">{children}</Card>
    </div>
  );
}
