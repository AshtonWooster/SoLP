// Several battle maps per game (like Roll20 pages / Foundry scenes). The current map is
// `table.map` with its tokens in `table.tokens`; the others wait in `table.maps`.
// Player characters travel with the GM between maps (keeping Health, Light, Effects...), each map
// remembering where they stood. Enemies and other tokens stay on the map they were placed on.
//
// The map editor builds each map in three layers: the background image at the bottom, images and
// other assets in the middle (`items`), and the tokens on top, with pins and notes drawn over them.
// Anything can be hidden: then only the GM sees it (`playerView` is what everyone else gets).
import { keepCredit } from "./credit.ts";
import { ActionError, clamp, log } from "./core.ts";
import { cleanFog, cleanFogRect, drawFog, fogMask, isFogged, itemInView, setFogAll, tokenInView } from "./fog.ts";
import { sightViewers, withSight } from "./sight.ts";
import { cleanWall, cleanWalls, MAX_WALLS, wallForPlayers, wallHasSecrets, type Wall } from "./walls.ts";
import { cleanItemExtras, itemForPlayers } from "./mapThings.ts";
import { cleanRecipe } from "./dungeonRecipe.ts";
import { cleanAreas, cleanItemEffects, cleanZones } from "./mapZones.ts";
import { isDim, partyMap, type PartySight } from "./lighting.ts";
import { newId } from "./id.ts";
import type { CombatState, MapInfo, MapItem, SavedMap, TableState, Token } from "./types.ts";

export const MAP_MIN = 4;
export const MAP_MAX = 60;
/** Most assets and pins one map can hold. */
export const MAX_ITEMS = 300;
/** Smallest an asset can be, in tiles, when it isn't snapped to the grid. */
export const MIN_ITEM_SIZE = 0.25;

/** Tokens that come along when the map changes. */
export const travels = (t: Token) => t.side === "player";

function cleanName(name: unknown, fallback: string) {
  return String(name ?? "").trim().slice(0, 60) || fallback;
}

function cleanBackground(url: unknown): string | undefined {
  const s = typeof url === "string" ? url.trim() : "";
  return /^https?:\/\//.test(s) && s.length < 2000 ? s : undefined;
}

/** The current map's id, giving it one if it was saved before maps had ids. */
export function currentMapId(table: TableState): string {
  return (table.map.id ??= newId());
}

/** The free tile closest to (x, y); `taken` says which tiles are occupied. */
function freeTileNear(table: TableState, x: number, y: number, taken: (x: number, y: number) => boolean): { x: number; y: number } {
  const { width, height } = table.map;
  const cx = clamp(x, 0, width - 1);
  const cy = clamp(y, 0, height - 1);
  for (let r = 0; r < width + height; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && !taken(nx, ny)) return { x: nx, y: ny };
      }
    }
  }
  return { x: cx, y: cy };
}

/** Settle tokens onto the map in order (after a resize or a switch): any off it, or on a tile an earlier one took, moves to the nearest free tile. */
function fitTokens(table: TableState, order: Token[]) {
  const { width, height } = table.map;
  const used = new Set<string>();
  for (const t of order) {
    const inside = t.x >= 0 && t.y >= 0 && t.x < width && t.y < height;
    if (!inside || used.has(`${t.x},${t.y}`)) {
      const spot = freeTileNear(table, t.x, t.y, (x, y) => used.has(`${x},${y}`));
      t.x = spot.x;
      t.y = spot.y;
    }
    used.add(`${t.x},${t.y}`);
  }
}

function size(n: unknown, fallback: number) {
  return clamp(n ?? fallback, MAP_MIN, MAP_MAX);
}

