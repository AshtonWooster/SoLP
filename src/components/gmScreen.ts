// Small rules for the GM screen's layout, kept apart from React so they can be tested.

export type GmMode = "game" | "edit";

/** Game Mode or Edit Mode, from the address. Old links to the map editor tab (?tab=maps) open Edit Mode. */
export function gmMode(params: URLSearchParams): GmMode {
  return params.get("mode") === "edit" || params.get("tab") === "maps" ? "edit" : "game";
}

/** The gap kept between a rail menu and the window's top and bottom edges, in pixels. */
export const RAIL_POPUP_MARGIN = 8;

/**
 * How far up a rail menu moves from level with its button, so that all of it shows without
 * scrolling the page: 0 when it already fits, never so far that its top (and close button) leaves
 * the window. A menu taller than the window keeps its top in view; its own body scrolls.
 */
export function railPopupShift(anchorTop: number, height: number, viewHeight: number, margin = RAIL_POPUP_MARGIN): number {
  const overflow = anchorTop + height - (viewHeight - margin);
  if (overflow <= 0) return 0;
  const top = Math.max(margin, anchorTop - overflow);
  return Math.min(0, top - anchorTop);
}

/**
 * How many columns the GM's tool rail needs: 1 while every tool fits one above the other in the
 * height it has, otherwise 2, so no tool runs off the bottom of a laptop screen. `items` are the
 * heights of its buttons and dividers; `chrome` is its padding and border, top and bottom together.
 */
export function railColumns(items: number[], gap: number, chrome: number, available: number): 1 | 2 {
  if (!(available > 0) || !items.length) return 1;
  const tall = items.reduce((sum, h) => sum + h, 0) + gap * (items.length - 1) + chrome;
  return tall > available ? 2 : 1;
}

/** The map editor's tile size at 100% zoom, in pixels. */
export const EDITOR_CELL = 44;

/**
 * The map editor's zoom that shows a whole map in the space it has (0.4 to 2.4, in steps of 0.1,
 * rounded down so it always fits), so a map fills Edit Mode instead of sitting small in a corner.
 */
export function fitZoom(spaceW: number, spaceH: number, tilesW: number, tilesH: number): number {
  if (!(spaceW > 0 && spaceH > 0 && tilesW > 0 && tilesH > 0)) return 1;
  const z = Math.min(spaceW / (tilesW * EDITOR_CELL), spaceH / (tilesH * EDITOR_CELL));
  return Math.max(0.4, Math.min(2.4, Math.floor(z * 10) / 10));
}
