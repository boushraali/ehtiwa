// Central, editable gamification rules. Both the server (awarding points, gating
// features) and the client (progress UI) read from here — change values in one place.

export type PerkStatus = "active" | "planned";
export type LevelFeature = "stories" | "archive" | "badgeFrame" | "weeklyChallenges" | "activityPlan";

export interface LevelDef {
  id: "seed" | "roots" | "bloom";
  name: string;
  emoji: string;
  /** Inclusive threshold, in points (or completed activities when basis = "activities"). */
  min: number;
  badge: string;
  badgeAlt: string;
  summary: string;
  perks: { text: string; status: PerkStatus }[];
  unlocks: LevelFeature[];
}

export const GAMIFICATION = {
  /** Points granted once per completed activity run — private or public alike. */
  pointsPerCompletedActivity: 10,
  /** What `min` is measured in. */
  basis: "points" as "points" | "activities",
  /** Likes, comments and public sharing never grant points. Documented here on purpose. */
  pointsForSocialInteractions: 0,
  levels: [
    {
      id: "seed",
      name: "بذرة الألفة",
      emoji: "🌱",
      min: 0,
      badge: "/badges/seed.svg",
      badgeAlt: "شارة بذرة الألفة: قلب تنبت منه ورقة",
      summary: "اقتراح الأنشطة، ملف الأسرة، المشاركة الخاصة أو العامة، والتفاعل الأساسي في المجتمع",
      perks: [
        { text: "اقتراح أنشطة تناسب عمر الطفل واهتماماته.", status: "active" },
        { text: "توثيق الأنشطة في سجل الأسرة.", status: "active" },
        { text: "اختيار المشاركة الخاصة أو العامة.", status: "active" },
        { text: "متابعة حسابات عائلية والتفاعل مع المجتمع.", status: "active" },
      ],
      unlocks: [],
    },
    {
      id: "roots",
      name: "جذور المودة",
      emoji: "🌿",
      min: 50,
      badge: "/badges/roots.svg",
      badgeAlt: "شارة جذور المودة: قلب تحيط به جذور",
      summary: "قصص ذكريات الأسرة لمدة ٢٤ ساعة مع أرشيف عائلي خاص",
      perks: [
        { text: "عرض ذكرى النشاط كقصة تظهر لأسرتكم لمدة ٢٤ ساعة.", status: "active" },
        { text: "حفظ القصص في أرشيف خاص بالأسرة.", status: "active" },
        { text: "استعراض الذكريات السابقة في صفحة واحدة.", status: "active" },
      ],
      unlocks: ["stories", "archive"],
    },
    {
      id: "bloom",
      name: "رابطة تزهر",
      emoji: "🌸",
      min: 150,
      badge: "/badges/bloom.svg",
      badgeAlt: "شارة رابطة تزهر: قلب مزهر",
      summary: "إطار مميز للشارة، وتحديات أسبوعية وخطة أنشطة (قريبًا)",
      perks: [
        { text: "إطار مميز لشارة الأسرة في الملف ومجتمع احتواء.", status: "active" },
        { text: "تحديات عائلية أسبوعية.", status: "planned" },
        { text: "خطة أنشطة مقترحة وفق اهتمامات الأسرة.", status: "planned" },
      ],
      unlocks: ["badgeFrame", "weeklyChallenges", "activityPlan"],
    },
  ] satisfies LevelDef[],
};

export interface LevelProgress {
  level: LevelDef;
  next: LevelDef | null;
  value: number;
  /** 0..1 progress towards the next level (1 at the top level). */
  progress: number;
  remaining: number;
}

export function levelFor(points: number, completedActivities: number): LevelProgress {
  const value = GAMIFICATION.basis === "points" ? points : completedActivities;
  const levels = GAMIFICATION.levels as LevelDef[];
  let idx = 0;
  for (let i = 0; i < levels.length; i++) if (value >= levels[i].min) idx = i;
  const level = levels[idx];
  const next = levels[idx + 1] ?? null;
  const progress = next ? (value - level.min) / (next.min - level.min) : 1;
  return { level, next, value, progress: Math.max(0, Math.min(1, progress)), remaining: next ? next.min - value : 0 };
}

export function hasFeature(points: number, completed: number, feature: LevelFeature): boolean {
  const { level } = levelFor(points, completed);
  const levels = GAMIFICATION.levels as LevelDef[];
  return levels.filter((l) => l.min <= level.min).some((l) => l.unlocks.includes(feature));
}
