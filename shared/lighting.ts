// Darkness and lights, and the map the party remembers. Two Game settings, both off by default:
//
// - "Lighting": a map the GM marks dark shows players only the tiles a light reaches (a torch on a
//   pin or asset, a lantern a character carries) and the tiles right around their characters. Walls
//   that block sight block light too. The GM sees everything, with the lights drawn.
// - "Remember explored areas" (with Line of sight): tiles the party has seen stay drawn, dimmed, when
//   no one can see them any more. Enemies and other tokens there are left out until seen again.
//
// The tiles seen so far are kept on each map (`MapInfo.explored`, a bitset, GM side), so they last
// between sessions. A map with none of these looks the same as before.
import { ActionError, clamp } from "./core.ts";
import { fogAreas, fogMask } from "./fog.ts";
import { litMask, sightViewers, touchesSeen, unseenMaskCached } from "./sight.ts";
import type { MapInfo, MapItem, TableState, Token } from "./types.ts";

/** A light on an asset or pin. */
export interface MapLight {
  /** Tiles it reaches from its middle. */
  radius: number;
  /** "#rrggbb", for how it's drawn. */
  color?: string;
}

export const MAX_LIGHT_RADIUS = 20;
/** Tiles around a character they always make out, even in the dark. */
export const CLOSE_SIGHT = 1;

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function cleanLight(raw: unknown): MapLight | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const radius = Math.round(Number(r.radius));
  if (!Number.isFinite(radius) || radius < 1) return undefined;
  return { radius: Math.min(MAX_LIGHT_RADIUS, radius), ...(typeof r.color === "string" && COLOR_RE.test(r.color) ? { color: r.color } : {}) };
}

/** Where an item's light shines from: a pin's point, an asset's middle. */
const middleOf = (i: MapItem) => (i.kind === "image" ? { x: i.x + (i.w ?? 1) / 2, y: i.y + (i.h ?? 1) / 2 } : { x: i.x, y: i.y });

/** Every light on the map: items' and tokens' (a token's from its tile's middle). */
export function lightsOn(map: Pick<MapInfo, "items">, tokens: Token[]): { x: number; y: number; radius: number; color?: string }[] {
  return [
    ...(map.items ?? []).filter((i) => i.light).map((i) => ({ ...middleOf(i), radius: i.light!.radius, color: i.light!.color })),
    ...tokens.filter((t) => t.lightRadius).map((t) => ({ x: t.x + 0.5, y: t.y + 0.5, radius: t.lightRadius! })),
  ];
}

// ---- The explored bitset ----

