// Deterministic maze generator (recursive backtracker). The AI only chooses the theme
// and size; the maze itself is generated here so it is always solvable and printable.

export interface MazeSpec {
  rows: number;
  cols: number;
  seed: number;
  startLabel: string;
  goalLabel: string;
}

/** For each cell: walls [top, right, bottom, left] in screen coordinates. */
export type MazeGrid = boolean[][][];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateMaze(rows: number, cols: number, seed: number): MazeGrid {
  const rand = mulberry32(seed);
  const grid: MazeGrid = Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => [true, true, true, true]),
  );
  const visited = Array.from({ length: rows }, () => Array<boolean>(cols).fill(false));
  const stack: [number, number][] = [[0, 0]];
  visited[0][0] = true;
  const dirs: [number, number, number, number][] = [
    [-1, 0, 0, 2],
    [0, 1, 1, 3],
    [1, 0, 2, 0],
    [0, -1, 3, 1],
  ];
  while (stack.length) {
    const [r, c] = stack[stack.length - 1];
    const options = dirs.filter(([dr, dc]) => {
      const nr = r + dr;
      const nc = c + dc;
      return nr >= 0 && nr < rows && nc >= 0 && nc < cols && !visited[nr][nc];
    });
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [dr, dc, wall, opposite] = options[Math.floor(rand() * options.length)];
    const nr = r + dr;
    const nc = c + dc;
    grid[r][c][wall] = false;
    grid[nr][nc][opposite] = false;
    visited[nr][nc] = true;
    stack.push([nr, nc]);
  }
  return grid;
}

/** Maze size that suits a child's age (younger → fewer, larger cells). */
export function mazeSizeForAge(age: number, difficulty: "easy" | "medium" | "advanced"): { rows: number; cols: number } {
  const base = age <= 4 ? 5 : age <= 6 ? 7 : age <= 9 ? 10 : 13;
  const bump = difficulty === "easy" ? -1 : difficulty === "advanced" ? 2 : 0;
  const n = Math.max(4, Math.min(16, base + bump));
  return { rows: n, cols: n };
}
