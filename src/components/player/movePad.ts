// The phone's movement arrows (MoveMap.tsx): the 8 tiles around a character, and which of them it can step to.
import { occupied } from "../../../shared/core.ts";
import type { TableState, Token } from "../../../shared/types.ts";

export interface PadStep {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
  x: number;
  y: number;
  /** It can step there now: on the map, nobody there, and (on a turn in combat) within the Movement left. */
  ok: boolean;
}

/** The arrows in reading order, top left to bottom right, with the middle (the character) left out. */
export const PAD_DIRS: ReadonlyArray<readonly [-1 | 0 | 1, -1 | 0 | 1]> = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

/**
 * Each arrow's tile. `reachable` is the tiles lit on a turn in combat (shared/engine.ts reachableTiles),
 * which already counts walls, terrain and Movement; outside combat it's missing and any free tile on the
 * map will do.
 */
export function padSteps(table: TableState, mine: Pick<Token, "id" | "x" | "y">, reachable?: Set<string>): PadStep[] {
  const { width, height } = table.map;
  return PAD_DIRS.map(([dx, dy]) => {
    const x = mine.x + dx;
    const y = mine.y + dy;
    const onMap = x >= 0 && y >= 0 && x < width && y < height;
    const ok = onMap && (reachable ? reachable.has(`${x},${y}`) : !occupied(table, x, y, mine.id));
    return { dx, dy, x, y, ok };
  });
}
