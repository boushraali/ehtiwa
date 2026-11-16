import { forwardRef, useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Link, type LinkProps } from "react-router-dom";
import { AlertCircle, CheckCircle2, Info, Loader2, TriangleAlert, X } from "lucide-react";
import { ApiError } from "../lib/api";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export { cx };

type Variant = "primary" | "secondary" | "outline" | "ghost" | "danger" | "sun";
type Size = "sm" | "md" | "lg";

const variants: Record<Variant, string> = {
  primary: "bg-primary text-primary-foreground hover:bg-primary-strong hover:text-white",
  secondary: "bg-secondary text-white hover:bg-secondary-ink",
  outline: "border border-border bg-white text-foreground hover:border-primary-strong hover:bg-primary-soft",
  ghost: "text-foreground hover:bg-muted",
  danger: "bg-danger text-white hover:opacity-90",
  sun: "bg-sun text-sun-ink hover:brightness-95",
};
const sizes: Record<Size, string> = {
  sm: "min-h-9 px-3 text-sm",
  md: "min-h-11 px-4 text-base",
  lg: "min-h-12 px-6 text-base md:text-lg",
};
export const buttonClass = (variant: Variant = "primary", size: Size = "md", extra?: string) =>
  cx(
    "inline-flex items-center justify-center gap-2 rounded-xl font-bold transition disabled:cursor-not-allowed disabled:opacity-60",
    variants[variant],
    sizes[size],
    extra,
  );

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; loading?: boolean }>(
  function Button({ variant, size, loading, className, children, disabled, type = "button", ...rest }, ref) {
    return (
      <button ref={ref} type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
        {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
        {children}
      </button>
    );
  },
);

export function LinkButton({ variant, size, className, ...rest }: LinkProps & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...rest} />;
}

export function Card({ className, children, as: As = "div" }: { className?: string; children: ReactNode; as?: "div" | "section" | "article" | "li" }) {
  return <As className={cx("card", className)}>{children}</As>;
}

export function PageHeader({ title, subtitle, actions, eyebrow }: { title: string; subtitle?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header className="mb-6 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div>
        {eyebrow && <p className="mb-1 text-sm font-bold text-primary-ink">{eyebrow}</p>}
        <h1 className="text-2xl font-extrabold md:text-3xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** Label + control + hint + error, wired with aria attributes. */
export function Field({
  label,
  hint,
  error,
  optional,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="font-bold">
        {label} {optional && <span className="text-sm font-normal text-muted-foreground">(اختياري)</span>}
      </label>
      {children({ id, "aria-describedby": [hintId, errId].filter(Boolean).join(" ") || undefined, "aria-invalid": error ? true : undefined })}
      {hint && (
        <p id={hintId} className="text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={errId} className="flex items-center gap-1 text-sm font-medium text-danger">
          <AlertCircle className="h-4 w-4" aria-hidden /> {error}
        </p>
      )}
    </div>
  );
}

/** A labelled group of toggle chips (radio or checkbox semantics via real inputs). */
export function ChipGroup<T extends string | number>({
  legend,
  options,
  value,
  onChange,
  multiple,
  optional,
  hint,
  error,
}: {
  legend: string;
  options: { value: T; label: ReactNode }[];
  value: T | T[] | null | undefined;
  onChange: (v: T | T[] | null) => void;
  multiple?: boolean;
  optional?: boolean;
  hint?: string;
  error?: string;
}) {
  const name = useId();
  const selected = (v: T) => (multiple ? ((value as T[]) ?? []).includes(v) : value === v);
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-bold">
        {legend} {optional && <span className="text-sm font-normal text-muted-foreground">(اختياري)</span>}
      </legend>
      {hint && <p className="-mt-1 text-sm text-muted-foreground">{hint}</p>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={String(o.value)} className="chip">
            <input
              type={multiple ? "checkbox" : "radio"}
              name={name}
              className="sr-only"
              checked={selected(o.value)}
              onChange={() => {
                if (multiple) {
                  const cur = (value as T[]) ?? [];
                  onChange(cur.includes(o.value) ? cur.filter((x) => x !== o.value) : [...cur, o.value]);
                } else onChange(o.value);
              }}
              onClick={() => {
                // Allow un-selecting an optional single choice.
                if (!multiple && optional && value === o.value) onChange(null);
              }}
            />
            {o.label}
          </label>
        ))}
      </div>
      {error && <p className="text-sm font-medium text-danger">{error}</p>}
    </fieldset>
  );
}

