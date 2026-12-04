// Filling a generated dungeon (shared/dungeon.ts): room types with their own random table and props,
// rolls for what's in each room, hidden traps, secret doors, stairs between floors, a prepared
// encounter placed in a room, the dungeon key for the Campaign library, and the recipe a map keeps
// so it can be made again in another look or with some rooms kept.
//
// Everything here is plain and seeded, so the dialog's preview, the map it makes and the tests agree.
// What it makes is ordinary map content: pins, assets with the `gen` mark, walls and (part 1's) map
// things. The recipe is a few hundred bytes on the map; nothing new is stored anywhere else, except
// the key and an encounter copy, which are one Campaign library document each and only when asked for.
import { dungeonDoors, furthestRoom, inShape, roomCentre, secretDoorFlags, smartPropSpots, trapSpots, type Dungeon, type DungeonWall, type Room } from "./dungeon.ts";
import type { MapItem } from "./types.ts";
import type { DungeonRecipe, RoomTheme } from "./dungeonRecipe.ts";
export { cleanRecipe, MAX_FLOORS, MAX_THEMES, MAX_TRAPS, type DungeonRecipe, type RecipeProp, type RoomTheme } from "./dungeonRecipe.ts";
import type { Encounter } from "./encounters.ts";
import { rollLoot, rollOn, rowSummary, type RollResult, type TableLookup } from "./randomTables.ts";
import { seededRandom } from "./random.ts";

/** A kind of room: its name, the random table rolled for what's in it, and the props it gets. */
/** Which theme each room gets: room 1 is the entrance when asked; the rest are spread over the themes from the seed. */
export function roomThemes(roomCount: number, themes: RoomTheme[] | undefined, seed: number): (number | undefined)[] {
  if (!themes?.length) return Array.from({ length: roomCount }, () => undefined);
  const rnd = seededRandom(seed ^ 0x3c6ef372);
  // Every theme once before any repeats, so a "Shrine" doesn't go missing by chance.
  const order: number[] = [];
  while (order.length < roomCount) {
    const round = themes.map((_, i) => i);
    for (let i = round.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [round[i], round[j]] = [round[j], round[i]];
    }
    order.push(...round);
  }
  return order.slice(0, roomCount);
}

/** What a roll turned up, as short lines for a note: each row's words, nested rolls included. */
export function rollText(result: RollResult): string[] {
  const own = result.stopped === "missing" ? [] : result.row ? [rowSummary(result.row)] : [];
  return [...own, ...result.nested.flatMap(rollText)];
}

export interface RoomStock {
  room: number;
  label: string;
  /** What the room's table rolled. */
  lines: string[];
  /** Items and Ahn the roll turned up: a searchable cache in the room. */
  loot?: { itemId?: string; itemName?: string; count?: number; ahn?: number };
}

/** Each room's label and contents: its theme's table rolled with dice from the seed (re-rolling the dungeon re-rolls these). */
export function stockRooms(d: Pick<Dungeon, "rooms">, recipe: Pick<DungeonRecipe, "themes" | "entrance">, seed: number, lookup?: TableLookup): RoomStock[] {
  const themes = roomThemes(d.rooms.length, recipe.themes, seed);
  const rnd = seededRandom(seed ^ 0x6a09e667);
  const roll = (sides: number) => 1 + Math.floor(rnd() * sides);
  return d.rooms.map((_, i) => {
    const theme = themes[i] === undefined ? undefined : recipe.themes![themes[i]!];
    const name = recipe.entrance && i === 0 ? "Entrance" : theme?.name;
    const out: RoomStock = { room: i, label: `Room ${i + 1}${name ? `: ${name}` : ""}`, lines: [] };
    if (theme?.tableId && lookup?.(theme.tableId)) {
      const result = rollOn(lookup, theme.tableId, roll);
      out.lines = rollText(result);
      const loot = rollLoot(result);
      const first = loot.items[0];
      if (first || loot.ahn) out.loot = { ...(first ? { itemId: first.itemId, itemName: first.itemName, count: first.count } : {}), ...(loot.ahn ? { ahn: loot.ahn } : {}) };
    }
    return out;
  });
}

