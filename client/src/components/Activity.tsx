import { useState } from "react";
import { Link } from "react-router-dom";
import { BookOpen, Clock, Eye, EyeOff, Lightbulb, MapPin, Printer, ShieldAlert, Users } from "lucide-react";
import { ACTIVITY_TYPE_EMOJI, ACTIVITY_TYPE_LABELS, DIFFICULTY_LABELS, LOCATION_LABELS, isImageType } from "@shared/constants";
import { ActivityImagePanel } from "./ActivityImage";
import type { Activity, Child } from "../lib/types";
import { minutes, num, years } from "../lib/format";
import { MazeSvg } from "./Maze";
import { Button, Card, Pill } from "./ui";

export function SourcePill({ source, referenced = false }: { source: Activity["source"]; referenced?: boolean }) {
  if (source === "generated" && referenced) return <Pill tone="teal">📚 مستند إلى مرجع</Pill>;
  if (source === "generated") return <Pill tone="blue">✨ مقترح بالذكاء الاصطناعي</Pill>;
  if (source === "custom") return <Pill tone="sun">📝 نشاط أضفتموه</Pill>;
  return <Pill tone="teal">📚 من مكتبة احتواء</Pill>;
}

export function ActivityMeta({ a }: { a: Pick<Activity, "ageMin" | "ageMax" | "durationMinutes" | "location" | "difficulty"> }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <li className="flex items-center gap-1">
        <Users className="h-4 w-4" aria-hidden /> {num(a.ageMin)}–{years(a.ageMax)}
      </li>
      <li className="flex items-center gap-1">
        <Clock className="h-4 w-4" aria-hidden /> {minutes(a.durationMinutes)}
      </li>
      <li className="flex items-center gap-1">
        <MapPin className="h-4 w-4" aria-hidden /> {LOCATION_LABELS[a.location]}
      </li>
      <li>المستوى: {DIFFICULTY_LABELS[a.difficulty]}</li>
    </ul>
  );
}

export function ActivityCard({ a, to }: { a: Activity; to: string }) {
  return (
    <Card as="li" className="flex flex-col gap-3 p-5 transition hover:-translate-y-0.5">
      <div className="flex items-start justify-between gap-3">
        <span className="text-3xl" aria-hidden>
          {ACTIVITY_TYPE_EMOJI[a.activityType]}
        </span>
        <Pill tone="primary">{ACTIVITY_TYPE_LABELS[a.activityType]}</Pill>
      </div>
      <h3 className="text-lg font-extrabold">
        <Link to={to} className="hover:text-primary-ink">
          {a.title}
        </Link>
      </h3>
      <p className="line-clamp-2 text-sm text-muted-foreground">{a.content.goal}</p>
      <ActivityMeta a={a} />
      <Link to={to} className="mt-auto text-sm font-bold text-primary-ink hover:underline" aria-label={`عرض نشاط ${a.title}`}>
        عرض النشاط ←
      </Link>
    </Card>
  );
}

