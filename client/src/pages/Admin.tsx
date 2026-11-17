import { lazy, Suspense, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import type { AdminTab } from "./AdminOverview";
import { ShieldCheck } from "lucide-react";
import { REPORT_REASON_LABELS, TEXT_STATUS_LABELS, ACTIVITY_TYPE_LABELS, type ReportReason, type TextStatus, type ActivityType } from "@shared/constants";
import { api, ApiError } from "../lib/api";
import { useMe, useStatus, useTitle } from "../lib/hooks";
import { relative } from "../lib/format";
import { Alert, Button, Card, Dialog, EmptyState, ErrorState, Field, PageHeader, Pill, Spinner, cx } from "../components/ui";

const AdminReferences = lazy(() => import("./AdminReferences"));
const AdminOverview = lazy(() => import("./AdminOverview"));

interface QPost {
  id: string;
  caption: string;
  text_status: TextStatus;
  photo_status: string;
  include_photo: boolean;
  hidden_by_report: boolean;
  hidden_by_admin: boolean;
  moderation_attempts: number;
  created_at: string;
  activity_type: ActivityType | null;
  pseudonym: string;
  photo_url: string | null;
  flags: string[];
}
interface QComment {
  id: string;
  body: string;
  text_status: TextStatus;
  hidden_by_report: boolean;
  moderation_attempts: number;
  created_at: string;
  pseudonym: string;
}
interface QReport {
  id: string;
  target_type: "post" | "comment";
  target_id: string;
  reason: ReportReason;
  details: string | null;
  child_safety: boolean;
  created_at: string;
  target_text: string | null;
}
interface Queue {
  posts: QPost[];
  comments: QComment[];
  reports: QReport[];
  resolved: { id: string; target_type: string; reason: ReportReason; decision: string; action_taken: string; reviewer_note: string; reviewed_at: string; reviewer: Reviewer | null }[];
  history: { id: string; target_type: string; action: string; to_status: string | null; reason: string | null; created_at: string; reviewer: Reviewer | null }[];
}
interface Reviewer {
  name: string;
  role: string;
}
type Pending = { kind: "post" | "comment"; id: string; action: "reject" | "reject_photo" | "delete" } | null;

const ACTION_LABELS: Record<string, string> = {
  approve: "اعتماد ونشر",
  reject: "رفض",
  hide: "إخفاء",
  restore: "إعادة إظهار",
  delete: "حذف",
  approve_photo: "اعتماد الصورة",
  reject_photo: "رفض الصورة",
};
const TARGET_LABELS: Record<string, string> = { post: "منشور", comment: "تعليق", photo: "صورة", report: "بلاغ" };
const ROLE_LABELS: Record<string, string> = { admin: "مدير", moderator: "مشرف" };

export default function Admin() {
  const status = useStatus();
  const me = useMe();
  const isAdmin = me.data?.user?.role === "admin";
  useTitle(isAdmin ? "لوحة المدير" : "لوحة مراجعة المجتمع");
  // The tab lives in the URL (/admin?tab=posts) so a page can be opened directly or bookmarked.
  const [params, setParams] = useSearchParams();
  const allLabels: Record<AdminTab, string> = { overview: "نظرة عامة", reports: "البلاغات", posts: "المنشورات", comments: "التعليقات", log: "سجل القرارات", references: "مكتبة المراجع" };
  // The references tab is admin-only (the server enforces it too); moderators review the community.
  const tabs = (Object.keys(allLabels) as AdminTab[]).filter((k) => k !== "references" || isAdmin);
  const requested = params.get("tab") as AdminTab | null;
  const tab: AdminTab = requested && tabs.includes(requested) ? requested : "overview";
  const setTab = (t: AdminTab) => setParams(t === "overview" ? {} : { tab: t }, { replace: true });
  const q = useQuery({ queryKey: ["admin", "queue"], queryFn: () => api.get<Queue>("/api/admin/queue"), refetchInterval: 30_000 });
  const counts: Partial<Record<AdminTab, number>> = { reports: q.data?.reports.length ?? 0, posts: q.data?.posts.length ?? 0, comments: q.data?.comments.length ?? 0 };
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={isAdmin ? "فريق احتواء · مدير المنصة" : "فريق احتواء · مشرف المجتمع"}
        title={isAdmin ? "لوحة المدير" : "لوحة مراجعة المجتمع"}
        subtitle={
          isAdmin
            ? "إدارة مكتبة المراجع ومراجعة محتوى المجتمع والبلاغات في مكان واحد. يُسجَّل كل قرار باسم المراجع ووقته."
            : "راجعوا البلاغات والمحتوى الذي يحتاج قرارًا بشريًا. يُسجَّل كل قرار باسم المراجع ووقته."
        }
      />
      <div role="tablist" aria-label="أقسام اللوحة" className="flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((k) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={cx("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 font-bold", tab === k ? "border-primary-strong text-primary-ink" : "border-transparent text-muted-foreground")}
          >
            {allLabels[k]} {counts[k] !== undefined && <Pill tone={counts[k] ? "sun" : "muted"}>{counts[k]}</Pill>}
          </button>
        ))}
      </div>
      {["reports", "posts", "comments"].includes(tab) && (
        <>
          {status.data && !status.data.moderation.automatic && (
            <Alert tone="warning" title="الفحص الآلي غير مفعّل">
              لم يُضبط <code dir="ltr">OPENAI_API_KEY</code>، لذلك تبقى كل المنشورات والتعليقات «بانتظار المراجعة» حتى يوافق عليها مراجع.
            </Alert>
          )}
          <Alert tone="info">الفحص الآلي للنصوص أداة مساعدة فقط: قد يخطئ أو يفوّت محتوى، وليس أداة لكشف إساءة الأطفال. الصور لا تُرسل لأي نموذج — راجعوها بأنفسكم.</Alert>
        </>
      )}
      {tab === "overview" ? (
        <div role="tabpanel">
          <Suspense fallback={<Spinner />}>
            <AdminOverview onOpen={setTab} />
          </Suspense>
        </div>
      ) : tab === "references" && isAdmin ? (
        <div role="tabpanel">
          <Suspense fallback={<Spinner />}>
            <AdminReferences />
          </Suspense>
        </div>
      ) : q.isLoading ? (
        <Spinner />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : (
        <div role="tabpanel">
          {tab === "reports" && <Reports items={q.data!.reports} />}
          {tab === "posts" && <Posts items={q.data!.posts} />}
          {tab === "comments" && <Comments items={q.data!.comments} />}
          {tab === "log" && <Log items={q.data!.resolved} history={q.data!.history} />}
        </div>
      )}
    </div>
  );
}