/** The props a room may get: its theme's, or every prop. */
export function propsForRoom(recipe: Pick<DungeonRecipe, "themes" | "props">, themeOfRoom: number | undefined): number[] {
  const all = (recipe.props ?? []).map((_, i) => i);
  const own = themeOfRoom === undefined ? undefined : recipe.themes?.[themeOfRoom]?.props;
  return own?.length ? own : all;
}

/** Floor tiles of a room, from its middle outward: where an encounter's characters stand. */
export function roomTiles(d: Pick<Dungeon, "floor">, r: Room, count: number): { x: number; y: number }[] {
  const c = roomCentre(r);
  const tiles: { x: number; y: number; d: number }[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (d.floor[y]?.[x] && inShape(r, x, y)) tiles.push({ x, y, d: Math.abs(x - c.x) + Math.abs(y - c.y) });
  tiles.sort((a, b) => a.d - b.d || a.y - b.y || a.x - b.x);
  return tiles.slice(0, count).map(({ x, y }) => ({ x, y }));
}

/** A copy of an encounter set up on a generated map: its characters stand in the chosen room, hidden until the party arrives. */
export function encounterInRoom(e: Encounter, mapId: string, d: Pick<Dungeon, "floor">, r: Room): Encounter {
  const total = e.groups.reduce((n, g) => n + g.count, 0);
  const tiles = roomTiles(d, r, total);
  let k = 0;
  return {
    ...structuredClone(e),
    mapId,
    groups: e.groups.map((g) => ({ ...structuredClone(g), hidden: true, positions: Array.from({ length: g.count }, () => tiles[k++]).filter(Boolean) })),
  };
}

/** The dungeon key: a Campaign library document listing every room and what's in it. */
export function dungeonKey(name: string, stock: RoomStock[], extra: { traps?: number; secretDoors?: number; encounter?: { name: string; room: number } }): string {
  const lines = [`A key to ${name}, made by the dungeon generator. Only you can read it until you share it.`, ""];
  for (const s of stock) {
    lines.push(`## ${s.label}`);
    if (extra.encounter?.room === s.room) lines.push(`- Encounter: ${extra.encounter.name} (hidden here until you show it)`);
    for (const l of s.lines) lines.push(`- ${l}`);
    if (s.loot) lines.push("- A cache to search holds what the table turned up.");
    if (!s.lines.length && !s.loot && extra.encounter?.room !== s.room) lines.push("- Empty.");
    lines.push("");
  }
  if (extra.traps) lines.push(`${extra.traps} hidden trap${extra.traps === 1 ? "" : "s"} wait in the corridors.`);
  if (extra.secretDoors) lines.push(`${extra.secretDoors} door${extra.secretDoors === 1 ? " is" : "s are"} secret.`);
  return lines.join("\n").trim();
}

/** Defaults for what the generator puts in: a corridor trap's save and damage, and the Insight totals that notice hidden things. */
export const GEN_TRAP = { stat: "insight", need: 12, damage: 5, notice: 13 } as const;
export const GEN_SECRET_NOTICE = 14;
export const GEN_CACHE_NOTICE = 12;

export interface DungeonContents {
  items: MapItem[];
  walls: (DungeonWall & { door?: true; secret?: true; notice?: number })[];
  /** The entrance room, fog lifted (with a tile around it). */
  reveal?: { x: number; y: number; w: number; h: number };
  /** Where the party arrives: free tiles in the entrance room. */
  arrivals: { x: number; y: number }[];
  stock: RoomStock[];
  secretDoors: number;
  traps: number;
}

/**
 * Everything the generator puts on a map besides its picture: props where they belong, room pins
 * with what each room's table rolled, searchable caches of that loot (hidden, noticed on Insight),
 * corridor traps, stairs, an encounter's pin, walls and doors (some secret), and the entrance.
 * Every asset and pin it makes is marked `gen`, so making the dungeon again replaces only these.
 */
export function dungeonContents(
  d: Dungeon,
  recipe: DungeonRecipe,
  seed: number,
  o: {
    newId: () => string;
    lookup?: TableLookup;
    numbers?: boolean;
    walls?: boolean;
    stairsUp?: string;
    stairsDown?: string;
    encounter?: { name: string; room: number };
  },
): DungeonContents {
  const items: MapItem[] = [];
  const stock = stockRooms(d, recipe, seed, o.lookup);
  const themes = roomThemes(d.rooms.length, recipe.themes, seed);
  const props = recipe.props ?? [];
  if (props.length) {
    // Each room draws from its own theme's props.
    const byRoom = new Map<number, number[]>();
    d.rooms.forEach((_, i) => byRoom.set(i, propsForRoom(recipe, themes[i])));
    for (const [room, allowed] of byRoom) {
      const spots = smartPropSpots(d, allowed.map((i) => props[i].place), recipe.perRoom ?? 2, seed + room, [room]);
      for (const s of spots) {
        const p = props[allowed[s.prop]];
        items.push({ id: o.newId(), kind: "image", url: p.url, name: p.name, x: s.x, y: s.y, w: 1, h: 1, ...(s.rotation ? { rotation: s.rotation } : {}), gen: true });
      }
    }
  }
  if (o.numbers !== false) {
    for (const s of stock) {
      const r = d.rooms[s.room];
      const note = [...(o.encounter?.room === s.room ? [`Encounter: ${o.encounter.name}`] : []), ...s.lines].join("\n");
      items.push({ id: o.newId(), kind: "pin", x: r.x + 0.5, y: r.y + 0.5, name: s.label.slice(0, 60), hidden: true, gen: true, ...(note ? { note: note.slice(0, 2000) } : {}) });
    }
  }
  for (const s of stock) {
    if (!s.loot) continue;
    const r = d.rooms[s.room];
    const spot = roomTiles(d, r, 3)[2] ?? roomCentre(r);
    items.push({
      id: o.newId(),
      kind: "pin",
      x: spot.x + 0.5,
      y: spot.y + 0.5,
      name: "Cache",
      hidden: true,
      notice: GEN_CACHE_NOTICE,
      color: "#e0b04f",
      gen: true,
      thing: { kind: "search", ...(s.loot.itemId ? { itemId: s.loot.itemId, itemName: s.loot.itemName, count: s.loot.count ?? 1 } : {}), ...(s.loot.ahn ? { ahn: s.loot.ahn } : {}), text: `Tucked away in ${s.label.replace(/^Room \d+: ?/, "") || "the room"}.` },
    });
  }
  const traps = trapSpots(d, recipe.traps ?? 0, seed);
  for (const t of traps) {
    items.push({
      id: o.newId(),
      kind: "pin",
      x: t.x + 0.5,
      y: t.y + 0.5,
      name: "Trap",
      hidden: true,
      notice: GEN_TRAP.notice,
      color: "#d9534f",
      gen: true,
      thing: { kind: "trap", stat: GEN_TRAP.stat, need: GEN_TRAP.need, damage: GEN_TRAP.damage, text: "A pressure plate clicks underfoot." },
    });
  }
  const stairs = (label: string, note: string, room: number) => {
    const c = roomCentre(d.rooms[room]);
    items.push({ id: o.newId(), kind: "pin", x: c.x + 0.5, y: c.y + 0.5, name: label, note, color: "#f2efe8", gen: true });
  };
  if (d.rooms.length) {
    if (o.stairsUp) stairs("Stairs up", o.stairsUp, 0);
    if (o.stairsDown) stairs("Stairs down", o.stairsDown, d.rooms.length > 1 ? furthestRoom(d) : 0);
  }
  const doors = dungeonDoors(d);
  const secret = secretDoorFlags(doors, recipe.secretDoors ?? 0, seed);
  const walls: DungeonContents["walls"] =
    o.walls === false ? [] : [...d.walls, ...doors.map((w, i) => ({ ...w, door: true as const, ...(secret[i] ? { secret: true as const, notice: GEN_SECRET_NOTICE } : {}) }))];
  const entry = recipe.entrance && d.rooms.length ? d.rooms[0] : undefined;
  return {
    items,
    walls,
    ...(entry ? { reveal: { x: Math.max(0, entry.x - 1), y: Math.max(0, entry.y - 1), w: entry.w + 2, h: entry.h + 2 } } : {}),
    arrivals: entry ? roomTiles(d, entry, 8) : [],
    stock,
    secretDoors: secret.filter(Boolean).length,
    traps: traps.length,
  };
}