type Tone = "info" | "success" | "warning" | "error";
const tones: Record<Tone, { cls: string; Icon: typeof Info }> = {
  info: { cls: "bg-secondary-soft text-secondary-ink border-secondary/30", Icon: Info },
  success: { cls: "bg-primary-soft text-primary-foreground border-primary/50", Icon: CheckCircle2 },
  warning: { cls: "bg-sun-soft text-sun-ink border-sun/60", Icon: TriangleAlert },
  error: { cls: "bg-danger-soft text-danger border-danger/30", Icon: AlertCircle },
};

export function Alert({ tone = "info", title, children, action, className }: { tone?: Tone; title?: string; children?: ReactNode; action?: ReactNode; className?: string }) {
  const { cls, Icon } = tones[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("flex gap-3 rounded-xl border p-4", cls, className)}>
      <Icon className="mt-1 h-5 w-5 shrink-0" aria-hidden />
      <div className="flex-1">
        {title && <p className="font-bold">{title}</p>}
        {children && <div className="text-sm leading-7">{children}</div>}
        {action && <div className="mt-3">{action}</div>}
      </div>
    </div>
  );
}

export function Spinner({ label = "جارٍ التحميل…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-12 text-muted-foreground">
      <Loader2 className="h-6 w-6 animate-spin text-primary-strong" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof ApiError ? error.message : "حدث خطأ غير متوقع.";
  return (
    <Alert
      tone="error"
      title="تعذّر تحميل البيانات"
      action={
        onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            إعادة المحاولة
          </Button>
        )
      }
    >
      {msg}
    </Alert>
  );
}

export function EmptyState({ emoji = "🌱", title, children, action }: { emoji?: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-border bg-white/60 px-6 py-12 text-center">
      <span className="text-4xl" aria-hidden>
        {emoji}
      </span>
      <h2 className="text-lg font-bold">{title}</h2>
      {children && <div className="max-w-md text-muted-foreground">{children}</div>}
      {action}
    </div>
  );
}

export function Pill({ children, tone = "muted", className }: { children: ReactNode; tone?: "muted" | "primary" | "teal" | "sun" | "blue" | "danger"; className?: string }) {
  const t = {
    muted: "bg-muted text-muted-foreground",
    primary: "bg-primary-soft text-primary-foreground",
    teal: "bg-teal-soft text-teal-ink",
    sun: "bg-sun-soft text-sun-ink",
    blue: "bg-secondary-soft text-secondary-ink",
    danger: "bg-danger-soft text-danger",
  }[tone];
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold", t, className)}>{children}</span>;
}

/** Accessible modal using the native <dialog> element (focus trap + Esc handled by the browser). */
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      className={cx("m-auto w-[calc(100%-2rem)] rounded-2xl border border-border p-0 backdrop:bg-black/40", wide ? "max-w-2xl" : "max-w-lg")}
    >
      {open && (
        <div className="p-5 md:p-6" dir="rtl">
          <div className="mb-4 flex items-start justify-between gap-4">
            <h2 id={titleId} className="text-xl font-extrabold">
              {title}
            </h2>
            <button type="button" onClick={onClose} className="rounded-lg p-1.5 hover:bg-muted" aria-label="إغلاق">
              <X className="h-5 w-5" aria-hidden />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}

export function fieldError(err: unknown, field: string): string | undefined {
  return err instanceof ApiError ? err.details?.fields?.[field] : undefined;
}
