import { z } from "zod";
import { ACTIVITY_TYPES, DIFFICULTIES, LOCATIONS, PRINTABLE_TYPES, AGE_MIN, AGE_MAX, type ActivityType } from "./constants";

// ─────────────────────────────────────────────────────────────
// Activity content — the single shape used for library activities,
// AI-generated activities and family-entered activities.
// ─────────────────────────────────────────────────────────────

const Material = z.object({
  name: z.string(),
  optional: z.boolean(),
});

const Role = z.object({
  /** Neutral label such as "الطفل ١" — never a real name. The client maps it back locally. */
  childLabel: z.string(),
  age: z.number().int(),
  role: z.string(),
});

const Alternative = z.object({ missing: z.string(), alternative: z.string() });

const Puzzle = z.object({
  question: z.string(),
  hint: z.string(),
  /** Shown to the parent only, behind a «عرض الإجابة» button. */
  answer: z.string(),
});

const StoryBeat = z.object({
  narration: z.string(),
  /** A question the parent asks the child at this point. */
  question: z.string(),
  choices: z.array(z.string()),
});

const Story = z.object({
  setting: z.string(),
  characters: z.array(z.string()),
  beats: z.array(StoryBeat),
  ending: z.string(),
});

const MazeSpecSchema = z.object({
  rows: z.number().int(),
  cols: z.number().int(),
  seed: z.number().int(),
  startLabel: z.string(),
  goalLabel: z.string(),
});

const Printable = z.object({
  title: z.string(),
  instructions: z.array(z.string()),
  /** For coloring pages: what to draw, element by element, in large simple outlines. */
  drawingGuide: z.array(z.string()),
  maze: MazeSpecSchema.nullable(),
});

export const ActivityContentSchema = z.object({
  title: z.string(),
  activityType: z.enum(ACTIVITY_TYPES),
  ageRange: z.object({ min: z.number().int(), max: z.number().int() }),
  difficulty: z.enum(DIFFICULTIES),
  durationMinutes: z.number().int(),
  location: z.enum(LOCATIONS),
  goal: z.string(),
  materials: z.array(Material),
  steps: z.array(z.string()),
  roles: z.array(Role),
  materialAlternatives: z.array(Alternative),
  safetyNotes: z.array(z.string()),
  parentQuestions: z.array(z.string()),
  puzzle: Puzzle.nullable(),
  printable: Printable.nullable(),
  story: Story.nullable(),
  /** Short notes when the model had to resolve conflicting inputs. */
  assumptions: z.array(z.string()),
});
export type ActivityContent = z.infer<typeof ActivityContentSchema>;

/**
 * What the model is asked to produce. Same as ActivityContent except the maze:
 * the model picks labels only; the server generates a solvable grid.
 */
export const AiActivitySchema = ActivityContentSchema.extend({
  printable: Printable.extend({
    maze: z.object({ startLabel: z.string(), goalLabel: z.string() }).nullable(),
  }).nullable(),
});
export type AiActivity = z.infer<typeof AiActivitySchema>;

// ─────────────────────────────────────────────────────────────
// Generation request (what the parent picks in the form).
// ─────────────────────────────────────────────────────────────
export const GenerateRequestSchema = z
  .object({
    /** Selected child profile ids; empty = use manual ages. */
    childIds: z.array(z.string().uuid()).max(8).default([]),
    allChildren: z.boolean().default(false),
    /** Used when no child profile is selected. */
    ages: z.array(z.number().int().min(AGE_MIN).max(AGE_MAX)).max(8).default([]),
    interests: z.array(z.string().trim().min(1).max(30)).max(6).default([]),
    activityType: z.enum(ACTIVITY_TYPES),
    difficulty: z.enum(DIFFICULTIES).default("easy"),
    durationMinutes: z.number().int().min(5).max(120),
    location: z.enum(LOCATIONS),
    materials: z.array(z.string().trim().min(1).max(40)).max(15).default([]),
    mood: z.string().trim().max(160).optional(),
  })
  .refine((v) => v.childIds.length > 0 || v.allChildren || v.ages.length > 0, {
    message: "اختر طفلًا أو أكثر، أو حدد عمرًا تقريبيًا.",
    path: ["ages"],
  });
export type GenerateRequest = z.infer<typeof GenerateRequestSchema>;

// ─────────────────────────────────────────────────────────────
// Server-side quality & safety checks applied to every AI result.
// Returns a list of problems in plain Arabic/English for a retry prompt.
// ─────────────────────────────────────────────────────────────

