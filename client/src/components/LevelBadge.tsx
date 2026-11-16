import { GAMIFICATION, type LevelDef } from "@shared/levels";
import { num } from "../lib/format";
import type { Progress } from "../lib/types";
import { cx } from "./ui";

export const levelById = (id: string) => (GAMIFICATION.levels as LevelDef[]).find((l) => l.id === id) ?? GAMIFICATION.levels[0];

export function LevelBadge({ levelId, size = 48, frame, decorative = true }: { levelId: string; size?: number; frame?: boolean; decorative?: boolean }) {
  const l = levelById(levelId);
  return (
    <span className={cx("inline-flex shrink-0 rounded-full", frame && "p-0.5 ring-2 ring-sun ring-offset-2")} style={{ width: size, height: size }}>
      <img src={l.badge} alt={decorative ? "" : l.badgeAlt} width={size} height={size} className="h-full w-full" />
    </span>
  );
}

export function ProgressCard({ progress, compact }: { progress: Progress; compact?: boolean }) {
  const level = levelById(progress.levelId);
  const next = progress.nextLevelId ? levelById(progress.nextLevelId) : null;
  const pct = Math.round(progress.progress * 100);
  return (
    <div className="flex items-center gap-4">
      <LevelBadge levelId={level.id} size={compact ? 52 : 72} frame={level.unlocks.includes("badgeFrame")} decorative={false} />
      <div className="flex-1">
        <p className="text-sm text-muted-foreground">مستوى الأسرة</p>
        <p className="text-lg font-extrabold">
          {level.emoji} {level.name}
        </p>
        <div
          className="mt-2 h-2.5 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-label={next ? `التقدم نحو ${next.name}` : "أعلى مستوى"}
        >
          <div className="h-full rounded-full bg-linear-to-l from-primary-strong to-teal" style={{ width: `${pct}%` }} />
        </div>
        <p className="mt-1.5 text-sm text-muted-foreground">
          {num(progress.points)} نقطة · {num(progress.completed)} نشاط مكتمل ·{" "}
          {next ? `بقي ${num(progress.remaining)} نقطة للوصول إلى «${next.name}»` : "أنتم في أعلى مستوى 🌸"}
        </p>
      </div>
    </div>
  );
}