function useAct(url: (id: string) => string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: unknown }) => api.post(url(id), body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin"] }),
  });
}

function Reports({ items }: { items: QReport[] }) {
  const [resolving, setResolving] = useState<QReport | null>(null);
  if (!items.length) return <EmptyState emoji="✅" title="لا بلاغات مفتوحة" />;
  return (
    <>
      <ul className="flex flex-col gap-3">
        {items.map((r) => (
          <Card as="li" key={r.id} className={cx("flex flex-col gap-2 p-4", r.child_safety && "border-danger/50")}>
            <div className="flex flex-wrap items-center gap-2">
              {r.child_safety && <Pill tone="danger">سلامة طفل · مخفي مؤقتًا</Pill>}
              <Pill tone="blue">{r.target_type === "post" ? "منشور" : "تعليق"}</Pill>
              <Pill tone="sun">{REPORT_REASON_LABELS[r.reason]}</Pill>
              <span className="text-xs text-muted-foreground">{relative(r.created_at)}</span>
            </div>
            <blockquote className="rounded-lg bg-muted p-3 leading-7">{r.target_text ?? "(المحتوى محذوف)"}</blockquote>
            {r.details && <p className="text-sm">تفاصيل المبلّغ: {r.details}</p>}
            <Button size="sm" className="self-start" onClick={() => setResolving(r)}>
              اتخاذ قرار وتوثيقه
            </Button>
          </Card>
        ))}
      </ul>
      <ResolveDialog report={resolving} onClose={() => setResolving(null)} />
    </>
  );
}

function ResolveDialog({ report, onClose }: { report: QReport | null; onClose: () => void }) {
  const [decision, setDecision] = useState<"upheld" | "dismissed">("upheld");
  const [action, setAction] = useState<"hide" | "reject" | "restore" | "delete" | "none">("hide");
  const [note, setNote] = useState("");
  const act = useAct((id) => `/api/admin/reports/${id}/resolve`);
  return (
    <Dialog open={!!report} onClose={onClose} title="قرار البلاغ">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ id: report!.id, body: { decision, action, note } }, { onSuccess: () => (setNote(""), onClose()) });
        }}
      >
        <fieldset className="flex flex-col gap-2">
          <legend className="font-bold">القرار</legend>
          <label className="flex items-center gap-2">
            <input type="radio" checked={decision === "upheld"} onChange={() => (setDecision("upheld"), setAction("hide"))} /> البلاغ صحيح
          </label>
          <label className="flex items-center gap-2">
            <input type="radio" checked={decision === "dismissed"} onChange={() => (setDecision("dismissed"), setAction("restore"))} /> البلاغ غير مؤكد — إعادة المحتوى
          </label>
        </fieldset>
        <label className="flex flex-col gap-1 font-bold">
          الإجراء
          <select className="field-input" value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
            <option value="hide">إخفاء المحتوى</option>
            <option value="reject">رفض المحتوى</option>
            <option value="restore">إعادة إظهار المحتوى</option>
            <option value="delete">حذف المحتوى نهائيًا</option>
            <option value="none">بدون إجراء على المحتوى</option>
          </select>
        </label>
        <Field label="توثيق القرار" hint="سبب مختصر يُحفظ في سجل المراجعة.">
          {(p) => <textarea {...p} rows={3} className="field-input" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        {act.error && <Alert tone="error">{(act.error as ApiError).message}</Alert>}
        <Button type="submit" loading={act.isPending} disabled={note.trim().length < 3}>
          حفظ القرار
        </Button>
      </form>
    </Dialog>
  );
}

