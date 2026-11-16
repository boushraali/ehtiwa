import { AiActivitySchema, checkActivityQuality, type ActivityContent, type AiActivity } from "../../../shared/activity";
import { ACTIVITY_TYPE_LABELS, DIFFICULTY_LABELS, LOCATION_LABELS, type ActivityType, type Difficulty, type Location } from "../../../shared/constants";
import { mazeSizeForAge } from "../../../shared/maze";
import { AiError, getLlm } from "./provider";

/** The ONLY data sent to the model. No names, photos, account or family data. */
export interface AnonymousGenerationInput {
  children: { label: string; age: number }[];
  interests: string[];
  activityType: ActivityType;
  difficulty: Difficulty;
  durationMinutes: number;
  location: Location;
  materials: string[];
  mood?: string;
}

const SYSTEM_PROMPT = `You design real-world, screen-free activities that a parent does together with their children at home or outdoors, for Saudi families using the Arabic app «احتواء».

Write every user-facing string in clear, warm Modern Standard Arabic suitable for Saudi families. Use simple words a parent can read aloud. Respect local culture and values.

The activity must:
- Match the parent's selections exactly: activity type, difficulty, time available, place, available materials, interests, and the optional mood/wish.
- Be practical in real life, away from screens, and fit the children's ages and the available time (durationMinutes must not exceed the time available).
- Use the materials the family listed; when something else is needed, list it as optional and give an alternative in materialAlternatives.
- When there is more than one child, work for all ages together and give each child (use the given labels such as «الطفل ١») an age-appropriate role in roles. With one child, roles may be empty or contain one entry.
- Include concrete numbered-style steps (3–8), at least one age-appropriate safety note, and 2–4 short questions the parent can ask during or after the activity.
- Never suggest dangerous tools or materials (knives, blades, fire, matches, lighters, hot glue guns, irons, chemicals, bleach, glass, button batteries, small magnets). For children under 4, avoid small parts that can be swallowed (beads, balloons, small buttons, coins, beans).
- Never give medical or psychological diagnoses, never mention disorders, and never promise psychological or developmental outcomes. Describe goals modestly (e.g. «فرصة لـ…»).
- If the inputs conflict (e.g. outdoor movement game with 10 minutes and no materials, or an age outside the difficulty), choose a simple, safe alternative that still respects the selected activity type, and state your assumption briefly in assumptions. Otherwise leave assumptions empty.

Type-specific requirements:
- story: an interactive, realistic, coherent story appropriate for the youngest child. Fill story with a setting, characters, at least 3 beats (each with narration, a question for the child, and 2–3 choices), and an ending. Steps explain how the parent runs the story.
- puzzle: fill puzzle with one clear logic puzzle, a helpful hint, and the correct answer in the separate answer field (never reveal the answer in question, hint, or steps).
- maze: fill printable with a title, practical printing/solving instructions, empty drawingGuide, and maze with short Arabic labels for the start and goal that fit the interests (the app draws the maze grid itself).
- coloring: fill printable with a title, printing instructions, and drawingGuide: 3–6 concrete elements to draw as large simple outlines, in order, so the parent can draw or print the page.
- building: fill printable with a title and concrete build instructions/plan (sizes, order of assembly); drawingGuide may be empty; maze null.
- blocks: a simple, age-appropriate build with ordinary generic building blocks (wooden or plastic stacking/interlocking blocks the family already has). materials = the pieces needed with approximate counts by size/colour (e.g. «٨ مكعبات كبيرة»); materialAlternatives = household substitutes (cardboard boxes, cups, books). printable = title + 3–7 short numbered build steps, plus drawingGuide with 2–4 short phrases describing what the finished build looks like (used to draw a reference picture). Never name brands, commercial sets, or characters; never require special or rare pieces.
- coloring: drawingGuide items must describe large, simple, child-friendly shapes (no tiny details), suitable for a black-and-white line drawing.
- Never mention commercial brands, products, or copyrighted characters in any activity.
- Other types: printable may be null unless something printable is genuinely useful.
Set fields that do not apply to null (puzzle, story, printable) and use empty arrays where nothing applies.`;

