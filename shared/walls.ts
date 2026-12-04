// Walls and doors on a map, and the line of sight they make.
//
// The GM draws walls and doors in the Map editor; each is one straight segment between two points,
// in tiles measured from the map's top-left corner (fractions allowed, so a wall can run along tile
// edges or cut across them). This is the same unit as Universal VTT's grid units (.dd2vtt, .uvtt), so
// an imported `line_of_sight` polyline becomes one wall per pair of points, and each `portals` entry
// becomes a door between its two `bounds` points.
//
// A map without walls has none (`MapInfo.walls` missing), so maps made before walls existed look and
// play the same. Walls only hide anything with the Game setting "Line of sight" on (shared/sight.ts).
import { ActionError } from "./core.ts";
import { newId } from "./id.ts";
import type { MapInfo } from "./types.ts";

/** Most walls (doors included) one map keeps. A large Dungeondraft map has a few hundred segments. */
export const MAX_WALLS = 2000;

/** One straight wall or door, end to end, in tiles. */
export interface Wall {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** A door: blocks sight like a wall while closed. The GM opens and closes it from the table. */
  door?: true;
  /** A door that's open: blocks nothing. */
  open?: true;
  /** Blocks movement but not sight: a window, railing or fence. */
  seeThrough?: true;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
/** Hundredths of a tile, so saved numbers stay short. */
const hundredths = (n: number) => Math.round(n * 100) / 100;

/**
 * A wall as sent by the editor or an import, cleaned: its ends kept on the map (a little past the
 * edge is pulled in) and rounded to hundredths of a tile. Throws when it has no length.
 */
export function cleanWall(map: Pick<MapInfo, "width" | "height">, raw: unknown): Wall {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown, max: number) => {
    const x = Number(v);
    if (!Number.isFinite(x)) throw new ActionError("Draw the wall on the map.");
    return hundredths(Math.min(max, Math.max(0, x)));
  };
  const w: Wall = {
    id: typeof r.id === "string" && ID_RE.test(r.id) ? r.id : newId(),
    x1: n(r.x1, map.width),
    y1: n(r.y1, map.height),
    x2: n(r.x2, map.width),
    y2: n(r.y2, map.height),
  };
  if (w.x1 === w.x2 && w.y1 === w.y2) throw new ActionError("A wall needs two different ends.");
  if (r.door === true) {
    w.door = true;
    if (r.open === true) w.open = true;
  } else if (r.seeThrough === true) w.seeThrough = true;
  return w;
}

/**
 * Walls as saved (by hand, an older version or an import), cleaned in place: bad ones dropped,
 * duplicate ids renamed, at most MAX_WALLS kept, and none at all stored as no `walls`.
 */
export function cleanWalls(map: MapInfo) {
  const raw = (map as { walls?: unknown }).walls;
  if (!Array.isArray(raw)) return void delete map.walls;
  const seen = new Set<string>();
  const out: Wall[] = [];
  for (const r of raw) {
    if (out.length >= MAX_WALLS) break;
    try {
      const w = cleanWall(map, r);
      if (seen.has(w.id)) w.id = newId();
      seen.add(w.id);
      out.push(w);
    } catch {
      // No length, or not numbers: nothing to keep.
    }
  }
  if (out.length) map.walls = out;
  else delete map.walls;
}

/**
 * The walls along a line through several points (a Universal VTT `line_of_sight` entry, or a wall the
 * GM draws corner to corner): one wall per pair of points in a row.
 */
export function wallsAlong(points: { x: number; y: number }[], extra: Partial<Pick<Wall, "door" | "seeThrough">> = {}): Omit<Wall, "id">[] {
  const out: Omit<Wall, "id">[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (a.x === b.x && a.y === b.y) continue;
    out.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...extra });
  }
  return out;
}

/** Whether a wall stops sight now: walls and closed doors do; open doors and see-through walls don't. */
export function blocksSight(w: Wall): boolean {
  return w.door ? !w.open : !w.seeThrough;
}

/** Whether a wall stops a token moving across it: everything but an open door. */
export function blocksMove(w: Wall): boolean {
  return !(w.door && w.open);
}
