import { Link } from "react-router-dom";
import { Lock, Globe2 } from "lucide-react";
import { GAMIFICATION, type LevelDef } from "@shared/levels";
import { num } from "../../lib/format";
import { Card, Pill } from "../../components/ui";

export function HowSteps() {
  const steps = [
    { n: 1, t: "اختاروا النشاط", d: "نشاط جاهز من المكتبة، أو فكرة مناسبة يقترحها احتواء حسب العمر والاهتمامات والوقت والأدوات." },
    { n: 2, t: "عيشوا اللحظة", d: "نفّذوا النشاط معًا في المنزل أو خارجه، بخطوات واضحة وتنبيهات سلامة وبدائل للأدوات." },
    { n: 3, t: "وثّقوا ذكرى الأسرة", d: "أجيبوا عن أسئلة قصيرة اختيارية، وأضيفوا صورة إن رغبتم. احتفظوا باللحظة لكم أو شاركوها بعد المعاينة." },
    { n: 4, t: "تابعوا تقدمكم", d: "اجمعوا النقاط عند إكمال كل نشاط، وافتحوا الشارات، واطّلعوا على ملخص أنشطتكم الشهري." },
  ];
  return (
    <section aria-labelledby="how" className="mx-auto max-w-6xl px-4 py-10">
      <p className="font-bold text-primary-ink">على مهل، ومعًا</p>
      <h2 id="how" className="mb-6 text-2xl font-extrabold md:text-3xl">
        كيف تعمل احتواء؟
      </h2>
      <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <Card as="li" key={s.n} className="flex flex-col gap-2 p-5">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary text-lg font-extrabold text-primary-foreground" aria-hidden>
              {num(s.n)}
            </span>
            <h3 className="text-lg font-extrabold">{s.t}</h3>
            <p className="text-sm leading-7 text-muted-foreground">{s.d}</p>
          </Card>
        ))}
      </ol>
    </section>
  );
}

export function PrivacyBlock() {
  return (
    <section aria-labelledby="privacy" className="mx-auto max-w-6xl px-4 py-10">
      <div className="grid gap-6 md:grid-cols-2 md:items-center">
        <div>
          <p className="font-bold text-primary-ink">لحظتكم، واختياركم</p>
          <h2 id="privacy" className="text-2xl font-extrabold md:text-3xl">
            ذكرياتكم بأيديكم
          </h2>
          <p className="mt-3 leading-8 text-muted-foreground">
            كل نشاط خاص بالعائلة افتراضيًا. وإذا أحببتم مشاركته، تشاهدون معاينة المنشور وتؤكدون النشر بأنفسكم. رفع الصورة وإجابات التوثيق اختيارية، وبيانات الأطفال لا تظهر في المجتمع.
          </p>
          <Link to="/privacy" className="mt-3 inline-block font-bold text-primary-ink hover:underline">
            اقرأوا كيف نحمي خصوصية أطفالكم ←
          </Link>
        </div>
        <div className="grid gap-3">
          <Card className="flex gap-3 p-4">
            <Lock className="mt-1 h-6 w-6 text-primary-ink" aria-hidden />
            <div>
              <p className="font-bold">خاص بالعائلة (الافتراضي)</p>
              <p className="text-sm text-muted-foreground">هذه الذكرى تبقى داخل مساحة أسرتكم، ولا تظهر في موجز المجتمع.</p>
            </div>
          </Card>
          <Card className="flex gap-3 p-4">
            <Globe2 className="mt-1 h-6 w-6 text-secondary-ink" aria-hidden />
            <div>
              <p className="font-bold">عام في مجتمع احتواء</p>
              <p className="text-sm text-muted-foreground">اختياري، ولا يتم إلا بعد المعاينة والتأكيد ومراجعة المحتوى. يظهر باسم الأسرة المستعار دون بيانات الأطفال.</p>
            </div>
          </Card>
        </div>
      </div>
    </section>
  );
}

export function LevelsTrack({ currentId }: { currentId?: string }) {
  const levels = GAMIFICATION.levels as LevelDef[];
  return (
    <section aria-labelledby="levels" className="mx-auto max-w-6xl px-4 py-10">
      <p className="font-bold text-primary-ink">مستويات الأسرة · رحلة تنمو معكم</p>
      <h2 id="levels" className="text-2xl font-extrabold md:text-3xl">
        كل نشاط يقرّبكم ويفتح لكم مستوى جديدًا
      </h2>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        تكسب الأسرة {num(GAMIFICATION.pointsPerCompletedActivity)} نقاط عند إكمال كل نشاط، سواء أبقته خاصًا أو شاركته. لا تُحتسب الإعجابات والتعليقات أو النشر العام ضمن النقاط.
      </p>
      <ol className="mt-6 grid gap-4 md:grid-cols-3">
        {levels.map((l, i) => {
          const next = levels[i + 1];
          return (
            <Card as="li" key={l.id} className={`flex flex-col gap-3 p-5 ${currentId === l.id ? "ring-2 ring-primary-strong" : ""}`}>
              <div className="flex items-center gap-3">
                <img src={l.badge} alt={l.badgeAlt} width={64} height={64} />
                <div>
                  <h3 className="text-lg font-extrabold">
                    {l.emoji} {l.name}
                  </h3>
                  <p className="text-sm text-muted-foreground">{next ? `من ${num(l.min)} إلى ${num(next.min - 1)} نقطة` : `${num(l.min)} نقطة فأكثر`}</p>
                </div>
              </div>
              {currentId === l.id && <Pill tone="primary">مستواكم الحالي</Pill>}
              <ul className="flex flex-col gap-1.5 text-sm">
                {l.perks.map((p, j) => (
                  <li key={j} className="flex items-start gap-2">
                    <span aria-hidden>{p.status === "active" ? "✅" : "⏳"}</span>
                    <span>
                      {p.text} {p.status === "planned" && <span className="text-muted-foreground">(قريبًا)</span>}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
      </ol>
      <p className="mt-4 text-sm text-muted-foreground">
        أسماء المستويات ونقاطها قابلة للتعديل من إعداد مركزي. المزايا المعلّمة بـ«قريبًا» غير مفعّلة بعد. المستويات تصف المشاركة في الأنشطة، وليست قياسًا نفسيًا للعلاقة الأسرية.
      </p>
    </section>
  );
}
