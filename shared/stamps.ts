// Stamp brushes in the Map editor: drag across the map to paint copies of one or more images
// (rubble, crates, trees) along the way, instead of placing each by hand. Every stamp is an ordinary
// asset (MapItem), so nothing new is saved and undo, hiding and locking work as before.
import { MAX_ITEMS, MIN_ITEM_SIZE } from "./maps.ts";
import type { MapItem } from "./types.ts";

export interface StampImage {
  url: string;
  name: string;
}

export interface StampBrush {
  images: StampImage[];
  /** Each stamp's size in tiles (its longer side). */
  size: number;
  /** Tiles between one stamp and the next along the drag. */
  spacing: number;
  /** Turn each stamp a random way. */
  rotate: boolean;
  /** How much each stamp's size may vary, 0 (none) to 0.5 (half bigger or smaller). */
  sizeJitter: number;
  /** Nudge each stamp off the line by up to this many tiles, so a row looks scattered. */
  scatter: number;
  /** Place the stamps hidden from players. */
  hidden: boolean;
  /** Paint whole tiles: one square per tile the drag crosses, lined up with the grid, no turning or jitter. */
  tiles?: boolean;
}

export const DEFAULT_BRUSH: StampBrush = { images: [], size: 1, spacing: 1, rotate: true, sizeJitter: 0.2, scatter: 0.2, hidden: false };

export const BRUSH_SIZE_MIN = MIN_ITEM_SIZE;
export const BRUSH_SIZE_MAX = 10;
export const BRUSH_SPACING_MIN = 0.25;
export const BRUSH_SPACING_MAX = 10;
/** Most images one brush mixes. */
export const BRUSH_IMAGES_MAX = 8;

const clampN = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** A brush with its numbers kept in range (from the editor's fields or this device's saved brush). */
export function cleanBrush(raw: Partial<StampBrush> | undefined): StampBrush {
  const r = raw ?? {};
  const images = (Array.isArray(r.images) ? r.images : [])
    .filter((i): i is StampImage => !!i && typeof i.url === "string" && /^https?:\/\//.test(i.url))
    .slice(0, BRUSH_IMAGES_MAX)
    .map((i) => ({ url: i.url, name: String(i.name ?? "").slice(0, 60) }));
  return {
    images,
    size: clampN(r.size, BRUSH_SIZE_MIN, BRUSH_SIZE_MAX, DEFAULT_BRUSH.size),
    spacing: clampN(r.spacing, BRUSH_SPACING_MIN, BRUSH_SPACING_MAX, DEFAULT_BRUSH.spacing),
    rotate: r.rotate !== false,
    sizeJitter: clampN(r.sizeJitter, 0, 0.5, DEFAULT_BRUSH.sizeJitter),
    scatter: clampN(r.scatter, 0, 2, DEFAULT_BRUSH.scatter),
    hidden: r.hidden === true,
    ...(r.tiles === true ? { tiles: true } : {}),
  };
}

/**
 * Points every `spacing` tiles along the path the pointer took, starting where it went down. A
 * click without a drag stamps once.
 */
export function pointsAlong(path: { x: number; y: number }[], spacing: number): { x: number; y: number }[] {
  if (!path.length) return [];
  const step = Math.max(BRUSH_SPACING_MIN, spacing);
  const out = [{ ...path[0] }];
  // How far along the path the next stamp goes, from the last point visited.
  let need = step;
  for (let i = 1; i < path.length; i++) {
    let a = path[i - 1];
    const b = path[i];
    let seg = Math.hypot(b.x - a.x, b.y - a.y);
    while (seg >= need) {
      const t = need / seg;
      a = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      out.push(a);
      seg -= need;
      need = step;
    }
    need -= seg;
  }
  return out;
}

export { seededRandom } from "./random.ts";

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The assets a stroke places: one per point, each centred on it, using the brush's images in turn
 * (picked at random when there are several), sized and turned as the brush says. `room` is how many
 * more assets the map can take; the rest of the stroke is left off.
 */
export function stampItems(
  points: { x: number; y: number }[],
  brush: StampBrush,
  opts: { random: () => number; newId: () => string; room?: number; aspect?: (url: string) => number },
): Partial<MapItem>[] {
  if (!brush.images.length) return [];
  const room = Math.max(0, opts.room ?? MAX_ITEMS);
  const out: Partial<MapItem>[] = [];
  if (brush.tiles) {
    // One square per grid tile, lined up, each tile painted once a stroke.
    const seen = new Set<string>();
    for (const p of points) {
      if (out.length >= room) break;
      const x = Math.floor(p.x);
      const y = Math.floor(p.y);
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const img = brush.images[brush.images.length === 1 ? 0 : Math.floor(opts.random() * brush.images.length)];
      const item: Partial<MapItem> = { id: opts.newId(), kind: "image", url: img.url, x, y, w: 1, h: 1 };
      if (img.name) item.name = img.name;
      if (brush.hidden) item.hidden = true;
      out.push(item);
    }
    return out;
  }
  for (const p of points.slice(0, room)) {
    const rnd = opts.random;
    const img = brush.images[brush.images.length === 1 ? 0 : Math.floor(rnd() * brush.images.length)];
    const scale = 1 + (rnd() * 2 - 1) * brush.sizeJitter;
    const long = Math.max(MIN_ITEM_SIZE, brush.size * scale);
    const ratio = opts.aspect?.(img.url) || 1;
    const w = Math.max(MIN_ITEM_SIZE, r2(ratio >= 1 ? long : long * ratio));
    const h = Math.max(MIN_ITEM_SIZE, r2(ratio >= 1 ? long / ratio : long));
    const angle = rnd() * Math.PI * 2;
    const dist = rnd() * brush.scatter;
    const cx = p.x + Math.cos(angle) * dist;
    const cy = p.y + Math.sin(angle) * dist;
    const item: Partial<MapItem> = { id: opts.newId(), kind: "image", url: img.url, x: r2(cx - w / 2), y: r2(cy - h / 2), w, h };
    if (brush.rotate) {
      const rotation = Math.floor(rnd() * 360);
      if (rotation) item.rotation = rotation;
    }
    if (img.name) item.name = img.name;
    if (brush.hidden) item.hidden = true;
    out.push(item);
  }
  return out;
}
