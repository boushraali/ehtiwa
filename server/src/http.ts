import type { ZodType } from "zod";
import { badRequest } from "./errors";

/** Validate input with Zod and turn failures into a friendly 400. */
export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const r = schema.safeParse(data);
  if (!r.success) {
    const fields = Object.fromEntries(r.error.issues.map((i) => [i.path.join(".") || "_", i.message]));
    throw badRequest("بعض الحقول غير صحيحة. راجعوا المدخلات وحاولوا مرة أخرى.", { fields });
  }
  return r.data;
}

export function ageFrom(birthYear: number, birthMonth: number | null, now = new Date()): number {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  let age = y - birthYear;
  if (birthMonth && m < birthMonth) age -= 1;
  return Math.max(0, age);
}

export function ageBand(age: number): "2-4" | "5-7" | "8-10" | "11-14" {
  if (age <= 4) return "2-4";
  if (age <= 7) return "5-7";
  if (age <= 10) return "8-10";
  return "11-14";
}

export interface ActivityRow {
  id: string;
  family_id: string | null;
  source: string;
  activity_type: string;
  title: string;
  age_min: number;
  age_max: number;
  difficulty: string;
  duration_minutes: number;
  location: string;
  interests: string[];
  content: unknown;
  ai_model: string | null;
  saved: boolean;
  created_at: Date;
}

export const toActivity = (r: ActivityRow) => ({
  id: r.id,
  source: r.source,
  saved: r.saved,
  activityType: r.activity_type,
  title: r.title,
  ageMin: r.age_min,
  ageMax: r.age_max,
  difficulty: r.difficulty,
  durationMinutes: r.duration_minutes,
  location: r.location,
  interests: r.interests,
  content: r.content,
  aiModel: r.ai_model,
  createdAt: r.created_at,
});