function describeInput(i: AnonymousGenerationInput): string {
  return JSON.stringify(
    {
      children: i.children,
      interests: i.interests,
      activityType: `${i.activityType} (${ACTIVITY_TYPE_LABELS[i.activityType]})`,
      difficulty: `${i.difficulty} (${DIFFICULTY_LABELS[i.difficulty]})`,
      timeAvailableMinutes: i.durationMinutes,
      place: `${i.location} (${LOCATION_LABELS[i.location]})`,
      availableMaterials: i.materials.length ? i.materials : ["لم تُحدد أدوات — اقترح نشاطًا بأدوات منزلية بسيطة جدًا"],
      parentWishOrChildMood: i.mood || null,
    },
    null,
    2,
  );
}

export async function generateActivity(input: AnonymousGenerationInput): Promise<{ content: ActivityContent; model: string; provider: string }> {
  const llm = getLlm();
  if (!llm) throw new AiError("AI_NOT_CONFIGURED", "not configured");

  const ages = input.children.map((c) => c.age);
  const ctx = { ages, activityType: input.activityType, durationMinutes: input.durationMinutes };
  let user = `Design one activity for these selections:\n${describeInput(input)}`;

  let lastProblems: string[] = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { output: draft, model } = await llm.generateStructured({ system: SYSTEM_PROMPT, user, schema: AiActivitySchema });
    const problems = checkActivityQuality(draft, ctx);
    if (!problems.length) return { content: finalize(draft, input), model, provider: llm.provider };
    lastProblems = problems;
    user = `${user}\n\nYour previous draft had these problems; produce a corrected activity:\n- ${problems.join("\n- ")}`;
  }
  throw new AiError("AI_INVALID_OUTPUT", `quality: ${lastProblems.length} problems`);
}

/** Server-side post-processing: generate the maze grid, clamp ranges, keep labels neutral. */
function finalize(a: AiActivity, input: AnonymousGenerationInput): ActivityContent {
  const ages = input.children.map((c) => c.age);
  const youngest = Math.min(...ages);
  const oldest = Math.max(...ages);
  let printable: ActivityContent["printable"] = null;
  if (a.printable) {
    const maze = a.printable.maze
      ? { ...mazeSizeForAge(youngest, input.difficulty), seed: Math.floor(Math.random() * 2 ** 31), ...a.printable.maze }
      : null;
    printable = { ...a.printable, maze };
  }
  if (input.activityType === "maze" && !printable?.maze) {
    printable = {
      title: printable?.title ?? a.title,
      instructions: printable?.instructions ?? ["اطبعوا المتاهة وابدؤوا من البداية حتى تصلوا إلى النهاية."],
      drawingGuide: [],
      maze: { ...mazeSizeForAge(youngest, input.difficulty), seed: Math.floor(Math.random() * 2 ** 31), startLabel: "البداية", goalLabel: "النهاية" },
    };
  }
  // Models sometimes write «الطفل ١» (Arabic-Indic digits) for «الطفل 1»; map back to the exact input labels
  // so the browser can show each child's nickname next to their role.
  const toLatin = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => String((d.charCodeAt(0) & 0xf) % 10));
  const roles = a.roles.map((r) => {
    const n = toLatin(r.childLabel).match(/\d+/)?.[0];
    const match = input.children.find((c) => c.label === toLatin(r.childLabel).trim()) ?? (n ? input.children[Number(n) - 1] : undefined);
    return match ? { ...r, childLabel: match.label, age: match.age } : r;
  });
  return {
    ...a,
    roles,
    activityType: input.activityType,
    ageRange: { min: Math.max(2, Math.min(a.ageRange.min, youngest)), max: Math.min(14, Math.max(a.ageRange.max, oldest)) },
    durationMinutes: Math.max(5, Math.min(a.durationMinutes, input.durationMinutes + 10)),
    printable,
    puzzle: input.activityType === "puzzle" ? a.puzzle : a.puzzle ?? null,
  };
}
