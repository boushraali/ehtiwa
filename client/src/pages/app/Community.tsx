import { useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Flag, Heart, MessageCircle, MoreHorizontal, Trash2, UserCheck, UserPlus, VolumeX } from "lucide-react";
import {
  ACTIVITY_TYPES,
  ACTIVITY_TYPE_EMOJI,
  ACTIVITY_TYPE_LABELS,
  REPORT_REASONS,
  REPORT_REASON_LABELS,
  SURVEY_DURATIONS,
  SURVEY_DURATION_LABELS,
  TEXT_STATUS_LABELS,
  type ActivityType,
  type ReportReason,
  type TextStatus,
} from "@shared/constants";
import { api, qs, ApiError } from "../../lib/api";
import { useMe, useTitle } from "../../lib/hooks";
import type { FamilyBadge, FeedPost } from "../../lib/types";
import { num, relative } from "../../lib/format";
import { LevelBadge } from "../../components/LevelBadge";
import { Alert, Button, Card, Dialog, EmptyState, ErrorState, Field, PageHeader, Pill, Spinner, cx } from "../../components/ui";

type Filters = { type?: ActivityType; age?: string; duration?: string };

export default function Community() {
  useTitle("مجتمع احتواء");
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") ?? "all";
  const [filters, setFilters] = useState<Filters>({});
  const tabs = [
    { id: "all", label: "الموجز" },
    { id: "following", label: "أتابعهم" },
    { id: "mine", label: "منشوراتي" },
    { id: "blocked", label: "المحظورون" },
  ];
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="مجتمع احتواء"
        subtitle="لحظات اختارت الأسر مشاركتها بأسماء مستعارة. كل منشور وتعليق يُراجع قبل ظهوره، ولا توجد رسائل خاصة. التفاعل هنا لا يغيّر نقاط الأسرة."
      />
      <div role="tablist" aria-label="أقسام المجتمع" className="flex gap-1 overflow-x-auto border-b border-border">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setParams({ tab: t.id })}
            className={cx("-mb-px whitespace-nowrap border-b-2 px-4 py-2.5 font-bold", tab === t.id ? "border-primary-strong text-primary-ink" : "border-transparent text-muted-foreground")}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel">
        {(tab === "all" || tab === "following") && (
          <>
            <FilterBar filters={filters} onChange={setFilters} />
            <Feed scope={tab as "all" | "following"} filters={filters} />
          </>
        )}
        {tab === "mine" && <MyPosts />}
        {tab === "blocked" && <Blocked />}
      </div>
    </div>
  );
}

