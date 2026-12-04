// Parts of a map the GM marks out, and what map items do beyond being seen:
//
// - Areas: named boxes (a room, "the chapel") the GM reveals or hides from the fog in one click.
//   GM only: players never get them. The dungeon generator makes one per room.
// - Zones: difficult terrain (each tile entered costs 2 Movement) and hazards (a player's character
//   that ends a move in one takes its damage: lava, spikes, acid). Everyone sees zones.
// - Item extras: a VFX from the game's VFX library looping on a pin or asset (a fire, a glowing
//   rune), and a sound loop heard near it (a waterfall) on screens that play the game's sound.
//
// A map with none of these is unchanged, so saved games load as before.
import { ActionError, log } from "./core.ts";
import { newId } from "./id.ts";
import { cleanLight } from "./lighting.ts";
import type { MapInfo, MapItem, TableState, Token } from "./types.ts";

/** A named box of whole tiles. */
export interface MapArea {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Made by the dungeon generator: replaced when the dungeon is made again. */
  gen?: boolean;
}

export type ZoneKind = "difficult" | "hazard";

export const ZONE_KINDS: { key: ZoneKind; label: string; hint: string }[] = [
  { key: "difficult", label: "Difficult terrain", hint: "Rubble, mud or deep snow: each tile entered costs 2 Movement in combat" },
  { key: "hazard", label: "Hazard", hint: "Lava, spikes or acid: a player's character that ends a move in it takes its damage" },
];

export interface MapZone {
  id: string;
  kind: ZoneKind;
  x: number;
  y: number;
  w: number;
  h: number;
  /** What players see on it ("Lava"). */
  name?: string;
  /** Hazards: damage for each move that ends in it. */
  damage?: number;
}

/** A sound loop heard near a map item. */
export interface MapSound {
  /** A direct link to an audio file (or a library sound's file). */
  url: string;
  /** Heard within this many tiles, louder closer. */
  radius: number;
  /** 0 to 1 at its loudest. */
  volume: number;
}

export const MAX_MAP_AREAS = 40;
export const MAX_ZONES = 60;
export const MAX_ZONE_DAMAGE = 99;
export const MAX_SOUND_RADIUS = 30;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const whole = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

/** A box cleaned to whole tiles inside the map, at least one tile. */
function cleanBox(map: Pick<MapInfo, "width" | "height">, r: Record<string, unknown>) {
  const x = whole(r.x, 0, map.width - 1, 0);
  const y = whole(r.y, 0, map.height - 1, 0);
  return { x, y, w: whole(r.w, 1, map.width - x, 1), h: whole(r.h, 1, map.height - y, 1) };
}

const cleanId = (v: unknown) => (typeof v === "string" && ID_RE.test(v) ? v : newId());

export function cleanAreas(map: Pick<MapInfo, "width" | "height">, raw: unknown): MapArea[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((r) => r && typeof r === "object")
    .slice(0, MAX_MAP_AREAS)
    .map((r: Record<string, unknown>, i) => ({
      id: cleanId(r.id),
      name: String(r.name ?? "").trim().slice(0, 60) || `Area ${i + 1}`,
      ...cleanBox(map, r),
      ...(r.gen === true ? { gen: true } : {}),
    }));
}

export function cleanZones(map: Pick<MapInfo, "width" | "height">, raw: unknown): MapZone[] {
  return (Array.isArray(raw) ? raw : [])
    .filter((r) => r && typeof r === "object" && (r.kind === "difficult" || r.kind === "hazard"))
    .slice(0, MAX_ZONES)
    .map((r: Record<string, unknown>) => {
      const name = String(r.name ?? "").trim().slice(0, 40);
      const damage = r.kind === "hazard" ? whole(r.damage, 0, MAX_ZONE_DAMAGE, 0) : 0;
      return { id: cleanId(r.id), kind: r.kind as ZoneKind, ...cleanBox(map, r), ...(name ? { name } : {}), ...(damage ? { damage } : {}) };
    });
}

/** A sound on an item, cleaned; undefined when it isn't one. */
export function cleanSound(raw: unknown): MapSound | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const url = typeof r.url === "string" ? r.url.trim() : "";
  if (!/^https:\/\/\S+$/.test(url) || url.length > 2048) return undefined;
  const volume = Number(r.volume);
  return { url, radius: whole(r.radius, 1, MAX_SOUND_RADIUS, 4), volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, Math.round(volume * 100) / 100)) : 0.6 };
}

