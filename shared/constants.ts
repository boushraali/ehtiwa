// Shared vocabulary used by the client, the server, the AI prompt and the database CHECK constraints.
// Keep keys stable: they are stored in the database. Labels can change freely.

export const ACTIVITY_TYPES = [
  "story",
  "maze",
  "coloring",
  "puzzle",
  "challenge",
  "movement",
  "building",
  "blocks",
  "art_home",
] as const;
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export const ACTIVITY_TYPE_LABELS: Record<ActivityType, string> = {
  story: "قصة تفاعلية واقعية",
  maze: "متاهة",
  coloring: "ورقة تلوين",
  puzzle: "ألغاز منطقية",
  challenge: "تحديات",
  movement: "ألعاب حركية",
  building: "تركيب وبناء",
  blocks: "بناء بالمكعبات",
  art_home: "نشاط فني أو منزلي",
};

export const ACTIVITY_TYPE_EMOJI: Record<ActivityType, string> = {
  story: "📖",
  maze: "🌀",
  coloring: "🖍️",
  puzzle: "🧩",
  challenge: "🏁",
  movement: "🤸",
  building: "🏗️",
  blocks: "🧱",
  art_home: "🎨",
};

/** Types whose result must include printable instructions. */
export const PRINTABLE_TYPES: readonly ActivityType[] = ["maze", "coloring", "building", "blocks"];

/** Types that get an AI-generated visual (coloring page / blocks reference image). */
export const IMAGE_TYPES = ["coloring", "blocks"] as const;
export type ImageKind = (typeof IMAGE_TYPES)[number];
export const isImageType = (t: string): t is ImageKind => (IMAGE_TYPES as readonly string[]).includes(t);

export const DIFFICULTIES = ["easy", "medium", "advanced"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: "سهل",
  medium: "متوسط",
  advanced: "متقدم",
};

export const LOCATIONS = ["indoor", "outdoor", "either"] as const;
export type Location = (typeof LOCATIONS)[number];
export const LOCATION_LABELS: Record<Location, string> = {
  indoor: "داخل المنزل",
  outdoor: "خارج المنزل",
  either: "داخل المنزل أو خارجه",
};

export const TIME_OPTIONS = [10, 20, 30, 45, 60] as const;
export const TIME_LABELS: Record<number, string> = {
  10: "١٠ دقائق",
  20: "٢٠ دقيقة",
  30: "٣٠ دقيقة",
  45: "٤٥ دقيقة",
  60: "ساعة",
};

export const INTERESTS = [
  "الحيوانات",
  "الألوان",
  "القصص",
  "السيارات",
  "المهن",
  "الطبيعة",
  "الفضاء",
  "الألغاز",
  "الرياضة",
  "الطبخ",
  "الموسيقى",
  "البناء",
] as const;

export const COMMON_MATERIALS = [
  "ورق",
  "أقلام ألوان",
  "ألوان شمعية",
  "مقص آمن للأطفال",
  "لاصق",
  "كرتون فارغ",
  "كرة",
  "وسائد",
  "أكواب بلاستيكية",
  "خيط صوف",
  "صلصال",
  "مكعبات",
] as const;

export const AGE_MIN = 2;
export const AGE_MAX = 14;

// ── Post-activity survey ── every answer is optional.
export const SURVEY_DURATIONS = ["lt15", "15_30", "30_60", "gt60"] as const;
export type SurveyDuration = (typeof SURVEY_DURATIONS)[number];
export const SURVEY_DURATION_LABELS: Record<SurveyDuration, string> = {
  lt15: "أقل من ١٥ دقيقة",
  "15_30": "من ١٥ إلى ٣٠ دقيقة",
  "30_60": "من ٣٠ إلى ٦٠ دقيقة",
  gt60: "أكثر من ساعة",
};
/** Midpoint used for "minutes recorded (approx.)" in reports. */
export const SURVEY_DURATION_MINUTES: Record<SurveyDuration, number> = {
  lt15: 10,
  "15_30": 22,
  "30_60": 45,
  gt60: 75,
};

export const FEELINGS = ["happy", "excited", "calm", "tired", "not_enjoyed", "other"] as const;
export type Feeling = (typeof FEELINGS)[number];
export const FEELING_LABELS: Record<Feeling, string> = {
  happy: "سعيد",
  excited: "متحمس",
  calm: "هادئ",
  tired: "متعب",
  not_enjoyed: "لم يستمتع بالنشاط",
  other: "شعور آخر",
};
export const FEELING_EMOJI: Record<Feeling, string> = {
  happy: "😊",
  excited: "🤩",
  calm: "😌",
  tired: "🥱",
  not_enjoyed: "😕",
  other: "💭",
};

export const ENGAGEMENT = ["high", "medium", "low"] as const;
export type Engagement = (typeof ENGAGEMENT)[number];
export const ENGAGEMENT_LABELS: Record<Engagement, string> = {
  high: "متفاعل جدًا",
  medium: "متفاعل أحيانًا",
  low: "قليل التفاعل",
};

export const PARTICIPATION = ["full", "partial", "encouraged", "none"] as const;
export type Participation = (typeof PARTICIPATION)[number];
export const PARTICIPATION_LABELS: Record<Participation, string> = {
  full: "شارك طوال النشاط",
  partial: "شارك أحيانًا",
  encouraged: "احتاج إلى تشجيع",
  none: "لم يرغب بالمشاركة",
};

// ── Community safety ──
export const REPORT_REASONS = [
  "personal_info",
  "bullying",
  "inappropriate",
  "photo_without_consent",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  personal_info: "معلومات شخصية",
  bullying: "تنمّر أو إساءة",
  inappropriate: "محتوى غير مناسب",
  photo_without_consent: "صورة منشورة دون موافقة",
  other: "سبب آخر",
};
/**
 * Reasons treated as a possible child-safety concern: the reported content is hidden
 * from the public feed immediately, until a human reviewer decides.
 */
export const CHILD_SAFETY_REASONS: readonly ReportReason[] = [
  "personal_info",
  "photo_without_consent",
  "inappropriate",
];

export const TEXT_STATUSES = ["pending_review", "approved", "needs_review", "rejected"] as const;
export type TextStatus = (typeof TEXT_STATUSES)[number];
export const TEXT_STATUS_LABELS: Record<TextStatus, string> = {
  pending_review: "بانتظار المراجعة",
  approved: "منشور",
  needs_review: "يحتاج مراجعة بشرية",
  rejected: "مرفوض",
};

export const PHOTO_STATUSES = ["none", "pending_human", "approved", "rejected"] as const;
export type PhotoStatus = (typeof PHOTO_STATUSES)[number];

export const ACCEPTED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"] as const;
