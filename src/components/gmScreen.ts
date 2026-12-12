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

/** One thing on the GM's tool rail, for {@link railFitColumns}: a tool button, or a divider between groups. */
export type RailItem = { height: number; sep?: boolean };

/**
 * How tall the tool rail is when laid out in `columns` columns: the tools of each group fill rows
 * left to right, and each divider takes a row of its own (as the two- and three-column CSS does).
 */
export function railHeight(items: RailItem[], columns: number, gap: number, chrome: number): number {
  const rows: number[] = [];
  let row: number[] = [];
  const close = () => {
    if (row.length) rows.push(Math.max(...row));
    row = [];
  };
  for (const item of items) {
    if (item.sep) {
      close();
      rows.push(item.height);
      continue;
    }
    row.push(item.height);
    if (row.length >= columns) close();
  }
  close();
  return rows.reduce((sum, h) => sum + h, 0) + gap * Math.max(0, rows.length - 1) + chrome;
}

/**
 * The fewest columns (1 to `max`) the tool rail needs so that every tool fits in the height it has,
 * so none runs off the bottom of a short window. When even `max` columns don't fit it stays at `max`.
 */
export function railFitColumns(items: RailItem[], gap: number, chrome: number, available: number, max = 3): number {
  if (!(available > 0) || !items.length) return 1;
  for (let n = 1; n < max; n++) if (railHeight(items, n, gap, chrome) <= available) return n;
  return max;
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