function FilterBar({ filters, onChange }: { filters: Filters; onChange: (f: Filters) => void }) {
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-3" role="group" aria-label="تصنيف المنشورات">
      <label className="flex flex-col gap-1 text-sm font-bold">
        نوع النشاط
        <select className="field-input" value={filters.type ?? ""} onChange={(e) => onChange({ ...filters, type: (e.target.value || undefined) as ActivityType })}>
          <option value="">الكل</option>
          {ACTIVITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {ACTIVITY_TYPE_LABELS[t]}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-bold">
        العمر
        <select className="field-input" value={filters.age ?? ""} onChange={(e) => onChange({ ...filters, age: e.target.value || undefined })}>
          <option value="">كل الأعمار</option>
          {["2-4", "5-7", "8-10", "11-14"].map((a) => (
            <option key={a} value={a}>
              {a} سنوات
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-bold">
        المدة
        <select className="field-input" value={filters.duration ?? ""} onChange={(e) => onChange({ ...filters, duration: e.target.value || undefined })}>
          <option value="">أي مدة</option>
          {SURVEY_DURATIONS.map((d) => (
            <option key={d} value={d}>
              {SURVEY_DURATION_LABELS[d]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function Feed({ scope, filters, familyId, initial }: { scope: "all" | "following"; filters: Filters; familyId?: string; initial?: FeedPost[] }) {
  const q = useInfiniteQuery({
    queryKey: ["community", "feed", scope, filters],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => (await api.get<{ posts: FeedPost[] }>(`/api/community/feed${qs({ scope, ...filters, before: pageParam })}`)).posts,
    getNextPageParam: (last) => (last.length === 20 ? last[last.length - 1].publishedAt : undefined),
    enabled: !initial,
  });
  const posts = initial ?? q.data?.pages.flat() ?? [];
  if (!initial && q.isLoading) return <Spinner />;
  if (!initial && q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!posts.length)
    return (
      <EmptyState emoji="🌼" title={scope === "following" ? "لا منشورات من الأسر التي تتابعونها" : familyId ? "لا منشورات عامة بعد" : "لا منشورات بعد"}>
        {scope === "following" ? "تابعوا أسرًا من الموجز لتظهر لحظاتها هنا." : "كونوا أول من يشارك لحظة جميلة — من صفحة أي نشاط مكتمل."}
      </EmptyState>
    );
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4">
      {posts.map((p) => (
        <PostCard key={p.id} post={p} />
      ))}
      {q.hasNextPage && (
        <Button variant="outline" onClick={() => q.fetchNextPage()} loading={q.isFetchingNextPage}>
          عرض المزيد
        </Button>
      )}
    </div>
  );
}

export function FamilyChip({ f }: { f: Pick<FamilyBadge, "id" | "pseudonym" | "avatar" | "levelId" | "levelName" | "frame"> }) {
  return (
    <Link to={`/app/community/families/${f.id}`} className="flex items-center gap-2 hover:text-primary-ink">
      <LevelBadge levelId={f.levelId} size={36} frame={f.frame} />
      <span>
        <span className="block font-bold">
          {f.avatar} {f.pseudonym}
        </span>
        <span className="block text-xs text-muted-foreground">{f.levelName}</span>
      </span>
    </Link>
  );
}

function PostCard({ post }: { post: FeedPost }) {
  const qc = useQueryClient();
  const me = useMe();
  const [showComments, setShowComments] = useState(false);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState<{ type: "post" | "comment"; id: string } | null>(null);
  const [liked, setLiked] = useState(post.liked);
  const [likes, setLikes] = useState(post.likes);
  const like = useMutation({
    mutationFn: (on: boolean) => (on ? api.post(`/api/community/posts/${post.id}/like`) : api.del(`/api/community/posts/${post.id}/like`)),
    onMutate: (on) => {
      setLiked(on);
      setLikes((n) => n + (on ? 1 : -1));
    },
    onError: (_e, on) => {
      setLiked(!on);
      setLikes((n) => n + (on ? -1 : 1));
    },
  });
  const follow = useMutation({
    mutationFn: (on: boolean) => (on ? api.post(`/api/community/families/${post.family.id}/follow`) : api.del(`/api/community/families/${post.family.id}/follow`)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["community"] }),
  });
  const block = useMutation({
    mutationFn: (kind: "block" | "mute") => api.post(`/api/community/families/${post.family.id}/block`, { kind }),
    onSuccess: () => {
      setMenu(false);
      qc.invalidateQueries({ queryKey: ["community"] });
    },
  });
  const mine = post.family.id === me.data?.family?.id;

  return (
    <Card as="article" className="flex flex-col gap-3 p-4">
      <header className="flex items-center justify-between gap-2">
        <FamilyChip f={post.family} />
        <div className="flex items-center gap-1">
          {!mine && (
            <Button variant={post.family.following ? "outline" : "ghost"} size="sm" onClick={() => follow.mutate(!post.family.following)} loading={follow.isPending}>
              {post.family.following ? <UserCheck className="h-4 w-4" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
              {post.family.following ? "متابَع" : "متابعة"}
            </Button>
          )}
          {!mine && (
            <div className="relative">
              <Button variant="ghost" size="sm" aria-label="خيارات المنشور" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}>
                <MoreHorizontal className="h-5 w-5" aria-hidden />
              </Button>
              {menu && (
                <ul role="menu" className="absolute end-0 top-10 z-10 w-56 rounded-xl border border-border bg-white p-1 shadow-lg">
                  <li role="none">
                    <button role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-muted" onClick={() => (setMenu(false), setReport({ type: "post", id: post.id }))}>
                      <Flag className="h-4 w-4" aria-hidden /> إبلاغ عن المنشور
                    </button>
                  </li>
                  <li role="none">
                    <button role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-muted" onClick={() => block.mutate("mute")}>
                      <VolumeX className="h-4 w-4" aria-hidden /> إخفاء منشورات هذه الأسرة
                    </button>
                  </li>
                  <li role="none">
                    <button role="menuitem" className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-danger hover:bg-danger-soft" onClick={() => confirm("حظر هذه الأسرة؟ لن تروا منشوراتها ولن تستطيع التفاعل مع منشوراتكم.") && block.mutate("block")}>
                      <Ban className="h-4 w-4" aria-hidden /> حظر الأسرة
                    </button>
                  </li>
                </ul>
              )}
            </div>
          )}
        </div>
      </header>
      {post.photoUrl && <img src={post.photoUrl} alt={`صورة نشاط شاركته ${post.family.pseudonym}`} className="max-h-[28rem] w-full rounded-xl object-cover" loading="lazy" />}
      <p className="whitespace-pre-line leading-8">{post.caption}</p>
      <div className="flex flex-wrap gap-1.5">
        {post.activityType && (
          <Pill tone="primary">
            {ACTIVITY_TYPE_EMOJI[post.activityType]} {ACTIVITY_TYPE_LABELS[post.activityType]}
          </Pill>
        )}
        {post.ageBand && <Pill tone="teal">{post.ageBand} سنوات</Pill>}
        {post.durationBucket && <Pill tone="sun">{SURVEY_DURATION_LABELS[post.durationBucket as keyof typeof SURVEY_DURATION_LABELS]}</Pill>}
        <span className="text-xs text-muted-foreground">{relative(post.publishedAt)}</span>
      </div>
      <footer className="flex items-center gap-2 border-t border-border pt-2">
        <Button variant="ghost" size="sm" aria-pressed={liked} onClick={() => like.mutate(!liked)} aria-label={`إعجاب بمنشور ${post.family.pseudonym}`}>
          <Heart className={cx("h-5 w-5", liked && "fill-danger text-danger")} aria-hidden /> {num(likes)}
        </Button>
        <Button variant="ghost" size="sm" aria-expanded={showComments} onClick={() => setShowComments((s) => !s)}>
          <MessageCircle className="h-5 w-5" aria-hidden /> {num(post.comments)} تعليقات
        </Button>
      </footer>
      {showComments && <Comments postId={post.id} onReport={(id) => setReport({ type: "comment", id })} />}
      <ReportDialog target={report} onClose={() => setReport(null)} />
      {block.error && <Alert tone="error">{(block.error as ApiError).message}</Alert>}
    </Card>
  );
}

function Comments({ postId, onReport }: { postId: string; onReport: (id: string) => void }) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["community", "comments", postId],
    queryFn: async () =>
      (await api.get<{ comments: { id: string; body: string; status: TextStatus; createdAt: string; mine: boolean; reviewReason: string | null; family: { id: string; pseudonym: string; avatar: string } }[] }>(`/api/community/posts/${postId}/comments`))
        .comments,
  });
  const add = useMutation({
    mutationFn: () => api.post<{ comment: { status: TextStatus } }>(`/api/community/posts/${postId}/comments`, { body }),
    onSuccess: (r) => {
      setBody("");
      setNotice(r.comment.status === "approved" ? "تم نشر تعليقكم." : "شكرًا! سيظهر تعليقكم للآخرين بعد المراجعة.");
      qc.invalidateQueries({ queryKey: ["community", "comments", postId] });
    },
  });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/api/community/comments/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["community", "comments", postId] }) });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (body.trim()) add.mutate();
  };
  return (
    <section aria-label="التعليقات" className="flex flex-col gap-3 rounded-xl bg-muted p-3">
      {q.isLoading ? (
        <Spinner />
      ) : !q.data?.length ? (
        <p className="text-sm text-muted-foreground">لا تعليقات بعد.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {q.data.map((c) => (
            <li key={c.id} className="rounded-lg bg-white p-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">
                  {c.family.avatar} {c.family.pseudonym}
                </span>
                <span className="flex items-center gap-1">
                  {c.mine && c.status !== "approved" && <Pill tone="sun">{TEXT_STATUS_LABELS[c.status]}</Pill>}
                  {c.mine ? (
                    <button className="rounded p-1 hover:bg-muted" onClick={() => del.mutate(c.id)} aria-label="حذف تعليقي">
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  ) : (
                    <button className="rounded p-1 hover:bg-muted" onClick={() => onReport(c.id)} aria-label="إبلاغ عن التعليق">
                      <Flag className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </span>
              </div>
              <p className="mt-1 leading-7">{c.body}</p>
              {c.reviewReason && <p className="mt-1 rounded bg-danger-soft p-2 text-xs">سبب عدم الاعتماد: {c.reviewReason}</p>}
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor={`c-${postId}`}>
          اكتبوا تعليقًا
        </label>
        <input id={`c-${postId}`} className="field-input" maxLength={300} placeholder="تعليق لطيف…" value={body} onChange={(e) => setBody(e.target.value)} />
        <Button type="submit" loading={add.isPending} disabled={!body.trim()}>
          إرسال
        </Button>
      </form>
      {notice && <p role="status" className="text-sm text-primary-ink">{notice}</p>}
      {add.error && (
        <Alert tone="error" title={(add.error as ApiError).message}>
          {(add.error as ApiError).details?.problems?.join(" ")}
        </Alert>
      )}
    </section>
  );
}

function ReportDialog({ target, onClose }: { target: { type: "post" | "comment"; id: string } | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const send = useMutation({
    mutationFn: () => api.post<{ message: string }>("/api/community/reports", { targetType: target!.type, targetId: target!.id, reason, details: details.trim() || undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["community"] }),
  });
  const close = () => {
    setReason(null);
    setDetails("");
    send.reset();
    onClose();
  };
  return (
    <Dialog open={!!target} onClose={close} title={target?.type === "comment" ? "إبلاغ عن تعليق" : "إبلاغ عن منشور"}>
      {send.isSuccess ? (
        <div className="flex flex-col gap-4">
          <Alert tone="success">{send.data.message}</Alert>
          <Button onClick={close}>إغلاق</Button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (reason) send.mutate();
          }}
        >
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 font-bold">سبب البلاغ</legend>
            {REPORT_REASONS.map((r) => (
              <label key={r} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border px-3 has-[:checked]:border-secondary has-[:checked]:bg-secondary-soft">
                <input type="radio" name="reason" checked={reason === r} onChange={() => setReason(r)} />
                {REPORT_REASON_LABELS[r]}
              </label>
            ))}
          </fieldset>
          <Field label="تفاصيل" optional>
            {(p) => <textarea {...p} rows={2} maxLength={500} className="field-input" value={details} onChange={(e) => setDetails(e.target.value)} />}
          </Field>
          <p className="text-sm text-muted-foreground">إذا كان البلاغ يتعلق بسلامة طفل أو معلوماته أو صورته، نخفي المحتوى فورًا حتى يراجعه فريق احتواء.</p>
          {send.error && <Alert tone="error">{(send.error as ApiError).message}</Alert>}
          <div className="flex gap-2">
            <Button type="submit" variant="danger" disabled={!reason} loading={send.isPending}>
              إرسال البلاغ
            </Button>
            <Button variant="outline" onClick={close}>
              إلغاء
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

function MyPosts() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["community", "mine"],
    queryFn: async () =>
      (
        await api.get<{ posts: {
            id: string;
            caption: string;
            textStatus: TextStatus;
            photoStatus: string;
            includePhoto: boolean;
            hidden: boolean;
            createdAt: string;
            activityTitle: string | null;
            reviewReason: string | null;
            reviewedAt: string | null;
            photoReviewReason: string | null;
            photoReviewedAt: string | null;
          }[] }>(
          "/api/community/mine",
        )
      ).posts,
  });
  const del = useMutation({ mutationFn: (id: string) => api.del(`/api/community/posts/${id}`), onSuccess: () => qc.invalidateQueries({ queryKey: ["community"] }) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <EmptyState emoji="🌍" title="لم تنشروا شيئًا بعد">يمكنكم مشاركة أي نشاط مكتمل من صفحته بعد المعاينة والتأكيد.</EmptyState>;
  return (
    <ul className="mx-auto flex max-w-2xl flex-col gap-3">
      {q.data.map((p) => (
        <Card as="li" key={p.id} className="flex flex-col gap-2 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Pill tone={p.textStatus === "approved" ? "primary" : p.textStatus === "rejected" ? "danger" : "sun"}>{TEXT_STATUS_LABELS[p.textStatus]}</Pill>
            {p.includePhoto && (
              <Pill tone={p.photoStatus === "approved" ? "primary" : p.photoStatus === "rejected" ? "danger" : "sun"}>
                الصورة: {p.photoStatus === "approved" ? "معتمدة" : p.photoStatus === "rejected" ? "غير معتمدة" : "بانتظار مراجعة بشرية"}
              </Pill>
            )}
            {p.hidden && <Pill tone="danger">مخفي مؤقتًا</Pill>}
            <span className="text-xs text-muted-foreground">{relative(p.createdAt)}</span>
          </div>
          {p.activityTitle && <p className="text-sm font-bold">{p.activityTitle}</p>}
          <p className="leading-8">{p.caption}</p>
          {(p.textStatus === "pending_review" || p.textStatus === "needs_review") && <p className="text-sm text-muted-foreground">بانتظار المراجعة — لا يظهر للآخرين قبل اعتماده.</p>}
          {p.reviewReason && (
            <p className="rounded-lg bg-danger-soft p-3 text-sm">
              <span className="font-bold">سبب قرار المراجعة: </span>
              {p.reviewReason}
            </p>
          )}
          {p.photoReviewReason && (
            <p className="rounded-lg bg-danger-soft p-3 text-sm">
              <span className="font-bold">سبب عدم اعتماد الصورة (بقيت خاصة بأسرتكم): </span>
              {p.photoReviewReason}
            </p>
          )}
          {p.reviewedAt && <p className="text-xs text-muted-foreground">آخر مراجعة: {relative(p.reviewedAt)}</p>}
          <Button variant="ghost" size="sm" className="self-start" onClick={() => confirm("حذف المنشور من المجتمع؟ تبقى الذكرى في حسابكم.") && del.mutate(p.id)}>
            <Trash2 className="h-4 w-4" aria-hidden /> حذف المنشور
          </Button>
        </Card>
      ))}
    </ul>
  );
}

function Blocked() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["community", "blocks"], queryFn: async () => (await api.get<{ blocks: { id: string; kind: "block" | "mute"; pseudonym: string; avatar: string }[] }>("/api/community/blocks")).blocks });
  const un = useMutation({ mutationFn: (id: string) => api.del(`/api/community/families/${id}/block`), onSuccess: () => qc.invalidateQueries({ queryKey: ["community"] }) });
  if (q.isLoading) return <Spinner />;
  if (!q.data?.length) return <EmptyState emoji="🕊️" title="لا توجد حسابات محظورة أو مخفية" />;
  return (
    <ul className="mx-auto flex max-w-2xl flex-col gap-2">
      {q.data.map((b) => (
        <Card as="li" key={b.id} className="flex items-center justify-between p-3">
          <span className="font-bold">
            {b.avatar} {b.pseudonym} <Pill>{b.kind === "block" ? "محظور" : "منشوراته مخفية"}</Pill>
          </span>
          <Button variant="outline" size="sm" onClick={() => un.mutate(b.id)} loading={un.isPending}>
            إلغاء
          </Button>
        </Card>
      ))}
    </ul>
  );
}

export function FamilyProfile() {
  const { id } = useParams();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["community", "family", id],
    queryFn: () =>
      api.get<{ family: Omit<FamilyBadge, "following"> & { isMe: boolean; followers: number; following: number; isFollowing: boolean; blockKind: string | null; completed: number }; posts: FeedPost[] }>(`/api/community/families/${id}`),
  });
  useTitle(q.data?.family.pseudonym ?? "حساب عائلي");
  const follow = useMutation({
    mutationFn: (on: boolean) => (on ? api.post(`/api/community/families/${id}/follow`) : api.del(`/api/community/families/${id}/follow`)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["community"] }),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const f = q.data!.family;
  return (
    <div className="flex flex-col gap-6">
      <Card className="mx-auto flex w-full max-w-2xl flex-col items-center gap-3 p-6 text-center">
        <LevelBadge levelId={f.levelId} size={88} frame={f.frame} decorative={false} />
        <h1 className="text-2xl font-extrabold">
          {f.avatar} {f.pseudonym}
        </h1>
        <p className="text-muted-foreground">
          {f.emoji} {f.levelName} · {num(f.completed)} نشاط مكتمل
        </p>
        <p className="text-sm">
          {num(f.followers)} متابِع · يتابع {num(f.following)}
        </p>
        {!f.isMe && !f.blockKind && (
          <Button variant={f.isFollowing ? "outline" : "primary"} onClick={() => follow.mutate(!f.isFollowing)} loading={follow.isPending}>
            {f.isFollowing ? "إلغاء المتابعة" : "متابعة"}
          </Button>
        )}
        {f.blockKind && <Pill>{f.blockKind === "block" ? "محظور" : "منشوراته مخفية"}</Pill>}
      </Card>
      <Feed scope="all" filters={{}} familyId={id} initial={q.data!.posts} />
    </div>
  );
}
