import { useMemo } from "react";
import { generateMaze, type MazeSpec } from "@shared/maze";

/** Printable maze rendered as SVG from a deterministic seed (always solvable). */
export function MazeSvg({ spec }: { spec: MazeSpec }) {
  const grid = useMemo(() => generateMaze(spec.rows, spec.cols, spec.seed), [spec.rows, spec.cols, spec.seed]);
  const cell = 40;
  const pad = 30;
  const w = spec.cols * cell + pad * 2;
  const h = spec.rows * cell + pad * 2 + 30;
  const lines: string[] = [];
  grid.forEach((row, r) =>
    row.forEach(([top, right, bottom, left], c) => {
      const x = pad + c * cell;
      const y = pad + 20 + r * cell;
      // Leave openings at the entrance (top-left cell's top) and exit (bottom-right cell's bottom).
      if (top && !(r === 0 && c === 0)) lines.push(`M${x} ${y}h${cell}`);
      if (left) lines.push(`M${x} ${y}v${cell}`);
      if (bottom && !(r === spec.rows - 1 && c === spec.cols - 1)) lines.push(`M${x} ${y + cell}h${cell}`);
      if (right) lines.push(`M${x + cell} ${y}v${cell}`);
    }),
  );
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="mx-auto w-full max-w-xl" role="img" aria-label={`متاهة من ${spec.startLabel} إلى ${spec.goalLabel}`}>
      <rect width={w} height={h} fill="white" />
      <text x={pad + cell / 2} y={pad + 8} textAnchor="middle" fontSize="16" fontWeight="700" fill="#2f7a5c" fontFamily="Tajawal, sans-serif">
        ⬇ {spec.startLabel}
      </text>
      <path d={lines.join("")} stroke="#1f2937" strokeWidth="3.5" strokeLinecap="round" fill="none" />
      <text x={pad + (spec.cols - 0.5) * cell} y={pad + 20 + spec.rows * cell + 24} textAnchor="middle" fontSize="16" fontWeight="700" fill="#2b6ca3" fontFamily="Tajawal, sans-serif">
        {spec.goalLabel} ⬇
      </text>
    </svg>
  );
}