export function createMap(
  table: TableState,
  a: { id?: unknown; name?: unknown; width?: unknown; height?: unknown; background?: unknown; copyFrom?: unknown; dungeon?: unknown; folder?: unknown },
): SavedMap {
  const taken = new Set([currentMapId(table), ...Object.keys(table.maps ?? {})]);
  // The editor names the new map itself, so it can open it straight away.
  const id = typeof a.id === "string" && ID_RE.test(a.id) && !taken.has(a.id) ? a.id : newId();
  const source = a.copyFrom ? findMap(table, a.copyFrom).map : undefined;
  const map: SavedMap = {
    id,
    name: cleanName(a.name, source ? `${source.name} copy` : "New map"),
    width: size(a.width, source?.width ?? 16),
    height: size(a.height, source?.height ?? 10),
    tokens: {},
    positions: {},
  };
  const bg = cleanBackground(a.background ?? source?.background);
  if (bg) map.background = bg;
  const recipe = cleanRecipe(a.dungeon ?? source?.dungeon);
  if (recipe) map.dungeon = recipe;
  // The generator files a dungeon's floors in a folder of their own.
  if (typeof a.folder === "string" && table.mapFolders?.[a.folder]) map.folder = a.folder;
  if (source) {
    // A copy takes the source's look (background, assets, pins) but none of its tokens.
    if (source.backgroundHidden) map.backgroundHidden = true;
    if (source.hideGrid) map.hideGrid = true;
    if (source.weather) map.weather = source.weather;
    // A duplicate lands next to the original, in the same folder.
    if (source.folder && table.mapFolders?.[source.folder]) map.folder = source.folder;
    if (source.items?.length) map.items = source.items.map((i) => ({ ...structuredClone(i), id: newId() }));
    if (source.fog) {
      map.fog = structuredClone(source.fog);
      cleanFog(map);
    }
    if (source.walls?.length) {
      map.walls = structuredClone(source.walls);
      cleanWalls(map);
    }
  }
  (table.maps ??= {})[id] = map;
  log(table, `GM created the map ${map.name} (${map.width}×${map.height}).`);
  return map;
}

export function updateMap(
  table: TableState,
  a: {
    mapId?: unknown;
    name?: unknown;
    width?: unknown;
    height?: unknown;
    background?: unknown;
    backgroundHidden?: unknown;
    hideGrid?: unknown;
    weather?: unknown;
    dungeon?: unknown;
  },
) {
  const id = String(a.mapId ?? "");
  const current = id === currentMapId(table);
  const map: MapInfo | undefined = current ? table.map : table.maps?.[id];
  if (!map) throw new ActionError("Map not found.");
  if (a.name !== undefined) map.name = cleanName(a.name, map.name);
  const was = [map.width, map.height];
  if (a.width !== undefined) map.width = size(a.width, map.width);
  if (a.height !== undefined) map.height = size(a.height, map.height);
  // The explored tiles are kept by position, so a new size starts them over (shared/lighting.ts).
  if (map.width !== was[0] || map.height !== was[1]) delete map.explored;
  if (a.background !== undefined) {
    const bg = cleanBackground(a.background);
    if (bg) map.background = bg;
    else delete map.background;
  }
  if (a.backgroundHidden !== undefined) setFlag(map, "backgroundHidden", a.backgroundHidden === true);
  if (a.hideGrid !== undefined) setFlag(map, "hideGrid", a.hideGrid === true);
  // A VFX from the library whose Weather layers play over the whole map (the VFX Studio); null takes it off.
  if (a.weather !== undefined) {
    const w = cleanWeather(a.weather);
    if (w) map.weather = w;
    else delete map.weather;
  }
  if (a.dungeon !== undefined) {
    const recipe = cleanRecipe(a.dungeon);
    if (recipe) map.dungeon = recipe;
    else delete map.dungeon;
  }
  // Fog boxes that ran off a smaller map are cut to it.
  if (map.fog) cleanFog(map);
  // Walls are pulled in to a smaller map's edge.
  if (map.walls) cleanWalls(map);
  if (current) {
    // Tokens still on the map keep their tiles; the rest move in next to them.
    const all = Object.values(table.tokens);
    const inside = (t: Token) => t.x < map.width && t.y < map.height;
    fitTokens(table, [...all.filter(inside), ...all.filter((t) => !inside(t))]);
  }
  else {
    // Keep a stored map's tokens and remembered spots on it too.
    const saved = map as SavedMap;
    for (const t of Object.values(saved.tokens)) {
      t.x = clamp(t.x, 0, saved.width - 1);
      t.y = clamp(t.y, 0, saved.height - 1);
    }
    for (const p of Object.values(saved.positions)) {
      p.x = clamp(p.x, 0, saved.width - 1);
      p.y = clamp(p.y, 0, saved.height - 1);
    }
  }
}

/**
 * Put another map on the table. The current map is stored with its own tokens and where each
 * player stood; players come along to where they last stood on the new map (or near its top-left
 * the first time).
 */
/**
 * Moves the players to another map. `arrive`: a tile on the new map where they all come in (an
 * exit's arrival spot), spread to the nearest free tiles; missing: where they last stood there.
 */
