import { Link } from "react-router-dom";
import { useMe, useTitle } from "../../lib/hooks";
import { buttonClass, Card } from "../../components/ui";
import { HowSteps, LevelsTrack, PrivacyBlock } from "./sections";

export function HowItWorks() {
  useTitle("كيف تعمل احتواء؟");
  const { data: me } = useMe();
  const faqs = [
    {
      q: "هل أحتاج إلى أدوات خاصة؟",
      a: "لا. تحددون الأدوات المتوفرة لديكم، ويقترح احتواء نشاطًا يناسبها مع بدائل عند نقص أي أداة.",
    },
    {
      q: "كيف تُقترح الأنشطة؟",
      a: "يرسل خادم احتواء إلى نموذج الذكاء الاصطناعي الحد الأدنى فقط: الفئة العمرية والاهتمامات ونوع النشاط والمدة والمكان والأدوات. لا نرسل اسم الطفل أو صورته أو بيانات حسابكم. ثم نتحقق من النتيجة قبل عرضها.",
    },
    {
      q: "هل تُنشر صوري تلقائيًا؟",
      a: "أبدًا. كل ما توثقونه خاص افتراضيًا. النشر في المجتمع اختياري، ويتطلب معاينة وتأكيدًا منكم، والصور المختارة للنشر تنتظر مراجعة بشرية قبل ظهورها.",
    },
    {
      q: "هل التقرير الشهري تقييم لطفلي؟",
      a: "لا. التقرير وصفي ويعتمد على إجاباتكم الاختيارية بعد كل نشاط، وليس تشخيصًا نفسيًا أو قياسًا للعلاقة الأسرية.",
    },
    {
      q: "هل يمكنني حذف بياناتي؟",
      a: "نعم. يمكنكم حذف أي صورة أو ذكرى، أو تنزيل نسخة من بياناتكم، أو حذف الحساب بالكامل من صفحة الإعدادات.",
    },
  ];
  return (
    <div className="pt-6">
      <header className="mx-auto max-w-6xl px-4 py-6">
        <h1 className="text-3xl font-extrabold md:text-4xl">كيف تعمل احتواء؟</h1>
        <p className="mt-3 max-w-2xl text-lg leading-9 text-muted-foreground">
          مساران بسيطان: «أنفّذ نشاطًا» لاختيار نشاط جاهز أو تسجيل نشاط تحبونه، و«ولّد نشاطًا» للإجابة عن أسئلة قصيرة والحصول على فكرة مناسبة. بعد التنفيذ توثقون اللحظة كما تحبون.
        </p>
      </header>
      <HowSteps />
      <PrivacyBlock />
      <section aria-labelledby="faq" className="mx-auto max-w-3xl px-4 py-10">
        <h2 id="faq" className="mb-4 text-2xl font-extrabold">
          أسئلة شائعة
        </h2>
        <div className="flex flex-col gap-3">
          {faqs.map((f) => (
            <details key={f.q} className="card p-4 [&_summary]:cursor-pointer">
              <summary className="font-bold">{f.q}</summary>
              <p className="mt-2 leading-8 text-muted-foreground">{f.a}</p>
            </details>
          ))}
        </div>
        <Link to={me?.user ? "/app/activity" : "/register"} className={buttonClass("primary", "lg", "mt-8")}>
          ابدؤوا الآن
        </Link>
      </section>
    </div>
  );
}

export function LevelsPublic() {
  useTitle("مستويات الأسرة والشارات");
  return (
    <div className="pt-6">
      <LevelsTrack />
    </div>
  );
}

export function Privacy() {
  useTitle("الخصوصية وحماية الطفل");
  const items = [
    ["خاص افتراضيًا", "الأسرة والأنشطة والذكريات والصور خاصة بأسرتكم. لا تستطيع أي أسرة أخرى الوصول إليها، وتفرض قاعدة البيانات هذا العزل على مستوى كل سجل."],
    ["لا نشر تلقائي", "لا ننشر أي صورة أو ذكرى تلقائيًا. النشر العام يتطلب اختيار «عام» ومعاينة المنشور وتأكيدكم الصريح، وموافقة صريحة إضافية عند إرفاق صورة."],
    ["مراجعة قبل الظهور", "تُحفظ المنشورات والتعليقات بحالة «بانتظار المراجعة». يُفحص النص آليًا من الخادم، وأي مؤشر يحيله إلى مراجع بشري. الصور المختارة للنشر تنتظر مراجعة بشرية دائمًا. المراجعة الآلية قد تخطئ، لذلك لا نعتمد عليها وحدها."],
    ["الحد الأدنى من البيانات للذكاء الاصطناعي", "لتوليد الأنشطة وصياغة التقارير نرسل أعمارًا واهتمامات وأرقامًا مجهولة الهوية فقط. لا نرسل أسماء الأطفال أو صورهم أو بيانات الحساب، ولا نرسل الصور إلى أي نموذج ذكاء اصطناعي."],
    ["صور محمية", "نتحقق من نوع الصورة وحجمها، ونزيل بيانات الموقع (EXIF/GPS) عند الرفع، ونخزنها في مساحة خاصة تُعرض عبر روابط مؤقتة بعد التحقق من صلاحيتكم."],
    ["لا بيانات تعريفية في المجتمع", "تظهر الأسرة باسم مستعار ومستوى وشارة فقط. نمنع نشر أسماء أطفالكم أو أرقام الهواتف أو المدارس أو المواقع. لا توجد رسائل خاصة."],
    ["بلاغات ومتابعة", "يمكن الإبلاغ عن أي منشور أو تعليق. البلاغات المتعلقة بسلامة طفل تخفي المحتوى فورًا حتى يقرر المراجع ويوثق الإجراء."],
    ["تحكم كامل", "يمكنكم حذف أي صورة أو ذكرى، وتنزيل نسخة من بياناتكم، وحذف الحساب نهائيًا من الإعدادات."],
  ];
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">الخصوصية وحماية الطفل</h1>
      <p className="mt-3 leading-8 text-muted-foreground">صُممت احتواء لخدمة الأسر والأطفال، لذلك جعلنا الخصوصية الإعداد الافتراضي في كل خطوة.</p>
      <div className="mt-6 grid gap-3">
        {items.map(([t, d]) => (
          <Card key={t} className="p-5">
            <h2 className="font-extrabold">{t}</h2>
            <p className="mt-1 leading-8 text-muted-foreground">{d}</p>
          </Card>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        هذه الصفحة وصف تقني لطريقة عمل المنصة، ولا تغني عن سياسة خصوصية قانونية معتمدة يجب إعدادها قبل الإطلاق العام.
      </p>
    </div>
  );
}

export function NotFound() {
  useTitle("الصفحة غير موجودة");
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-20 text-center">
      <span className="text-5xl" aria-hidden>
        🧭
      </span>
      <h1 className="text-2xl font-extrabold">لم نجد هذه الصفحة</h1>
      <p className="text-muted-foreground">ربما تغيّر الرابط. عودوا إلى الصفحة الرئيسية وتابعوا من هناك.</p>
      <Link to="/" className={buttonClass("primary")}>
        الصفحة الرئيسية
      </Link>
    </div>
  );
}
