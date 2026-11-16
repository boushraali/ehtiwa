import { Link } from "react-router-dom";
import { ArrowLeft, Lock, Sparkles, NotebookPen } from "lucide-react";
import { useMe, useTitle } from "../../lib/hooks";
import { buttonClass, Card, Pill } from "../../components/ui";
import { HowSteps, LevelsTrack, PrivacyBlock } from "./sections";

export default function Home() {
  useTitle("");
  const { data: me } = useMe();
  const start = me?.user ? "/app/activity" : "/register";
  return (
    <>
      <section className="mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 md:grid-cols-2 md:py-16">
        <div>
          <p className="mb-3 font-bold text-primary-ink">احتواء · لحظات صغيرة، قرب أكبر</p>
          <h1 className="text-4xl font-extrabold leading-snug md:text-5xl">
            وقت مشترك يصنع <span className="text-primary-ink">ذكريات تدوم</span>
          </h1>
          <p className="mt-5 max-w-lg text-lg leading-9 text-muted-foreground">
            تساعدكم «احتواء» على اختيار نشاط يناسب عمر طفلكم واهتماماته، وتنفيذه معًا بعيدًا عن الشاشات، ثم توثيق لحظتكم ومتابعة أنشطتكم شهرًا بعد شهر.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link to={me?.user ? "/app" : "/register"} className={buttonClass("primary", "lg")}>
              {me?.user ? "لوحة الأسرة" : "ابدأ رحلتكم"} <ArrowLeft className="h-4 w-4" aria-hidden />
            </Link>
            <Link to="/how-it-works" className={buttonClass("outline", "lg")}>
              اكتشفوا كيف تعمل احتواء
            </Link>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">على مهل، وبما يناسب يومكم.</p>
        </div>
        <img
          src="/images/family-time.jpg"
          alt="أسرة سعودية تصنع صاروخًا ورقيًا مع أطفالها في المنزل"
          width={1536}
          height={1024}
          className="w-full rounded-3xl object-cover shadow-[var(--shadow-soft)]"
        />
      </section>

      <section aria-labelledby="paths" className="mx-auto max-w-6xl px-4 py-8">
        <p className="font-bold text-primary-ink">بداية بسيطة، وقت أجمل</p>
        <h2 id="paths" className="mb-6 text-2xl font-extrabold md:text-3xl">
          من فكرة بسيطة إلى لحظة تجمعكم
        </h2>
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="flex flex-col gap-3 p-6">
            <NotebookPen className="h-8 w-8 text-teal-ink" aria-hidden />
            <h3 className="text-xl font-extrabold">أنفّذ نشاطًا</h3>
            <p className="text-muted-foreground">اختاروا نشاطًا جاهزًا من مكتبة احتواء، أو سجّلوا نشاطًا تحبون تنفيذه مع أطفالكم، ثم وثّقوه بعد الانتهاء.</p>
            <Link to={me?.user ? "/app/activity?mode=ready" : start} className={buttonClass("outline", "md", "mt-auto self-start")}>
              ابدأوا بنشاط جاهز
            </Link>
          </Card>
          <Card className="flex flex-col gap-3 p-6">
            <Sparkles className="h-8 w-8 text-secondary-ink" aria-hidden />
            <h3 className="text-xl font-extrabold">ولّد نشاطًا</h3>
            <p className="text-muted-foreground">أجيبوا عن أسئلة قصيرة: العمر والاهتمامات ونوع النشاط والوقت والأدوات، واحصلوا على فكرة عملية مناسبة ليومكم.</p>
            <Link to={me?.user ? "/app/generate" : start} className={buttonClass("primary", "md", "mt-auto self-start")}>
              اقترحوا لي نشاطًا
            </Link>
          </Card>
        </div>
      </section>

      <HowSteps />
      <PrivacyBlock />
      <LevelsTrack />

      <section className="mx-auto max-w-6xl px-4 py-10">
        <div className="grid items-center gap-8 md:grid-cols-2">
          <img src="/images/family-craft.jpg" alt="طفلان يصنعان مجسمًا من الكرتون مع والدتهما" width={1024} height={768} className="w-full rounded-3xl object-cover" />
          <div>
            <p className="font-bold text-primary-ink">أفكار تُلهم، وأسر تتشارك</p>
            <h2 className="text-2xl font-extrabold md:text-3xl">مجتمع احتواء</h2>
            <p className="mt-3 leading-8 text-muted-foreground">
              لحظات تختار الأسر مشاركتها للعامة بأسماء مستعارة، مع المتابعة والإعجاب والتعليق — دون أسماء الأطفال أو معلوماتهم، وبعد مراجعة المحتوى.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Pill tone="primary">لا نشر دون معاينة وتأكيد</Pill>
              <Pill tone="teal">مراجعة قبل الظهور</Pill>
              <Pill tone="sun">لا رسائل خاصة</Pill>
            </div>
            <Link to={me?.user ? "/app/community" : "/register"} className={buttonClass("outline", "md", "mt-6")}>
              جرّبوا المجتمع
            </Link>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-10">
        <Card className="flex flex-col items-center gap-4 bg-linear-to-bl from-primary-soft via-white to-sun-soft p-8 text-center md:p-12">
          <span className="text-4xl" aria-hidden>
            🌱
          </span>
          <h2 className="text-2xl font-extrabold md:text-3xl">ابدؤوا بنشاط واحد</h2>
          <p className="max-w-lg text-muted-foreground">اختاروا فكرة تناسب طفلكم، وابدؤوا بصنع وقت مشترك تحفظونه ذكرى.</p>
          <Link to={start} className={buttonClass("primary", "lg")}>
            ابدأ رحلتكم في احتواء
          </Link>
          <p className="flex items-center gap-1 text-sm text-muted-foreground">
            <Lock className="h-4 w-4" aria-hidden /> كل ما توثقونه خاص بأسرتكم افتراضيًا.
          </p>
        </Card>
      </section>
    </>
  );
}
