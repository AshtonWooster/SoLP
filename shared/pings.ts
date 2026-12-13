// Map pings: a long press (or Alt-click) on any map drops a pulse everyone at the table sees for a
// few seconds, in the pinger's colour, with their name. Pings go over the table connection (the
// GM's hosted table) and are never part of the table, so they cost no reads, writes or storage.
import type { TableState } from "./types.ts";

export interface Ping {
  id: string;
  /** Who pinged: their user id and display name. */
  uid: string;
  name: string;
  /** Their character's token colour, or the GM's gold. */
  color: string;
  /** Where, in tiles from the map's top-left corner (fractions allowed: the middle of tile 2 is 2.5). */
  x: number;
  y: number;
  /** The map it was dropped on: other maps don't show it. */
  mapId: string;
  /** When the host sent it (its own clock). */
  at: number;
}

/** How long a ping shows. */
export const PING_MS = 3000;
/** A person's pings at least this far apart; quicker ones are dropped (no spamming the table). */
export const PING_GAP_MS = 400;
/** At most this many pings show at once (the newest). */
export const PINGS_SHOWN = 8;
/** The GM's pings, and anyone's with no character on the map. */
export const GM_PING_COLOR = "#e8b04a";

/** A spot on the map, clamped onto it; null when it isn't a pair of numbers. */
export function pingSpot(x: unknown, y: unknown, map: { width: number; height: number }): { x: number; y: number } | null {
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  const clamp = (v: number, max: number) => Math.round(Math.max(0, Math.min(Math.max(0, max), v)) * 100) / 100;
  return { x: clamp(nx, map.width), y: clamp(ny, map.height) };
}

/** Whether a ping now is far enough after this person's last one. */
export function pingAllowed(last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= PING_GAP_MS;
}

/**
 * A ping from someone at the table, on the map that's on the table, or null if it can't be made
 * (no table, or a spot off the numbers). A player's ping takes their character's colour.
 */
export function makePing(
  table: TableState | undefined,
  who: { uid: string; role: "gm" | "player"; displayName?: string },
  x: unknown,
  y: unknown,
  now: number,
  id: string,
): Ping | null {
  if (!table) return null;
  const spot = pingSpot(x, y, table.map);
  if (!spot) return null;
  const token = who.role === "player" ? Object.values(table.tokens).find((t) => t.ownerId === who.uid) : undefined;
  const color = token?.color && /^#[0-9a-f]{3,8}$/i.test(token.color) ? token.color : GM_PING_COLOR;
  const name = String(token?.name || who.displayName || (who.role === "gm" ? "GM" : "Someone")).slice(0, 40);
  return { id, uid: who.uid, name, color, ...spot, mapId: table.map.id ?? "", at: now };
}

/** A ping that arrived from the host, made safe to draw; null if it's broken. */
export function cleanPing(raw: unknown): Ping | null {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  const x = Number(p.x);
  const y = Number(p.y);
  const at = Number(p.at);
  if (typeof p.id !== "string" || !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(at)) return null;
  const color = typeof p.color === "string" && /^#[0-9a-f]{3,8}$/i.test(p.color) ? p.color : GM_PING_COLOR;
  return { id: p.id.slice(0, 40), uid: String(p.uid ?? "").slice(0, 128), name: String(p.name ?? "").slice(0, 40), color, x, y, mapId: String(p.mapId ?? ""), at };
}

/**
 * The pings still showing at `now` (each device's own clock: `at` is when this device got it),
 * newest PINGS_SHOWN, oldest first.
 */
export function livePings(pings: readonly Ping[], now: number): Ping[] {
  return pings.filter((p) => now - p.at < PING_MS).slice(-PINGS_SHOWN);
}

/** The pings to draw on one map. */
export function pingsOn(pings: readonly Ping[] | undefined, mapId: string | undefined): Ping[] {
  return (pings ?? []).filter((p) => p.mapId === (mapId ?? ""));
}