export function switchMap(table: TableState, mapIdArg: unknown, arrive?: { x: number; y: number }) {
  const id = String(mapIdArg ?? "");
  const fromId = currentMapId(table);
  if (id === fromId) return false;
  const next = table.maps?.[id];
  if (!next) throw new ActionError("Map not found.");
  if (table.combat) throw new ActionError("End combat before changing maps.");

  const positions: SavedMap["positions"] = {};
  const stays: Record<string, Token> = {};
  for (const t of Object.values(table.tokens)) {
    positions[t.id] = { x: t.x, y: t.y };
    if (!travels(t)) {
      stays[t.id] = t;
      delete table.tokens[t.id];
    }
  }
  const { tokens: arriving, positions: remembered, ...info } = next;
  const maps = table.maps!;
  delete maps[id];
  maps[fromId] = { ...table.map, id: fromId, tokens: stays, positions };
  table.map = { ...info, id };
  for (const t of Object.values(arriving)) table.tokens[t.id] = t;

  // Players: back where they stood here, or lined up from the top-left the first time.
  const players = Object.values(table.tokens).filter(travels);
  players.forEach((t, i) => {
    const spot = arrive ? { x: arrive.x, y: arrive.y } : (remembered[t.id] ?? { x: 1, y: 1 + i });
    t.x = spot.x;
    t.y = spot.y;
  });
  fitTokens(table, [...Object.values(arriving), ...players]);
  // Area templates were drawn on the old map.
  delete table.areas;
  log(table, `GM switched to the map ${table.map.name}.`);
  return true;
}

export function deleteMap(table: TableState, mapIdArg: unknown) {
  const id = String(mapIdArg ?? "");
  if (id === currentMapId(table)) throw new ActionError("Switch to another map before deleting this one.");
  const map = table.maps?.[id];
  if (!map) throw new ActionError("Map not found.");
  delete table.maps![id];
  log(table, `GM deleted the map ${map.name}.`);
}

function setFlag<T extends object>(o: T, key: keyof T, on: boolean) {
  if (on) (o as Record<keyof T, unknown>)[key] = true;
  else delete o[key];
}

/** A map by id, wherever it is: on the table (`current`) or waiting for the players. */
export function findMap(table: TableState, mapIdArg: unknown): { map: MapInfo & { id: string }; tokens: Record<string, Token>; current: boolean; saved?: SavedMap } {
  const id = String(mapIdArg ?? "");
  if (id && id === currentMapId(table)) return { map: table.map as MapInfo & { id: string }, tokens: table.tokens, current: true };
  const saved = table.maps?.[id];
  if (!saved) throw new ActionError("Map not found.");
  return { map: saved, tokens: saved.tokens, current: false, saved };
}

// ---- The map editor: assets and pins ----

