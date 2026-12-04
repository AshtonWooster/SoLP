// Arranging several assets and pins at once in the Map editor: line them up on one edge or middle,
// space them evenly, and copy them to paste on this map or another. Pins are points (no size).
import { MAX_ITEMS } from "./maps.ts";
import type { MapItem } from "./types.ts";

export type AlignHow = "left" | "centre" | "right" | "top" | "middle" | "bottom" | "spreadX" | "spreadY";

const box = (i: MapItem) => ({ x: i.x, y: i.y, w: i.kind === "image" ? (i.w ?? 1) : 0, h: i.kind === "image" ? (i.h ?? 1) : 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The items with `ids` lined up or spread out; the rest unchanged. Locked items don't move. */
export function arrangeItems(items: MapItem[], ids: string[], how: AlignHow): MapItem[] {
  const picked = items.filter((i) => ids.includes(i.id) && !i.locked);
  if (picked.length < 2) return items;
  const boxes = picked.map(box);
  const left = Math.min(...boxes.map((b) => b.x));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.min(...boxes.map((b) => b.y));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  const moved = new Map<string, { x: number; y: number }>();
  if (how === "spreadX" || how === "spreadY") {
    // Even gaps between them, in the order they stand, from the first to the last.
    const across = how === "spreadX";
    const order = picked.map((i, k) => ({ i, b: boxes[k] })).sort((a, b) => (across ? a.b.x - b.b.x : a.b.y - b.b.y));
    const span = across ? right - left : bottom - top;
    const sizes = order.reduce((s, o) => s + (across ? o.b.w : o.b.h), 0);
    const gap = (span - sizes) / (order.length - 1);
    let at = across ? left : top;
    for (const o of order) {
      moved.set(o.i.id, across ? { x: r2(at), y: o.b.y } : { x: o.b.x, y: r2(at) });
      at += (across ? o.b.w : o.b.h) + gap;
    }
  } else {
    picked.forEach((i, k) => {
      const b = boxes[k];
      const x = how === "left" ? left : how === "right" ? right - b.w : how === "centre" ? (left + right) / 2 - b.w / 2 : b.x;
      const y = how === "top" ? top : how === "bottom" ? bottom - b.h : how === "middle" ? (top + bottom) / 2 - b.h / 2 : b.y;
      moved.set(i.id, { x: r2(x), y: r2(y) });
    });
  }
  return items.map((i) => (moved.has(i.id) ? { ...i, ...moved.get(i.id) } : i));
}

/** What a copy holds: the items, and the map they came from. */
export interface MapClipboard {
  from: string;
  items: MapItem[];
}

/**
 * Copied items pasted onto a map: new ids, no longer the dungeon generator's, and nudged a tile when
 * pasted back onto the map they came from (so they don't land on themselves). Only as many as fit.
 */
export function pasteItems(clip: MapClipboard, toMap: string, room: number, newId: () => string): MapItem[] {
  const nudge = clip.from === toMap ? 1 : 0;
  return clip.items.slice(0, Math.max(0, Math.min(room, MAX_ITEMS))).map(({ gen: _gen, ...i }) => ({ ...structuredClone(i), id: newId(), x: i.x + nudge, y: i.y + nudge }));
}
