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
  /**
   * A secret door (doors only): players see a plain wall until it's found (a search, a noticed
   * Insight roll, or the GM revealing it). Opening it reveals it too.
   */
  secret?: true;
  /** A locked door (doors only): it won't open until unlocked by the GM or by someone holding `key`. */
  locked?: true;
  /** The name of the item that unlocks it (any item with that name, case ignored). */
  key?: string;
  /** Hidden things only (a secret door): the Insight Story Roll total that notices it when a character comes near. */
  notice?: number;
  /** A breakable wall or door: Health left. At 0 it's gone. */
  hp?: number;
}

/** A change to one wall from the editor: false, "" and 0 clear a field (they survive being sent; undefined doesn't). */
export interface WallPatch {
  secret?: boolean;
  open?: boolean;
  locked?: boolean;
  key?: string;
  notice?: number;
  hp?: number;
}

/** Most Health a breakable wall or object has. */
export const MAX_THING_HP = 999;
/** Longest key name. */
export const KEY_NAME_MAX = 60;
/** Highest Story Roll total a search, trap or notice can ask for. */
export const MAX_NEED = 99;

/** A whole number from min to max, or undefined when it isn't a positive number. */
export function cleanCount(v: unknown, max: number): number | undefined {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(max, n) : undefined;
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
    // An open door has been found, so it's no secret any more.
    else if (r.secret === true) w.secret = true;
    if (r.locked === true && r.open !== true) w.locked = true;
    const key = typeof r.key === "string" ? r.key.trim().slice(0, KEY_NAME_MAX) : "";
    if (key) w.key = key;
  } else if (r.seeThrough === true) w.seeThrough = true;
  const notice = w.secret ? cleanCount(r.notice, MAX_NEED) : undefined;
  if (notice) w.notice = notice;
  const hp = cleanCount(r.hp, MAX_THING_HP);
  if (hp) w.hp = hp;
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

/** How far a point is from a wall, in tiles. */
export function distanceToWall(w: Pick<Wall, "x1" | "y1" | "x2" | "y2">, p: { x: number; y: number }): number {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2)) : 0;
  return Math.hypot(p.x - (w.x1 + t * dx), p.y - (w.y1 + t * dy));
}

/** The wall nearest a point, if one is within `reach` tiles (for clicking a wall or door). */
export function wallAt(walls: Wall[] | undefined, p: { x: number; y: number }, reach = 0.3, only?: (w: Wall) => boolean): Wall | undefined {
  let best: Wall | undefined;
  let bestD = reach;
  for (const w of walls ?? []) {
    if (only && !only(w)) continue;
    const d = distanceToWall(w, p);
    if (d <= bestD) {
      best = w;
      bestD = d;
    }
  }
  return best;
}

/** A point the GM clicks while drawing walls: on the nearest tile corner when snapping, otherwise to a hundredth of a tile. */
export function wallPoint(p: { x: number; y: number }, snap: boolean, map: Pick<MapInfo, "width" | "height">): { x: number; y: number } {
  const at = (v: number, max: number) => Math.min(max, Math.max(0, snap ? Math.round(v) : hundredths(v)));
  return { x: at(p.x, map.width), y: at(p.y, map.height) };
}

export type WallKind = "wall" | "door" | "secret" | "window";

export const WALL_KINDS: { key: WallKind; label: string; hint: string }[] = [
  { key: "wall", label: "Wall", hint: "Blocks sight and movement" },
  { key: "door", label: "Door", hint: "Like a wall while closed; open it from the table" },
  { key: "secret", label: "Secret door", hint: "Players see a wall until it's found" },
  { key: "window", label: "Window", hint: "Blocks movement, not sight" },
];

/** The flags a new wall of this kind gets. */
export function wallFlags(kind: WallKind): Partial<Pick<Wall, "door" | "seeThrough" | "secret">> {
  return kind === "door" ? { door: true } : kind === "secret" ? { door: true, secret: true } : kind === "window" ? { seeThrough: true } : {};
}

/**
 * A wall as players get it: a secret door is a plain wall, and nothing about locks, keys, notice
 * totals or Health leaves the GM's browser (a locked door just shows as a door).
 */
export function wallForPlayers(w: Wall): Wall {
  if (w.secret) return { id: w.id, x1: w.x1, y1: w.y1, x2: w.x2, y2: w.y2 };
  const { key: _k, notice: _n, hp: _h, ...rest } = w;
  return rest;
}

/** Whether a wall has anything players mustn't learn (so the copy players get needs changing). */
export function wallHasSecrets(w: Wall): boolean {
  return !!(w.secret || w.key || w.notice || w.hp);
}