function Posts({ items }: { items: QPost[] }) {
  const act = useAct((id) => `/api/admin/posts/${id}`);
  const [pending, setPending] = useState<Pending>(null);
  if (!items.length) return <EmptyState emoji="✅" title="لا منشورات بانتظار المراجعة" />;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((p) => (
        <Card as="li" key={p.id} className="flex flex-col gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{p.pseudonym}</span>
            <Pill tone={p.text_status === "needs_review" ? "danger" : "sun"}>{TEXT_STATUS_LABELS[p.text_status]}</Pill>
            {p.include_photo && <Pill tone={p.photo_status === "pending_human" ? "sun" : p.photo_status === "approved" ? "primary" : "danger"}>صورة: {p.photo_status === "pending_human" ? "بانتظار مراجعة بشرية" : p.photo_status === "approved" ? "معتمدة" : "مرفوضة"}</Pill>}
            {p.hidden_by_report && <Pill tone="danger">مخفي ببلاغ</Pill>}
            {p.activity_type && <Pill>{ACTIVITY_TYPE_LABELS[p.activity_type]}</Pill>}
            {p.flags.length > 0 && <Pill tone="danger">مؤشرات: {p.flags.join("، ")}</Pill>}
            {p.text_status === "pending_review" && p.moderation_attempts > 0 && <Pill>تعذّرت المراجعة الآلية ×{p.moderation_attempts}</Pill>}
            <span className="text-xs text-muted-foreground">{relative(p.created_at)}</span>
          </div>
          <p className="whitespace-pre-line rounded-lg bg-muted p-3 leading-7">{p.caption}</p>
          {p.photo_url && <img src={p.photo_url} alt="صورة المنشور للمراجعة" className="max-h-72 w-fit rounded-xl object-contain" />}
          <div className="flex flex-wrap gap-2">
            {p.text_status !== "approved" && (
              <Button size="sm" onClick={() => act.mutate({ id: p.id, body: { action: "approve" } })}>
                اعتماد ونشر
              </Button>
            )}
            {p.text_status !== "rejected" && (
              <Button size="sm" variant="danger" onClick={() => setPending({ kind: "post", id: p.id, action: "reject" })}>
                رفض مع سبب
              </Button>
            )}
            {p.include_photo && p.photo_status === "pending_human" && (
              <>
                <Button size="sm" variant="secondary" onClick={() => act.mutate({ id: p.id, body: { action: "approve_photo" } })}>
                  اعتماد الصورة
                </Button>
                <Button size="sm" variant="outline" onClick={() => setPending({ kind: "post", id: p.id, action: "reject_photo" })}>
                  رفض الصورة مع سبب
                </Button>
              </>
            )}
            {p.hidden_by_admin || p.hidden_by_report ? (
              <Button size="sm" variant="outline" onClick={() => act.mutate({ id: p.id, body: { action: "unhide" } })}>
                إعادة الإظهار
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => act.mutate({ id: p.id, body: { action: "hide" } })}>
                إخفاء
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setPending({ kind: "post", id: p.id, action: "delete" })}>
              حذف
            </Button>
          </div>
        </Card>
      ))}
      {act.error && <Alert tone="error">{(act.error as ApiError).message}</Alert>}
      <ReasonDialog pending={pending} onClose={() => setPending(null)} />
    </ul>
  );
}