/** Materials that should never be suggested for children's activities. */
const BANNED_MATERIALS = [
  "سكين",
  "شفرة",
  "موس",
  "ولاعة",
  "كبريت",
  "شمعة مشتعلة",
  "نار",
  "مبيض",
  "كلور",
  "مواد كيميائية",
  "أسيد",
  "حمض",
  "زجاج",
  "مسدس غراء",
  "غراء حار",
  "مكواة",
  "بطاريات زر",
  "بطارية زر",
  "مغناطيس صغير",
  "مغناطيسات صغيرة",
];
/** Commercial brands / protected characters that must not appear in activities or images. */
const BRAND_NAMES = /lego|ليغو|ليجو|duplo|دوبلو|mega ?bloks|ميغا ?بلوكس|minecraft|ماين ?كرافت|disney|ديزني|marvel|مارفل|pokemon|pokémon|بوكيمون|barbie|باربي|paw patrol|باو باترول|frozen|فروزن|spider-?man|سبايدر ?مان|mickey|ميكي/i;

/** Choking hazards for under-4s. */
const SMALL_PARTS = ["خرز", "بالون", "بالونات", "أزرار صغيرة", "حصى صغيرة", "فول", "حبوب", "عملات معدنية", "دبابيس", "مشابك صغيرة"];

export interface QualityContext {
  ages: number[];
  activityType: ActivityType;
  durationMinutes: number;
}

export function checkActivityQuality(a: AiActivity | ActivityContent, ctx: QualityContext): string[] {
  const problems: string[] = [];
  const text = JSON.stringify(a);
  const youngest = Math.min(...ctx.ages);

  if (a.title.trim().length < 3) problems.push("العنوان قصير جدًا.");
  if (a.steps.length < 3) problems.push("الخطوات أقل من ٣ خطوات عملية.");
  if (a.safetyNotes.length < 1) problems.push("لا توجد تنبيهات سلامة.");
  if (a.materials.length > 0 && a.materialAlternatives.length < 1) problems.push("لا توجد بدائل للأدوات.");
  if (a.activityType !== ctx.activityType) problems.push(`نوع النشاط يجب أن يكون ${ctx.activityType}.`);
  if (a.durationMinutes > ctx.durationMinutes + 10) problems.push("مدة النشاط أطول من الوقت المتاح.");
  if (a.ageRange.min > a.ageRange.max) problems.push("الفئة العمرية غير صحيحة.");

  if (ctx.activityType === "puzzle") {
    if (!a.puzzle || !a.puzzle.answer.trim() || !a.puzzle.hint.trim()) problems.push("اللغز يحتاج سؤالًا وتلميحًا وإجابة في حقل منفصل.");
  }
  if (ctx.activityType === "story") {
    if (!a.story || a.story.beats.length < 3) problems.push("القصة تحتاج ٣ محطات تفاعلية على الأقل.");
  }
  if (PRINTABLE_TYPES.includes(ctx.activityType)) {
    if (!a.printable || a.printable.instructions.length < 2) problems.push("هذا النوع يحتاج تعليمات طباعة/تنفيذ عملية.");
    if (ctx.activityType === "coloring" && (!a.printable || a.printable.drawingGuide.length < 3))
      problems.push("ورقة التلوين تحتاج دليل رسم من ٣ عناصر على الأقل.");
    if (ctx.activityType === "maze" && !a.printable?.maze) problems.push("المتاهة تحتاج تسمية للبداية والنهاية.");
    if (ctx.activityType === "blocks") {
      if (!a.printable || a.printable.instructions.length < 3) problems.push("البناء بالمكعبات يحتاج ٣ خطوات بناء مختصرة على الأقل في تعليمات الطباعة.");
      if (a.materials.length < 1) problems.push("البناء بالمكعبات يحتاج قائمة بالقطع.");
      if (a.materialAlternatives.length < 1) problems.push("البناء بالمكعبات يحتاج بدائل منزلية للقطع.");
    }
  }
  if (BRAND_NAMES.test(text)) problems.push("يجب عدم ذكر علامات تجارية أو منتجات أو شخصيات محمية.");
  if (ctx.ages.length > 1 && a.roles.length < ctx.ages.length) problems.push("يجب توزيع دور مناسب لكل طفل.");

  for (const word of BANNED_MATERIALS) if (text.includes(word) && !mentionedOnlyAsWarning(a, word)) problems.push(`أداة غير آمنة: ${word}.`);
  if (youngest < 4) for (const word of SMALL_PARTS) if (a.materials.some((m) => m.name.includes(word))) problems.push(`قطع صغيرة غير مناسبة لعمر أقل من ٤ سنوات: ${word}.`);

  if (/تشخيص|اضطراب|علاج نفسي|توحد|فرط الحركة|سيضمن|يضمن لك|سيعالج/.test(text)) problems.push("يجب تجنب التشخيص أو الوعود النفسية.");
  return problems;
}

/** A banned word inside a safety note (e.g. "أبعدوا الزجاج") is fine. */
function mentionedOnlyAsWarning(a: AiActivity | ActivityContent, word: string): boolean {
  const outside = JSON.stringify({ ...a, safetyNotes: [] });
  return !outside.includes(word);
}