/** The VFX and sound on an item, cleaned onto `out`. */
export function cleanItemEffects(r: Record<string, unknown>, out: MapItem) {
  if (typeof r.vfx === "string" && ID_RE.test(r.vfx)) out.vfx = r.vfx;
  const sound = cleanSound(r.sound);
  if (sound) out.sound = sound;
  const light = cleanLight(r.light);
  if (light) out.light = light;
}

const inBox = (b: { x: number; y: number; w: number; h: number }, x: number, y: number) => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h;

/** The zones covering a tile. */
export function zonesAt(map: Pick<MapInfo, "zones">, x: number, y: number): MapZone[] {
  return (map.zones ?? []).filter((z) => inBox(z, x, y));
}

/** Whether the map has difficult terrain, so moves are counted step by step. */
export const hasDifficult = (map: Pick<MapInfo, "zones">) => !!map.zones?.some((z) => z.kind === "difficult");

/** What entering a tile costs in Movement: 2 in difficult terrain, else 1. */
export function stepCost(map: Pick<MapInfo, "zones">): ((x: number, y: number) => number) | undefined {
  const difficult = (map.zones ?? []).filter((z) => z.kind === "difficult");
  if (!difficult.length) return undefined;
  return (x, y) => (difficult.some((z) => inBox(z, x, y)) ? 2 : 1);
}

/** After a player's character moves: a hazard it ends in deals its damage. Returns whether one did. */
export function hazardsOnMove(table: TableState, token: Token): boolean {
  if (token.side !== "player") return false;
  let any = false;
  for (const z of zonesAt(table.map, token.x, token.y)) {
    if (z.kind !== "hazard" || !z.damage) continue;
    const r = token.resources;
    r.hp = Math.max(0, r.hp - z.damage);
    if (r.hp <= 0) token.status = { ...token.status, knockedOut: true };
    log(table, `${token.name} takes ${z.damage} damage from ${z.name || "a hazard"}.`);
    any = true;
  }
  return any;
}

function mapOf(table: TableState, mapId: unknown): MapInfo {
  if (mapId === undefined || mapId === table.map.id) return table.map;
  const m = typeof mapId === "string" ? table.maps?.[mapId] : undefined;
  if (!m) throw new ActionError("That map is gone.");
  return m;
}

/** The GM sets a map's areas (all of them, as the editor holds them). */
export function setAreasOn(table: TableState, a: { mapId?: unknown; areas?: unknown }): boolean {
  const map = mapOf(table, a.mapId);
  const areas = cleanAreas(map, a.areas);
  if (areas.length) map.areas = areas;
  else delete map.areas;
  return true;
}

/** The GM sets a map's zones. */
export function setZonesOn(table: TableState, a: { mapId?: unknown; zones?: unknown }): boolean {
  const map = mapOf(table, a.mapId);
  const zones = cleanZones(map, a.zones);
  if (zones.length) map.zones = zones;
  else delete map.zones;
  return true;
}

/** How loud an item's sound is for a listener at (x, y): its volume, fading to nothing at its radius. */
export function soundLevel(i: Pick<MapItem, "x" | "y" | "w" | "h" | "kind" | "sound">, x: number, y: number): number {
  if (!i.sound) return 0;
  const cx = i.kind === "image" ? i.x + (i.w ?? 1) / 2 : i.x;
  const cy = i.kind === "image" ? i.y + (i.h ?? 1) / 2 : i.y;
  const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
  if (d >= i.sound.radius) return 0;
  return Math.round(i.sound.volume * (1 - d / i.sound.radius) * 100) / 100;
}

/** The sounds a listener hears on a map: each item's loudest level for any of `listeners`. */
export function soundsHeard(map: Pick<MapInfo, "items">, listeners: { x: number; y: number }[]): { id: string; url: string; level: number }[] {
  const out: { id: string; url: string; level: number }[] = [];
  for (const i of map.items ?? []) {
    if (!i.sound || i.hidden) continue;
    const level = Math.max(0, ...listeners.map((l) => soundLevel(i, l.x, l.y)));
    if (level > 0) out.push({ id: i.id, url: i.sound.url, level });
  }
  return out;
}
