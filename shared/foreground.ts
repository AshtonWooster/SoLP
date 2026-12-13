// The foreground layer: map images the GM marks "Above tokens" (roofs, treetops, bridges) are drawn
// over the tokens, and fade while a token stands under one so no one loses their character.
import type { MapInfo, MapItem } from "./types.ts";

/** The images drawn above the tokens. */
export function aboveItems(map: Pick<MapInfo, "items">): MapItem[] {
  return (map.items ?? []).filter((i) => i.kind === "image" && i.above === true);
}

/** The images drawn under the tokens (the usual asset layer). */
export function belowItems(map: Pick<MapInfo, "items">): MapItem[] {
  return (map.items ?? []).filter((i) => i.kind === "image" && i.above !== true);
}

/** Whether any of these tokens (by tile) stands under an image: its tile's middle is inside it. */
export function covers(item: Pick<MapItem, "x" | "y" | "w" | "h">, tokens: { x: number; y: number }[]): boolean {
  const w = item.w ?? 1;
  const h = item.h ?? 1;
  return tokens.some((t) => t.x + 0.5 > item.x && t.x + 0.5 < item.x + w && t.y + 0.5 > item.y && t.y + 0.5 < item.y + h);
}