/** A number in range with up to 3 decimals (assets can sit between tiles), or the fallback. */
function decimal(v: unknown, lo: number, hi: number, fallback: number) {
  const n = Number(v);
  if (v === null || v === "" || !Number.isFinite(n)) return fallback;
  return Math.round(Math.max(lo, Math.min(hi, n)) * 1000) / 1000;
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Checks an asset or pin from the editor. `base` is the item being changed, whose id and kind stay. */
export function cleanItem(raw: Partial<MapItem> | undefined, base?: MapItem): MapItem {
  const r = { ...base, ...(raw && typeof raw === "object" ? raw : {}) };
  const kind = base?.kind ?? (r.kind === "pin" ? "pin" : "image");
  const id = base?.id ?? (typeof r.id === "string" && ID_RE.test(r.id) ? r.id : newId());
  const out: MapItem = { id, kind, x: decimal(r.x, -MAP_MAX, MAP_MAX * 2, 0), y: decimal(r.y, -MAP_MAX, MAP_MAX * 2, 0) };
  if (kind === "image") {
    const url = cleanBackground(r.url);
    if (!url) throw new ActionError("Pick an image for this asset.");
    out.url = url;
    out.w = decimal(r.w, MIN_ITEM_SIZE, MAP_MAX * 2, 2);
    out.h = decimal(r.h, MIN_ITEM_SIZE, MAP_MAX * 2, 2);
    const rotation = (((Math.round(Number(r.rotation) || 0)) % 360) + 360) % 360;
    if (rotation) out.rotation = rotation;
  } else {
    const note = String(r.note ?? "").slice(0, 2000);
    if (note.trim()) out.note = note;
    if (typeof r.color === "string" && COLOR_RE.test(r.color)) out.color = r.color;
  }
  const name = String(r.name ?? "").trim().slice(0, 60);
  if (name) out.name = name;
  if (r.hidden === true) out.hidden = true;
  if (r.locked === true) out.locked = true;
  if (kind === "image" && r.above === true) out.above = true;
  if (r.gen === true) out.gen = true;
  cleanItemExtras(r as Record<string, unknown>, out);
  cleanItemEffects(r as Record<string, unknown>, out);
  return out;
}

function itemsOf(map: MapInfo) {
  return (map.items ??= []);
}

function itemOn(map: MapInfo, itemIdArg: unknown) {
  const i = (map.items ?? []).findIndex((x) => x.id === String(itemIdArg ?? ""));
  if (i < 0) throw new ActionError("That asset is gone.");
  return i;
}

export function addMapItem(table: TableState, a: { mapId?: unknown; item?: Partial<MapItem> }): MapItem {
  const { map } = findMap(table, a.mapId);
  const items = itemsOf(map);
  if (items.length >= MAX_ITEMS) throw new ActionError(`A map holds up to ${MAX_ITEMS} assets and pins.`);
  const item = cleanItem(a.item);
  if (items.some((x) => x.id === item.id)) item.id = newId();
  items.push(item);
  return item;
}

export function updateMapItem(table: TableState, a: { mapId?: unknown; itemId?: unknown; patch?: Partial<MapItem> }): boolean {
  const { map } = findMap(table, a.mapId);
  const i = itemOn(map, a.itemId);
  const next = cleanItem(a.patch, map.items![i]);
  if (JSON.stringify(next) === JSON.stringify(map.items![i])) return false;
  map.items![i] = next;
  return true;
}

export function removeMapItem(table: TableState, a: { mapId?: unknown; itemId?: unknown }) {
  const { map } = findMap(table, a.mapId);
  map.items!.splice(itemOn(map, a.itemId), 1);
}

/** Move an asset or pin up or down the drawing order. Returns false if it was already there. */
export function arrangeMapItem(table: TableState, a: { mapId?: unknown; itemId?: unknown; to?: unknown }): boolean {
  const { map } = findMap(table, a.mapId);
  const items = map.items!;
  const i = itemOn(map, a.itemId);
  const j =
    a.to === "front" ? items.length - 1 : a.to === "back" ? 0 : a.to === "forward" ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
  if (i === j) return false;
  const [item] = items.splice(i, 1);
  items.splice(j, 0, item);
  return true;
}

/** Replace every asset and pin on a map at once (the editor's undo and redo). */
export function setMapItems(table: TableState, a: { mapId?: unknown; items?: unknown }) {
  const { map } = findMap(table, a.mapId);
  const list = (Array.isArray(a.items) ? a.items : []).slice(0, MAX_ITEMS).map((x) => cleanItem(x as Partial<MapItem>));
  const seen = new Set<string>();
  for (const item of list) {
    if (seen.has(item.id)) item.id = newId();
    seen.add(item.id);
  }
  map.items = list;
}

/**
 * The GM moves a token on any map. On a map the players aren't on, a player character's spot is
 * where they'll arrive when the GM moves everyone there.
 */
export function placeToken(table: TableState, a: { mapId?: unknown; tokenId?: unknown; x?: unknown; y?: unknown }): boolean {
  const { map, tokens, current, saved } = findMap(table, a.mapId);
  const id = String(a.tokenId ?? "");
  const x = clamp(a.x, 0, map.width - 1);
  const y = clamp(a.y, 0, map.height - 1);
  const token = tokens[id];
  if (token) {
    if (token.x === x && token.y === y) return false;
    token.x = x;
    token.y = y;
    return true;
  }
  if (!current && table.tokens[id] && travels(table.tokens[id])) {
    saved!.positions[id] = { x, y };
    return true;
  }
  throw new ActionError("Token not found.");
}

/** Hide a token from everyone but the GM, or show it again. */
export function setTokenHidden(table: TableState, a: { mapId?: unknown; tokenId?: unknown; hidden?: unknown }): boolean {
  const { tokens, current } = findMap(table, a.mapId ?? currentMapId(table));
  const token = tokens[String(a.tokenId ?? "")];
  if (!token) throw new ActionError("Token not found.");
  const hidden = a.hidden === true;
  if (!!token.hidden === hidden) return false;
  if (hidden && token.ownerId) throw new ActionError("Players' characters are always shown to them.");
  if (hidden && current && table.combat?.order.some((c) => c.tokenId === token.id)) {
    throw new ActionError(`${token.name} is in the turn order, so everyone can see them.`);
  }
  setFlag(token, "hidden", hidden);
  return true;
}

/** The GM draws a box of fog over any map, or a box that reveals what's under it. Returns false if nothing changed. */
export function drawFogOn(table: TableState, a: { mapId?: unknown; x?: unknown; y?: unknown; w?: unknown; h?: unknown; reveal?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  return drawFog(map, cleanFogRect(map, a));
}

/** Hide or reveal a whole map. Returns false if it already was. */
export function fogAllOn(table: TableState, a: { mapId?: unknown; hidden?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  return setFogAll(map, a.hidden === true);
}

/**
 * The GM adds walls or doors to any map (drawn in the editor, or brought in by a map import). Returns
 * false if none of them had any length.
 */
export function addWallsOn(table: TableState, a: { mapId?: unknown; walls?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  const list = Array.isArray(a.walls) ? a.walls : [];
  const have = map.walls ?? [];
  if (have.length + list.length > MAX_WALLS) throw new ActionError(`A map keeps at most ${MAX_WALLS} walls and doors.`);
  const ids = new Set(have.map((w) => w.id));
  const added: Wall[] = [];
  for (const raw of list) {
    try {
      const w = cleanWall(map, raw);
      if (ids.has(w.id)) w.id = newId();
      ids.add(w.id);
      added.push(w);
    } catch {
      // No length: nothing to add.
    }
  }
  if (!added.length) return false;
  map.walls = [...have, ...added];
  return true;
}

/** The GM removes walls or doors from any map, by id. Returns false if none of them were there. */
export function removeWallsOn(table: TableState, a: { mapId?: unknown; wallIds?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  const gone = new Set(Array.isArray(a.wallIds) ? a.wallIds.map(String) : []);
  const before = map.walls?.length ?? 0;
  const kept = (map.walls ?? []).filter((w) => !gone.has(w.id));
  if (kept.length === before) return false;
  if (kept.length) map.walls = kept;
  else delete map.walls;
  return true;
}

/** Replace every wall on a map at once (the editor's undo and redo, and Clear walls). */
export function setWallsOn(table: TableState, a: { mapId?: unknown; walls?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  const before = JSON.stringify(map.walls ?? []);
  (map as { walls?: unknown }).walls = Array.isArray(a.walls) ? a.walls.slice(0, MAX_WALLS) : [];
  cleanWalls(map);
  return JSON.stringify(map.walls ?? []) !== before;
}

/** The GM changes one wall or door (secret, locked, key, notice, Health) on any map. Returns false if nothing changed. */
export function updateWallOn(table: TableState, a: { mapId?: unknown; wallId?: unknown; patch?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  const i = (map.walls ?? []).findIndex((w) => w.id === a.wallId);
  if (i < 0) throw new ActionError("That wall isn't on the map any more.");
  const patch = a.patch && typeof a.patch === "object" ? (a.patch as Record<string, unknown>) : {};
  const next = cleanWall(map, { ...map.walls![i], ...patch, id: map.walls![i].id });
  if (JSON.stringify(next) === JSON.stringify(map.walls![i])) return false;
  map.walls![i] = next;
  return true;
}

/** The GM opens or closes a door on any map. Returns false if it already was. */
export function setDoorOn(table: TableState, a: { mapId?: unknown; wallId?: unknown; open?: unknown }): boolean {
  const { map } = findMap(table, a.mapId ?? currentMapId(table));
  const door = map.walls?.find((w) => w.id === a.wallId);
  if (!door?.door) throw new ActionError("That door isn't on the map any more.");
  const open = a.open === true;
  if (!!door.open === open) return false;
  if (open) {
    door.open = true;
    // Opening a secret or locked door finds it and unlocks it.
    delete door.secret;
    delete door.notice;
    delete door.locked;
  } else delete door.open;
  log(table, `GM ${open ? "opened" : "closed"} a door.`);
  return true;
}

/** Where a player character arrives on a map the first time: lined up from the top-left. */
export function arrivalSpot(map: SavedMap, tokenId: string, index: number) {
  return map.positions[tokenId] ?? { x: 1, y: 1 + index };
}

/**
 * A map as players see it: no hidden background, assets or pins, and none of the assets and pins under
 * the fog. The fog comes along so screens can cover it.
 */
export function visibleMap<M extends MapInfo>(map: M): M {
  const { background, backgroundHidden: _hidden, items, fog, folder: _folder, dungeon: _recipe, areas: _areas, explored: _explored, ...rest } = map;
  const out = { ...rest } as M;
  if (background && !map.backgroundHidden) out.background = background;
  const mask = fogMask(map);
  const shown = (items ?? []).filter((i) => !i.hidden && itemInView(map, mask, i)).map(itemForPlayers);
  if (shown.length) out.items = shown;
  // Secret doors are plain walls to players, and locks' keys, notice totals and Health stay with the GM.
  if (out.walls?.some(wallHasSecrets)) out.walls = out.walls.map(wallForPlayers);
  if (mask && fog) out.fog = structuredClone(fog);
  // Terrain wholly under the fog stays hidden too.
  if (mask && out.zones) {
    const zones = out.zones.filter((z) => {
      for (let y = z.y; y < z.y + z.h; y++) for (let x = z.x; x < z.x + z.w; x++) if (!isFogged(map, mask, x, y)) return true;
      return false;
    });
    if (zones.length) out.zones = zones;
    else delete out.zones;
  }
  return out;
}

/**
 * The tokens players see on a map: none the GM hid, and none under the fog. A player's phone
 * (`viewerId`) still gets their own characters.
 */
export function visibleTokens(map: MapInfo, tokens: Token[], viewerId?: string): Token[] {
  const mask = fogMask(map);
  return tokens.filter((t) => !t.hidden && tokenInView(map, mask, t, viewerId));
}

/**
 * Combat as players see it when some fighters aren't shown (under the fog): they're out of the turn
 * order, and their decks, Pages, Counter Dice, targets and animations are left out too.
 */
export function combatShowing(c: CombatState, shown: Set<string>): CombatState {
  const fighters = c.order.map((x) => x.tokenId);
  if (fighters.every((id) => shown.has(id))) return c;
  const keep = <T>(rec: Record<string, T>) => Object.fromEntries(Object.entries(rec).filter(([id]) => shown.has(id)));
  const active = c.order[c.turn]?.tokenId;
  const order = c.order.filter((x) => shown.has(x.tokenId));
  const slots = c.slots
    .filter((s) => shown.has(s.ownerId))
    .map((s) => ({ ...s, targets: s.targets.filter((t) => shown.has(t.tokenId)) }));
  const slotIds = new Set(slots.map((s) => s.id));
  for (const s of slots) if (s.clashWith && !slotIds.has(s.clashWith)) delete s.clashWith;
  const decks = keep(c.decks);
  const counters = keep(c.counters);
  // A Mass Attack only plays on the targets players can see; one with none of them showing isn't sent.
  const fx = c.fx
    ?.map((f) => (f.targets ? { ...f, targets: f.targets.filter((id) => shown.has(id)) } : f))
    .filter((f) => shown.has(f.a) || (f.targets ? f.targets.length > 0 : shown.has(f.b)))
    .map((f) => ({
      ...f,
      ...(f.targets?.length ? { b: f.targets[0] } : {}),
      ...(f.pages ? { pages: keep(f.pages) } : {}),
      ...(f.before ? { before: keep(f.before) } : {}),
      rounds: f.rounds.map((r) => ({ ...r, ...(r.after ? { after: keep(r.after) } : {}), ...(r.vs ? { vs: keep(r.vs) } : {}) })),
    }));
  // Pages only the hidden fighters hold aren't sent; ones played where players can see stay.
  const seen = new Set<string>([
    ...slots.map((s) => s.pageId),
    ...Object.values(decks).flatMap((d) => [...d.draw, ...d.hand, ...d.discard, ...d.aux, ...d.auxUsed, ...(d.ego ?? []), ...(d.egoUsed ?? [])].map((x) => x.pageId)),
    ...Object.values(counters).flatMap((list) => list.map((x) => x.pageId)),
    ...(fx ?? []).flatMap((f) => [f.pageA, f.pageB ?? "", ...Object.values(f.pages ?? {})]),
  ]);
  const theirs = new Set(
    Object.entries(c.decks)
      .filter(([id]) => !shown.has(id))
      .flatMap(([, d]) => [...d.draw, ...d.hand, ...d.discard, ...d.aux, ...d.auxUsed, ...(d.ego ?? []), ...(d.egoUsed ?? [])].map((x) => x.pageId)),
  );
  const out: CombatState = {
    ...c,
    order,
    // -1: it's a hidden fighter's turn, so no one shows as up.
    turn: order.findIndex((x) => x.tokenId === active),
    decks,
    counters,
    slots,
    pages: Object.fromEntries(Object.entries(c.pages).filter(([id]) => !theirs.has(id) || seen.has(id))),
  };
  if (fx) out.fx = fx;
  if (c.aim && !shown.has(c.aim.tokenId)) delete out.aim;
  else if (c.aim) out.aim = { ...c.aim, targets: c.aim.targets.filter((id) => shown.has(id)) };
  if (c.speedRoll) out.speedRoll = { ...c.speedRoll, tokenIds: c.speedRoll.tokenIds.filter((id) => shown.has(id)) };
  // A Dice effect going off against a hidden character still plays on its owner, without naming them.
  if (c.procs) out.procs = c.procs.filter((p) => shown.has(p.tokenId)).map(({ otherId, ...p }) => (otherId && shown.has(otherId) ? { ...p, otherId } : p));
  if (c.used) out.used = keep(c.used);
  return out;
}

/** Without line of sight, players get the walls that aren't under the fog (screens draw them), so the fog still hides the layout. */
function wallsForPlayers(map: MapInfo): MapInfo {
  if (!map.walls?.length) return map;
  const mask = fogMask(map);
  if (!mask) return map;
  const walls = map.walls.filter((w) => !isFogged(map, mask, (w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2));
  const out = { ...map };
  if (walls.length) out.walls = walls;
  else delete out.walls;
  return out;
}

/**
 * The table as players see it: everything the GM hid, or the fog covers, is left out. The shared
 * board gets no `viewerId`; a player's phone gets theirs, so it keeps their own characters.
 */
export function playerView(table: TableState, viewerId?: string, opts: PartySight = {}): TableState {
  // With "Line of sight" on, what the party can't see past the walls counts as fogged (shared/sight.ts);
  // with "Lighting", darkness too, and with "Remember explored areas" what they've seen stays, dimmed.
  const all = Object.values(table.tokens);
  const party = opts.lighting || opts.remember ? partyMap(table.map, all, opts) : undefined;
  const map = party ?? (opts.lineOfSight ? withSight(table.map, sightViewers(all)) : wallsForPlayers(table.map));
  // Tokens where the party only remembers the map are left out, except a phone's own.
  const shown = new Set(
    visibleTokens(map, all, viewerId)
      .filter((t) => !map.dim || (viewerId && t.ownerId === viewerId) || !isDim(map, t.x, t.y))
      .map((t) => t.id),
  );
  const out: TableState = {
    ...table,
    map: visibleMap(map),
    tokens: Object.fromEntries(Object.entries(table.tokens).filter(([id]) => shown.has(id))),
  };
  if (table.combat) out.combat = combatShowing(table.combat, shown);
  // A Story Roll under the fog plays on no one else's screen.
  if (table.storyRoll && !shown.has(table.storyRoll.tokenId)) delete out.storyRoll;
  return out;
}

// ---- Editor geometry (dragging and resizing), in tiles ----

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Corner = "nw" | "ne" | "sw" | "se";

const hundredths = (n: number) => Math.round(n * 100) / 100;

/** Snapped: to whole tiles. Free: to a hundredth of a tile, so saved numbers stay short. */
export function snapValue(n: number, snap: boolean) {
  return snap ? Math.round(n) : hundredths(n);
}

/** An asset dragged by (dx, dy) tiles. */
export function moveRect(r: Rect, dx: number, dy: number, snap: boolean): Rect {
  return { ...r, x: snapValue(r.x + dx, snap), y: snapValue(r.y + dy, snap) };
}

/** A pin dragged by (dx, dy) tiles: to the middle of a tile when snapping, anywhere otherwise. */
export function movePin(from: { x: number; y: number }, dx: number, dy: number, snap: boolean): { x: number; y: number } {
  const at = (v: number) => (snap ? Math.floor(v) + 0.5 : snapValue(v, false));
  return { x: at(from.x + dx), y: at(from.y + dy) };
}

/** The layers the GM can work on from the table: which kind of thing a click on the map grabs. */
export type TableLayer = "tokens" | "assets" | "pins";
export const TABLE_LAYERS: { key: TableLayer; label: string; hint: string }[] = [
  { key: "tokens", label: "Tokens", hint: "Click a token, then a tile to move it" },
  { key: "assets", label: "Assets", hint: "Drag images around the map" },
  { key: "pins", label: "Pins & notes", hint: "Drag pins; click one to read it" },
];

/** The new spot for an asset or pin dragged on the table, or undefined when it can't move (locked, or not that layer's kind). */
export function dragItemTo(item: MapItem, layer: TableLayer, dx: number, dy: number, snap: boolean): { x: number; y: number } | undefined {
  if (item.locked) return undefined;
  if (layer === "assets" && item.kind === "image") {
    const r = moveRect({ x: item.x, y: item.y, w: item.w ?? 1, h: item.h ?? 1 }, dx, dy, snap);
    return { x: r.x, y: r.y };
  }
  if (layer === "pins" && item.kind === "pin") return movePin(item, dx, dy, snap);
  return undefined;
}

/**
 * An asset resized by dragging one corner by (dx, dy) tiles; the opposite corner stays put.
 * keepAspect keeps its shape (holding Shift in the editor).
 */
export function resizeRect(r: Rect, corner: Corner, dx: number, dy: number, opts: { snap: boolean; keepAspect?: boolean }): Rect {
  const min = opts.snap ? 1 : MIN_ITEM_SIZE;
  const west = corner.includes("w");
  const north = corner.includes("n");
  const right = r.x + r.w;
  const bottom = r.y + r.h;
  let w = west ? right - snapValue(r.x + dx, opts.snap) : snapValue(right + dx, opts.snap) - r.x;
  let h = north ? bottom - snapValue(r.y + dy, opts.snap) : snapValue(bottom + dy, opts.snap) - r.y;
  w = Math.max(min, w);
  h = Math.max(min, h);
  if (opts.keepAspect && r.w > 0 && r.h > 0) {
    const ratio = r.w / r.h;
    if (w / r.w >= h / r.h) h = Math.max(min, w / ratio);
    else w = Math.max(min, h * ratio);
  }
  w = hundredths(w);
  h = hundredths(h);
  return { x: west ? hundredths(right - w) : r.x, y: north ? hundredths(bottom - h) : r.y, w, h };
}

/**
 * A map from a package (shared/packages.ts), cleaned like a new one: its look (background, assets,
 * pins, fog), none of its tokens. Its id was already made unique by the import.
 */
export function cleanImportedMap(raw: unknown): SavedMap | undefined {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<SavedMap>;
  if (typeof r.id !== "string" || !ID_RE.test(r.id)) return undefined;
  const map: SavedMap = { id: r.id, name: cleanName(r.name, "Imported map"), width: size(r.width, 16), height: size(r.height, 10), tokens: {}, positions: {} };
  const bg = cleanBackground(r.background);
  if (bg) map.background = bg;
  if (r.backgroundHidden === true) map.backgroundHidden = true;
  if (r.hideGrid === true) map.hideGrid = true;
  const weather = cleanWeather(r.weather);
  if (weather) map.weather = weather;
  if (r.dark === true) map.dark = true;
  const recipe = cleanRecipe(r.dungeon);
  if (recipe) map.dungeon = recipe;
  if (Array.isArray(r.items)) {
    // An asset whose image didn't come along is left out.
    map.items = r.items.slice(0, MAX_ITEMS).flatMap((i) => {
      try {
        return [cleanItem(i)];
      } catch {
        return [];
      }
    });
  }
  if (r.fog && typeof r.fog === "object") {
    map.fog = structuredClone(r.fog);
    cleanFog(map);
  }
  if (Array.isArray(r.walls)) {
    map.walls = structuredClone(r.walls);
    cleanWalls(map);
  }
  const areas = cleanAreas(map, r.areas);
  if (areas.length) map.areas = areas;
  const zones = cleanZones(map, r.zones);
  if (zones.length) map.zones = zones;
  return keepCredit(map, r);
}

/** A map's weather: a VFX library id, or nothing. */
export function cleanWeather(raw: unknown): string | undefined {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(raw) ? raw : undefined;
}