function Comments({ items }: { items: QComment[] }) {
  const act = useAct((id) => `/api/admin/comments/${id}`);
  const [pending, setPending] = useState<Pending>(null);
  if (!items.length) return <EmptyState emoji="✅" title="لا تعليقات بانتظار المراجعة" />;
  return (
    <ul className="flex flex-col gap-3">
      {items.map((c) => (
        <Card as="li" key={c.id} className="flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">{c.pseudonym}</span>
            <Pill tone={c.text_status === "needs_review" ? "danger" : "sun"}>{TEXT_STATUS_LABELS[c.text_status]}</Pill>
            {c.hidden_by_report && <Pill tone="danger">مخفي ببلاغ</Pill>}
            <span className="text-xs text-muted-foreground">{relative(c.created_at)}</span>
          </div>
          <p className="rounded-lg bg-muted p-3">{c.body}</p>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => act.mutate({ id: c.id, body: { action: "approve" } })}>
              اعتماد ونشر
            </Button>
            <Button size="sm" variant="danger" onClick={() => setPending({ kind: "comment", id: c.id, action: "reject" })}>
              رفض مع سبب
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPending({ kind: "comment", id: c.id, action: "delete" })}>
              حذف
            </Button>
            {c.hidden_by_report && (
              <Button size="sm" variant="outline" onClick={() => act.mutate({ id: c.id, body: { action: "unhide" } })}>
                إعادة الإظهار
              </Button>
            )}
          </div>
        </Card>
      ))}
      <ReasonDialog pending={pending} onClose={() => setPending(null)} />
    </ul>
  );
}

/** Reject / delete always need a short reason; a rejection reason is shown to the content's owner. */
function ReasonDialog({ pending, onClose }: { pending: Pending; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const act = useAct((id) => `/api/admin/${pending?.kind === "comment" ? "comments" : "posts"}/${id}`);
  const title = pending?.action === "delete" ? "حذف المحتوى" : pending?.action === "reject_photo" ? "رفض الصورة" : "رفض المحتوى";
  return (
    <Dialog open={!!pending} onClose={onClose} title={title}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ id: pending!.id, body: { action: pending!.action, reason } }, { onSuccess: () => (setReason(""), onClose()) });
        }}
      >
        <Field
          label="السبب"
          hint={pending?.action === "delete" ? "يُحفظ في سجل القرارات مع اسمكم ووقت القرار." : "يظهر لصاحب المحتوى، ويُحفظ في سجل القرارات مع اسمكم ووقت القرار. لا تذكروا بيانات شخصية."}
        >
          {(p) => <textarea {...p} rows={3} maxLength={500} className="field-input" value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        {pending?.action === "delete" && <p className="text-sm text-muted-foreground">يُحذف المنشور أو التعليق العام فقط؛ تبقى ذكرى الأسرة وصورتها الخاصة كما هي.</p>}
        {act.error && <Alert tone="error">{(act.error as ApiError).message}</Alert>}
        <Button type="submit" variant="danger" loading={act.isPending} disabled={reason.trim().length < 3}>
          تأكيد {pending?.action === "delete" ? "الحذف" : "الرفض"}
        </Button>
      </form>
    </Dialog>
  );
}

function Log({ items, history }: { items: Queue["resolved"]; history: Queue["history"] }) {
  if (!items.length && !history.length) return <EmptyState emoji="📝" title="لا قرارات بعد" />;
  const who = (r: Reviewer | null) => (r ? `${r.name}${ROLE_LABELS[r.role] ? ` (${ROLE_LABELS[r.role]})` : ""}` : "—");
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2">
        <h3 className="font-extrabold">قرارات المراجعة</h3>
        <Card className="divide-y divide-border">
          {history.map((h) => (
            <div key={h.id} className="flex flex-col gap-1 p-3 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-primary-ink" aria-hidden />
                <span className="font-bold">{ACTION_LABELS[h.action] ?? h.action}</span>
                <Pill>{TARGET_LABELS[h.target_type] ?? h.target_type}</Pill>
                <span>المراجع: {who(h.reviewer)}</span>
                <span className="text-xs text-muted-foreground" title={new Date(h.created_at).toLocaleString("ar-SA")}>
                  {relative(h.created_at)}
                </span>
              </span>
              {h.reason && <span className="text-muted-foreground">السبب: {h.reason}</span>}
            </div>
          ))}
          {!history.length && <p className="p-3 text-sm text-muted-foreground">لا قرارات بعد.</p>}
        </Card>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="font-extrabold">البلاغات المعالجة</h3>
        <Card className="divide-y divide-border">
          {items.map((r) => (
            <div key={r.id} className="flex flex-col gap-1 p-3 text-sm">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-bold">{r.decision === "upheld" ? "بلاغ صحيح" : "بلاغ غير مؤكد"}</span>
                <Pill>{REPORT_REASON_LABELS[r.reason]}</Pill>
                <Pill tone="blue">الإجراء: {ACTION_LABELS[r.action_taken] ?? r.action_taken}</Pill>
                <span>المراجع: {who(r.reviewer)}</span>
                <span className="text-xs text-muted-foreground">{relative(r.reviewed_at)}</span>
              </span>
              <span className="text-muted-foreground">{r.reviewer_note}</span>
            </div>
          ))}
          {!items.length && <p className="p-3 text-sm text-muted-foreground">لا بلاغات معالجة بعد.</p>}
        </Card>
      </section>
    </div>
  );
}