/** Tiles as a bitset in base64: about 1 byte for 8 tiles, so a 60×60 map is under 600 characters. */
export function encodeTiles(tiles: boolean[]): string {
  const bytes = new Uint8Array(Math.ceil(tiles.length / 8));
  tiles.forEach((on, i) => on && (bytes[i >> 3] |= 1 << (i & 7)));
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

export function decodeTiles(code: string | undefined, count: number): boolean[] | undefined {
  if (!code) return undefined;
  let s: string;
  try {
    s = atob(code);
  } catch {
    return undefined;
  }
  const out = new Array<boolean>(count).fill(false);
  for (let i = 0; i < count; i++) out[i] = ((s.charCodeAt(i >> 3) || 0) >> (i & 7)) & 1 ? true : false;
  return out;
}

export function cleanExplored(map: Pick<MapInfo, "width" | "height">, raw: unknown): string | undefined {
  if (typeof raw !== "string" || raw.length > Math.ceil((map.width * map.height) / 6) + 8 || !/^[A-Za-z0-9+/]*=*$/.test(raw)) return undefined;
  const tiles = decodeTiles(raw, map.width * map.height);
  return tiles?.some(Boolean) ? encodeTiles(tiles) : undefined;
}

// ---- What the party sees ----

export interface PartySight {
  lineOfSight?: boolean;
  lighting?: boolean;
  remember?: boolean;
}

/** The tiles the party can't see now (walls or darkness), or undefined when they see everything. */
export function hiddenNow(map: MapInfo, tokens: Token[], o: PartySight): boolean[] | undefined {
  const viewers = sightViewers(tokens);
  const unseen = o.lineOfSight ? unseenMaskCached(map, viewers) : undefined;
  let unlit: boolean[] | undefined;
  if (o.lighting && map.dark) {
    const lit = litMask(map, [...lightsOn(map, tokens), ...viewers.map((v) => ({ x: v.x + 0.5, y: v.y + 0.5, radius: CLOSE_SIGHT + 0.5 }))]);
    unlit = lit.map((l) => !l);
  }
  if (!unseen && !unlit) return undefined;
  const n = map.width * map.height;
  return Array.from({ length: n }, (_, i) => !!unseen?.[i] || !!unlit?.[i]);
}

/**
 * The map as the party sees it: what they can't see now is fogged, except tiles they've explored
 * (with remembering on), which come as `dim` boxes. Walls show beside tiles they see or remember.
 * Undefined when nothing is hidden from them.
 */
export function partyMap<M extends MapInfo>(map: M, tokens: Token[], o: PartySight): M | undefined {
  const hidden = hiddenNow(map, tokens, o);
  if (!hidden) return undefined;
  const { explored, ...rest } = map;
  const known = o.remember ? decodeTiles(explored, map.width * map.height) : undefined;
  const fog = fogMask(map);
  const fogged = hidden.map((h, i) => !!fog?.[i] || (h && !known?.[i]));
  const dim = hidden.map((h, i) => h && !!known?.[i] && !fog?.[i]);
  const out = { ...rest } as M;
  if (fogged.some(Boolean)) out.fog = { rects: fogAreas(map, fogged) };
  else delete out.fog;
  if (dim.some(Boolean)) out.dim = fogAreas(map, dim);
  // Walls beside a tile they see or remember.
  const shown = (map.walls ?? []).filter((w) => touchesSeen(map, fogged, w));
  if (shown.length) out.walls = shown;
  else delete out.walls;
  return out;
}

/** Whether a tile is one the party only remembers (a dim box). */
export function isDim(map: Pick<MapInfo, "dim">, x: number, y: number): boolean {
  return !!map.dim?.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
}

/** Adds what the party sees now to the map's explored tiles. Returns whether it changed. */
export function rememberSeen(map: MapInfo, tokens: Token[], o: PartySight): boolean {
  const hidden = hiddenNow(map, tokens, o);
  if (!hidden) return false;
  const n = map.width * map.height;
  const known = decodeTiles(map.explored, n) ?? new Array<boolean>(n).fill(false);
  let changed = false;
  hidden.forEach((h, i) => {
    if (!h && !known[i]) {
      known[i] = true;
      changed = true;
    }
  });
  if (changed) map.explored = encodeTiles(known);
  return changed;
}

function mapOf(table: TableState, mapId: unknown): MapInfo {
  if (mapId === undefined || mapId === table.map.id) return table.map;
  const m = typeof mapId === "string" ? table.maps?.[mapId] : undefined;
  if (!m) throw new ActionError("That map is gone.");
  return m;
}

/** The GM marks a map dark (or lit), or makes the party forget what they've explored there. */
export function setMapLightOn(table: TableState, a: { mapId?: unknown; dark?: unknown; forget?: unknown }): boolean {
  const map = mapOf(table, a.mapId);
  if (a.dark === true) map.dark = true;
  else if (a.dark === false) delete map.dark;
  if (a.forget === true) delete map.explored;
  return true;
}

/** The GM gives a token a light it carries (0 takes it away). */
export function setTokenLightOn(table: TableState, a: { mapId?: unknown; tokenId?: unknown; radius?: unknown }): boolean {
  const onTable = a.mapId === undefined || a.mapId === table.map.id;
  const tokens = onTable ? table.tokens : (table.maps?.[String(a.mapId)]?.tokens ?? {});
  const t = tokens[String(a.tokenId)];
  if (!t) throw new ActionError("That token is gone.");
  const r = clamp(Math.round(Number(a.radius) || 0), 0, MAX_LIGHT_RADIUS);
  if (r) t.lightRadius = r;
  else delete t.lightRadius;
  return true;
}