function Section({ title, children, icon }: { title: string; children: React.ReactNode; icon?: string }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-lg font-extrabold">
        {icon && <span aria-hidden>{icon} </span>}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Full, readable activity card. Child names are resolved locally — the AI only ever saw «الطفل ١». */
export function ActivityView({ activity, kids = [], autoImage = false }: { activity: Activity; kids?: Child[]; autoImage?: boolean }) {
  const c = activity.content;
  const [showAnswer, setShowAnswer] = useState(false);
  const nameFor = (label: string) => {
    const map = c.childLabels?.find((l) => l.label === label);
    const kid = map?.childId ? kids.find((k) => k.id === map.childId) : null;
    return kid ? `${kid.avatar} ${kid.nickname}` : label;
  };

  return (
    <article className="flex flex-col gap-6">
      <Card className="flex flex-col gap-3 bg-linear-to-bl from-primary-soft to-white p-5 md:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <Pill tone="primary">
            {ACTIVITY_TYPE_EMOJI[activity.activityType]} {ACTIVITY_TYPE_LABELS[activity.activityType]}
          </Pill>
          <SourcePill source={activity.source} referenced={!!c.reference} />
          {activity.source === "generated" && !c.reference && <Pill tone="sun">نشاط عام — غير مستند إلى كتاب مرجعي</Pill>}
        </div>
        <h2 className="text-2xl font-extrabold md:text-3xl">{c.title}</h2>
        <ActivityMeta a={activity} />
        <p className="leading-8">
          <span className="font-bold">هدف النشاط: </span>
          {c.goal}
        </p>
        {c.assumptions.length > 0 && (
          <p className="rounded-xl bg-white/80 p-3 text-sm">
            <span className="font-bold">ملاحظة حول اختياراتكم: </span>
            {c.assumptions.join(" · ")}
          </p>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="flex flex-col gap-6">
          {isImageType(activity.activityType) && <ActivityImagePanel activity={activity} kind={activity.activityType} autoGenerate={autoImage} />}
          {c.parentRole && (
            <Section title="مشاركة ولي الأمر" icon="🤝">
              <p className="rounded-xl bg-white p-3 leading-8 ring-1 ring-border">{c.parentRole}</p>
            </Section>
          )}
          {c.roles.length > 0 && (
            <Section title="أدوار الأطفال" icon="👫">
              <ul className="grid gap-2 sm:grid-cols-2">
                {c.roles.map((r, i) => (
                  <li key={i} className="rounded-xl border border-border bg-white p-3">
                    <p className="font-bold">
                      {nameFor(r.childLabel)} <span className="text-sm font-normal text-muted-foreground">({years(r.age)})</span>
                    </p>
                    <p className="text-sm">{r.role}</p>
                  </li>
                ))}
              </ul>
            </Section>
          )}

          <Section title="الخطوات" icon="🪜">
            <ol className="flex flex-col gap-2">
              {c.steps.map((s, i) => (
                <li key={i} className="flex gap-3 rounded-xl bg-white p-3 ring-1 ring-border">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-extrabold text-primary-foreground" aria-hidden>
                    {num(i + 1)}
                  </span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          </Section>

          {c.story && (
            <Section title="القصة التفاعلية" icon="📖">
              <Card className="flex flex-col gap-4 p-5">
                <p>
                  <span className="font-bold">المكان: </span>
                  {c.story.setting}
                </p>
                <p>
                  <span className="font-bold">الشخصيات: </span>
                  {c.story.characters.join("، ")}
                </p>
                <ol className="flex flex-col gap-3">
                  {c.story.beats.map((b, i) => (
                    <li key={i} className="rounded-xl bg-muted p-4">
                      <p className="leading-8">{b.narration}</p>
                      <p className="mt-2 font-bold text-secondary-ink">❓ {b.question}</p>
                      {b.choices.length > 0 && (
                        <ul className="mt-2 flex flex-wrap gap-2">
                          {b.choices.map((ch, j) => (
                            <li key={j} className="rounded-full bg-white px-3 py-1 text-sm ring-1 ring-border">
                              {ch}
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  ))}
                </ol>
                <p>
                  <span className="font-bold">الخاتمة: </span>
                  {c.story.ending}
                </p>
              </Card>
            </Section>
          )}

          {c.puzzle && (
            <Section title="اللغز" icon="🧩">
              <Card className="flex flex-col gap-3 p-5">
                <p className="text-lg font-bold leading-8">{c.puzzle.question}</p>
                <p className="flex gap-2 rounded-xl bg-sun-soft p-3 text-sun-ink">
                  <Lightbulb className="mt-1 h-4 w-4 shrink-0" aria-hidden />
                  <span>
                    <span className="font-bold">تلميح: </span>
                    {c.puzzle.hint}
                  </span>
                </p>
                <div>
                  <Button variant="outline" size="sm" onClick={() => setShowAnswer((s) => !s)} aria-expanded={showAnswer} aria-controls="puzzle-answer">
                    {showAnswer ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                    {showAnswer ? "إخفاء الإجابة" : "عرض الإجابة"}
                  </Button>
                  <p className="mt-1 text-xs text-muted-foreground">الإجابة لولي الأمر فقط — اتركوا الطفل يحاول أولًا.</p>
                  <div id="puzzle-answer" hidden={!showAnswer} className="mt-3 rounded-xl bg-primary-soft p-3 font-bold">
                    الإجابة: {c.puzzle.answer}
                  </div>
                </div>
              </Card>
            </Section>
          )}

          {c.printable && <PrintableSheet printable={c.printable} />}
        </div>

        <aside className="flex flex-col gap-6">
          <Section title="الأدوات" icon="🧺">
            {c.materials.length ? (
              <ul className="flex flex-col gap-1.5">
                {c.materials.map((m, i) => (
                  <li key={i} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-border">
                    <span>{m.name}</span>
                    {m.optional && <Pill>اختياري</Pill>}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">لا يحتاج أدوات.</p>
            )}
          </Section>
          {c.materialAlternatives.length > 0 && (
            <Section title="بدائل الأدوات" icon="🔁">
              <ul className="flex flex-col gap-1.5 text-sm">
                {c.materialAlternatives.map((m, i) => (
                  <li key={i} className="rounded-lg bg-teal-soft px-3 py-2">
                    <span className="font-bold">{m.missing}</span> ← {m.alternative}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <Section title="تنبيهات السلامة" icon="🛡️">
            <ul className="flex flex-col gap-1.5 text-sm">
              {c.safetyNotes.map((s, i) => (
                <li key={i} className="flex gap-2 rounded-lg bg-danger-soft px-3 py-2 text-foreground">
                  <ShieldAlert className="mt-1 h-4 w-4 shrink-0 text-danger" aria-hidden />
                  {s}
                </li>
              ))}
            </ul>
          </Section>
          {c.parentQuestions.length > 0 && (
            <Section title="أسئلة تطرحونها" icon="💬">
              <ul className="flex list-inside list-disc flex-col gap-1 text-sm">
                {c.parentQuestions.map((q, i) => (
                  <li key={i}>{q}</li>
                ))}
              </ul>
            </Section>
          )}
        </aside>
      </div>
      {c.reference && <ReferenceSource reference={c.reference} />}
    </article>
  );
}

function PrintableSheet({ printable }: { printable: NonNullable<Activity["content"]["printable"]> }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-extrabold">🖨️ ورقة للطباعة</h3>
        <Button variant="outline" size="sm" onClick={() => window.print()} className="no-print">
          <Printer className="h-4 w-4" aria-hidden /> اطبع
        </Button>
      </div>
      <Card className="print-sheet flex flex-col gap-4 p-5">
        <h4 className="text-center text-xl font-extrabold">{printable.title}</h4>
        <ol className="list-inside list-decimal text-sm leading-7">
          {printable.instructions.map((s, i) => (
            <li key={i}>{s}</li>
          ))}
        </ol>
        {printable.maze && <MazeSvg spec={printable.maze} />}
        {printable.drawingGuide.length > 0 && (
          <>
            <div className="text-sm">
              <p className="font-bold">ارسموا داخل الإطار:</p>
              <ol className="list-inside list-decimal">
                {printable.drawingGuide.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            </div>
            <div className="aspect-[4/3] w-full rounded-xl border-4 border-dashed border-foreground/30" aria-label="إطار فارغ للرسم والتلوين" role="img" />
          </>
        )}
      </Card>
    </section>
  );
}

/** Built from the passages the server actually retrieved and the model cited — never invented. */
function ReferenceSource({ reference }: { reference: NonNullable<Activity["content"]["reference"]> }) {
  const books = [...new Set(reference.sources.map((s) => s.bookTitle))];
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-teal/40 bg-teal-soft p-5" aria-labelledby="ref-src">
      <h3 id="ref-src" className="flex items-center gap-2 text-lg font-extrabold">
        <BookOpen className="h-5 w-5" aria-hidden /> المصدر المرجعي
      </h3>
      {books.map((title) => (
        <div key={title} className="flex flex-col gap-1">
          <p className="font-bold">{title}</p>
          <ul className="flex flex-wrap gap-2 text-sm">
            {reference.sources
              .filter((s) => s.bookTitle === title)
              .map((s) => (
                <li key={s.page} className="rounded-full bg-white px-3 py-1 ring-1 ring-border">
                  {s.locator === "section" ? `القسم: ${s.section ?? `جزء ${num(s.page)}`}` : `صفحة ${num(s.page)}${s.section ? ` · ${s.section}` : ""}`}
                </li>
              ))}
          </ul>
        </div>
      ))}
      <p className="leading-7">
        <span className="font-bold">الفكرة التي استُلهم منها النشاط: </span>
        {reference.inspiration}
      </p>
      <p className="text-xs text-muted-foreground">النشاط صياغة جديدة مستوحاة من المرجع، وليس نقلًا حرفيًا منه. أرقام الصفحات حسب ترقيم ملف الكتاب (ملفات Word والنصوص تُذكر بأقسامها).</p>
    </section>
  );
}
