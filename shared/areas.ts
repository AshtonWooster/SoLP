// Measuring and area templates. Distances use the ruleset's tile count (shared/ruleset.ts
// `moveCost`: a diagonal step is one tile, as for movement and Page range).
//
// - The ruler is on each screen only (nothing is sent or saved): press on a tile and drag to another.
// - Area templates are shapes the GM puts on the table for everyone to see (a burst, a line or a
//   cone), kept on the table until removed. A table without any (`TableState.areas` missing) is
//   unchanged.
// - While a Mass Attack is being aimed, screens shade the tiles it can reach (`massAttackArea`).
import { ActionError } from "./core.ts";
import { newId } from "./id.ts";
import { isMassAttack, moveCost, pageRange } from "./ruleset.ts";
import type { Page } from "./character.ts";
import type { MapInfo, TableState, Token } from "./types.ts";

export type AreaShape = "burst" | "line" | "cone";

export const AREA_SHAPES: { key: AreaShape; label: string; hint: string }[] = [
  { key: "burst", label: "Burst", hint: "Every tile within the size of a point. Click its middle." },
  { key: "line", label: "Line", hint: "A line one tile wide. Click where it starts, then which way it goes." },
  { key: "cone", label: "Cone", hint: "A quarter-turn wedge. Click its point, then which way it faces." },
];

/** Most templates on a table at once. */
export const MAX_AREAS = 20;
/** Largest size, in tiles. */
export const MAX_AREA_SIZE = 30;
export const AREA_COLORS = ["#e0b04f", "#d9534f", "#5c8fe0", "#6cc070", "#9b7ede"];

/** A shape on the table. Positions are tiles; (tx, ty) is the tile it points at (lines and cones). */
export interface AreaTemplate {
  id: string;
  shape: AreaShape;
  x: number;
  y: number;
  /** In tiles: a burst's reach, a line's or cone's length. */
  size: number;
  tx?: number;
  ty?: number;
  color?: string;
  label?: string;
}

/** Tiles from one tile to another, the way movement and range count them. */
export const tilesBetween = (a: { x: number; y: number }, b: { x: number; y: number }) => moveCost(a, b);

const onMap = (map: Pick<MapInfo, "width" | "height">, x: number, y: number) => x >= 0 && y >= 0 && x < map.width && y < map.height;

/** The tiles a template covers, as "x,y". */
export function areaTiles(map: Pick<MapInfo, "width" | "height">, a: AreaTemplate): Set<string> {
  const out = new Set<string>();
  const add = (x: number, y: number) => onMap(map, x, y) && out.add(`${x},${y}`);
  if (a.shape === "burst") {
    for (let y = a.y - a.size; y <= a.y + a.size; y++) for (let x = a.x - a.size; x <= a.x + a.size; x++) add(x, y);
    return out;
  }
  const dx = (a.tx ?? a.x + 1) - a.x;
  const dy = (a.ty ?? a.y) - a.y;
  if (!dx && !dy) return (add(a.x, a.y), out);
  const angle = Math.atan2(dy, dx);
  if (a.shape === "line") {
    // Steps along the line, a tile at a time, until it has run `size` tiles.
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 1; i <= a.size; i++) add(Math.round(a.x + sx * i), Math.round(a.y + sy * i));
    return out;
  }
  // A cone: tiles up to `size` away whose middle lies within 45° either side of where it faces.
  for (let y = a.y - a.size; y <= a.y + a.size; y++) {
    for (let x = a.x - a.size; x <= a.x + a.size; x++) {
      if (x === a.x && y === a.y) continue;
      let d = Math.atan2(y - a.y, x - a.x) - angle;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) <= Math.PI / 4 + 1e-9) add(x, y);
    }
  }
  return out;
}

/** A template as sent by a screen, cleaned to the map. Throws when it isn't one. */
export function cleanArea(map: Pick<MapInfo, "width" | "height">, raw: unknown): AreaTemplate {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const shape = AREA_SHAPES.some((s) => s.key === r.shape) ? (r.shape as AreaShape) : undefined;
  if (!shape) throw new ActionError("Pick a burst, line or cone.");
  const int = (v: unknown, lo: number, hi: number) => {
    const n = Math.round(Number(v));
    if (!Number.isFinite(n)) throw new ActionError("Put the shape on the map.");
    return Math.max(lo, Math.min(hi, n));
  };
  const a: AreaTemplate = {
    id: newId(),
    shape,
    x: int(r.x, 0, map.width - 1),
    y: int(r.y, 0, map.height - 1),
    size: int(r.size ?? 1, 1, MAX_AREA_SIZE),
  };
  if (shape !== "burst") {
    a.tx = int(r.tx, -MAX_AREA_SIZE, map.width + MAX_AREA_SIZE);
    a.ty = int(r.ty, -MAX_AREA_SIZE, map.height + MAX_AREA_SIZE);
    if (a.tx === a.x && a.ty === a.y) throw new ActionError("Click which way it goes.");
  }
  if (typeof r.color === "string" && AREA_COLORS.includes(r.color)) a.color = r.color;
  const label = typeof r.label === "string" ? r.label.trim().slice(0, 40) : "";
  if (label) a.label = label;
  return a;
}

/** The GM puts a template on the table. */
export function placeArea(table: TableState, raw: unknown): AreaTemplate {
  if ((table.areas?.length ?? 0) >= MAX_AREAS) throw new ActionError(`The table holds at most ${MAX_AREAS} shapes. Remove one first.`);
  const a = cleanArea(table.map, raw);
  (table.areas ??= []).push(a);
  return a;
}

/** The GM takes one template off the table, or all of them (no id). Returns false if nothing changed. */
export function removeArea(table: TableState, id?: unknown): boolean {
  if (!table.areas?.length) return false;
  const before = table.areas.length;
  table.areas = id === undefined ? [] : table.areas.filter((a) => a.id !== id);
  const changed = table.areas.length !== before;
  if (!table.areas.length) delete table.areas;
  return changed;
}

/**
 * While a Mass Attack is being aimed: the attacker and the tiles its Page reaches, so screens can
 * shade the area before it's used. Undefined for any other Page, or when nothing is being aimed.
 */
export function massAttackArea(table: TableState): { from: Token; range: number; tiles: Set<string> } | undefined {
  const aim = table.combat?.aim;
  if (!aim) return undefined;
  const from = table.tokens[aim.tokenId];
  const page: Page | undefined = table.combat!.pages[aim.pageId] ?? from?.pages?.find((p) => p.id === aim.pageId);
  if (!from || !page || !isMassAttack(page.type)) return undefined;
  const range = pageRange(page);
  return { from, range, tiles: areaTiles(table.map, { id: "mass", shape: "burst", x: from.x, y: from.y, size: range }) };
}
