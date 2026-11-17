import { useState, type ReactNode } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { BarChart3, BookOpen, Home, Images, LogOut, Menu, Settings, ShieldCheck, Sparkles, Users, X } from "lucide-react";
import { api } from "../lib/api";
import { useMe } from "../lib/hooks";
import { LevelBadge } from "./LevelBadge";
import { Spinner, buttonClass, cx } from "./ui";

export function Logo({ className = "h-10" }: { className?: string }) {
  return <img src="/images/ehtiwa-logo.png" alt="احتواء" className={cx("w-auto", className)} width={1206} height={487} />;
}

function SkipLink() {
  return (
    <a href="#main" className="skip-link">
      انتقل إلى المحتوى
    </a>
  );
}

const publicLinks = [
  { to: "/how-it-works", label: "كيف تعمل احتواء؟" },
  { to: "/levels", label: "مستويات الأسرة" },
  { to: "/app/community", label: "مجتمع احتواء" },
];

export function PublicLayout() {
  const { data: me } = useMe();
  const [open, setOpen] = useState(false);
  const signedIn = !!me?.user;
  return (
    <div className="flex min-h-dvh flex-col">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <Link to="/" aria-label="احتواء — الصفحة الرئيسية">
            <Logo className="h-10 md:h-11" />
          </Link>
          <nav aria-label="القائمة الرئيسية" className="hidden items-center gap-1 md:flex">
            {publicLinks.map((l) => (
              <NavLink key={l.to} to={l.to} className={({ isActive }) => cx("rounded-lg px-3 py-2 font-medium hover:bg-muted", isActive && "text-primary-ink")}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            {signedIn ? (
              <Link to="/app" className={buttonClass("primary")}>
                لوحة الأسرة
              </Link>
            ) : (
              <>
                <Link to="/login" className={buttonClass("ghost")}>
                  تسجيل الدخول
                </Link>
                <Link to="/register" className={buttonClass("primary")}>
                  ابدأ رحلتكم
                </Link>
              </>
            )}
          </div>
          <button className="rounded-lg p-2 md:hidden" aria-expanded={open} aria-controls="mobile-nav" aria-label={open ? "إغلاق القائمة" : "فتح القائمة"} onClick={() => setOpen((o) => !o)}>
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
        {open && (
          <nav id="mobile-nav" aria-label="القائمة" className="flex flex-col gap-1 border-t border-border px-4 py-3 md:hidden">
            {publicLinks.map((l) => (
              <Link key={l.to} to={l.to} className="rounded-lg px-3 py-2.5 hover:bg-muted" onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            ))}
            <Link to={signedIn ? "/app" : "/register"} className={buttonClass("primary", "md", "mt-2")} onClick={() => setOpen(false)}>
              {signedIn ? "لوحة الأسرة" : "ابدأ رحلتكم"}
            </Link>
            {!signedIn && (
              <Link to="/login" className={buttonClass("outline")} onClick={() => setOpen(false)}>
                تسجيل الدخول
              </Link>
            )}
          </nav>
        )}
      </header>
      <main id="main" className="flex-1">
        <Outlet />
      </main>
      <Footer />
    </div>
  );
}

function Footer() {
  return (
    <footer className="mt-16 border-t border-border bg-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <Logo className="h-9" />
          <p className="text-sm text-muted-foreground">وقت الأسرة، ذكرى لكل لحظة.</p>
        </div>
        <nav aria-label="روابط التذييل" className="flex flex-wrap gap-4 text-sm">
          <Link to="/how-it-works" className="hover:text-primary-ink">
            كيف تعمل احتواء؟
          </Link>
          <Link to="/privacy" className="hover:text-primary-ink">
            الخصوصية وحماية الطفل
          </Link>
          <Link to="/levels" className="hover:text-primary-ink">
            مستويات الأسرة
          </Link>
        </nav>
      </div>
    </footer>
  );
}

const appLinks = [
  { to: "/app", label: "الرئيسية", Icon: Home, end: true },
  { to: "/app/activity", label: "نشاط جديد", Icon: Sparkles },
  { to: "/app/library", label: "المكتبة", Icon: BookOpen },
  { to: "/app/memories", label: "الذكريات", Icon: Images },
  { to: "/app/community", label: "المجتمع", Icon: Users },
  { to: "/app/report", label: "ملخصنا", Icon: BarChart3 },
];

export function AppLayout() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const logout = async () => {
    await api.post("/api/auth/logout").catch(() => {});
    qc.clear();
    navigate("/");
  };
  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <SkipLink />
      <header className="sticky top-0 z-30 border-b border-border/70 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5">
          <Link to="/app" aria-label="لوحة الأسرة">
            <Logo className="h-9" />
          </Link>
          <nav aria-label="أقسام التطبيق" className="hidden items-center gap-1 lg:flex">
            {appLinks.map(({ to, label, end }) => (
              <NavLink key={to} to={to} end={end} className={({ isActive }) => cx("rounded-lg px-3 py-2 text-sm font-bold hover:bg-muted", isActive && "bg-primary-soft text-primary-foreground")}>
                {label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1">
            {me?.progress && (
              <Link to="/app/levels" className="hidden items-center gap-2 rounded-xl px-2 py-1 hover:bg-muted sm:flex" aria-label="مستوى الأسرة والنقاط">
                <LevelBadge levelId={me.progress.levelId} size={32} />
                <span className="text-sm font-bold">{me.progress.points} نقطة</span>
              </Link>
            )}
            {(me?.user?.role === "admin" || me?.user?.role === "moderator") && (
              <NavLink
                to="/admin"
                className="flex items-center gap-1.5 rounded-xl bg-primary-soft px-3 py-2 text-sm font-bold text-primary-ink ring-1 ring-primary/40 hover:bg-primary hover:text-primary-foreground"
              >
                <ShieldCheck className="h-5 w-5" aria-hidden />
                <span>{me?.user?.role === "admin" ? "لوحة المدير" : "لوحة المراجعة"}</span>
              </NavLink>
            )}
            <NavLink to="/app/settings" className="rounded-lg p-2 hover:bg-muted" aria-label="إعدادات الأسرة والخصوصية" title="الإعدادات">
              <Settings className="h-5 w-5" aria-hidden />
            </NavLink>
            <button onClick={logout} className="rounded-lg p-2 hover:bg-muted" aria-label="تسجيل الخروج" title="تسجيل الخروج">
              <LogOut className="h-5 w-5" aria-hidden />
            </button>
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:py-8">
        <Outlet />
      </main>
      {/* Bottom navigation on phones/tablets */}
      <nav aria-label="التنقل السفلي" className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-white/95 backdrop-blur lg:hidden">
        <ul className="mx-auto grid max-w-xl grid-cols-6">
          {appLinks.map(({ to, label, Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                className={({ isActive }) => cx("flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-bold", isActive ? "text-primary-ink" : "text-muted-foreground")}
              >
                <Icon className="h-5 w-5" aria-hidden />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

export function RequireAuth({ children, admin }: { children: ReactNode; admin?: boolean }) {
  const { data, isLoading } = useMe();
  const loc = useLocation();
  if (isLoading) return <Spinner />;
  if (!data?.user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname + loc.search)}`} replace />;
  // UI convenience only — every admin/moderator API call is re-checked on the server.
  if (admin && data.user.role !== "admin" && data.user.role !== "moderator") return <Navigate to="/app" replace />;
  return <>{children}</>;
}
