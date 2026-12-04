// The room and dungeon generator: a quick map of rooms joined by corridors, for random encounters.
// Everything is worked out here from a seed (so the preview and the map made match), then the
// Map editor draws it into one background picture with the GM's own floor and wall images
// (src/components/maps/DungeonGenerator.tsx) and scatters their props in the rooms as assets.
import { MAP_MAX, MAP_MIN } from "./maps.ts";
import { seededRandom } from "./stamps.ts";

export interface DungeonOptions {
  width: number;
  height: number;
  /** How many rooms to try to fit. */
  rooms: number;
  /** Smallest and largest side of a room, in tiles. */
  minRoom: number;
  maxRoom: number;
  /** Corridor width in tiles (1 or 2). */
  corridor: 1 | 2;
  /** Extra corridors beyond the ones that join every room, 0 to 1: loops make it less of a maze. */
  loops: number;
  seed: number;
}

export const DEFAULT_DUNGEON: DungeonOptions = { width: 30, height: 20, rooms: 7, minRoom: 3, maxRoom: 7, corridor: 1, loops: 0.2, seed: 1 };

export interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A straight wall piece along tile edges, in tiles (the same shape as shared/walls.ts and UVTT walls). */
export interface DungeonWall {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface Dungeon {
  width: number;
  height: number;
  rooms: Room[];
  /** floor[y][x]: a room or corridor tile. */
  floor: boolean[][];
  /** Every edge between floor and rock, joined into long straight pieces. */
  walls: DungeonWall[];
}

const int = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

export function cleanDungeonOptions(raw: Partial<DungeonOptions> | undefined): DungeonOptions {
  const r = raw ?? {};
  const width = int(r.width, MAP_MIN + 4, MAP_MAX, DEFAULT_DUNGEON.width);
  const height = int(r.height, MAP_MIN + 4, MAP_MAX, DEFAULT_DUNGEON.height);
  const minRoom = int(r.minRoom, 2, 12, DEFAULT_DUNGEON.minRoom);
  const maxRoom = int(r.maxRoom, minRoom, 16, Math.max(minRoom, DEFAULT_DUNGEON.maxRoom));
  const loops = Number(r.loops);
  return {
    width,
    height,
    rooms: int(r.rooms, 1, 30, DEFAULT_DUNGEON.rooms),
    minRoom,
    maxRoom,
    corridor: r.corridor === 2 ? 2 : 1,
    loops: Number.isFinite(loops) ? Math.min(1, Math.max(0, loops)) : DEFAULT_DUNGEON.loops,
    seed: int(r.seed, 0, 2 ** 31 - 1, DEFAULT_DUNGEON.seed),
  };
}

const overlaps = (a: Room, b: Room, gap: number) => a.x - gap < b.x + b.w && b.x - gap < a.x + a.w && a.y - gap < b.y + b.h && b.y - gap < a.y + a.h;
const centre = (r: Room) => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) });

/** Make a dungeon: rooms placed at random without touching, every room reachable, a few loops. */
export function generateDungeon(opts: Partial<DungeonOptions>): Dungeon {
  const o = cleanDungeonOptions(opts);
  const rnd = seededRandom(o.seed);
  const between = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const rooms: Room[] = [];
  // Keep a tile of rock around the edge, so walls have somewhere to be.
  const maxW = Math.min(o.maxRoom, o.width - 2);
  const maxH = Math.min(o.maxRoom, o.height - 2);
  for (let tries = 0; rooms.length < o.rooms && tries < o.rooms * 60; tries++) {
    const w = between(Math.min(o.minRoom, maxW), maxW);
    const h = between(Math.min(o.minRoom, maxH), maxH);
    const room = { x: between(1, o.width - w - 1), y: between(1, o.height - h - 1), w, h };
    if (!rooms.some((r) => overlaps(r, room, 2))) rooms.push(room);
  }
  const floor = Array.from({ length: o.height }, () => Array<boolean>(o.width).fill(false));
  const dig = (x: number, y: number) => {
    for (let dy = 0; dy < o.corridor; dy++) for (let dx = 0; dx < o.corridor; dx++) {
      const fx = x + dx;
      const fy = y + dy;
      if (fx >= 1 && fy >= 1 && fx < o.width - 1 && fy < o.height - 1) floor[fy][fx] = true;
    }
  };
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) floor[y][x] = true;

  // Join every room to its nearest joined neighbour (a spanning tree, Prim's), then add some loops.
  const links: [number, number][] = [];
  if (rooms.length > 1) {
    const joined = new Set([0]);
    const dist = (a: number, b: number) => {
      const p = centre(rooms[a]);
      const q = centre(rooms[b]);
      return Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
    };
    while (joined.size < rooms.length) {
      let best: [number, number] | undefined;
      for (const a of joined) for (let b = 0; b < rooms.length; b++) {
        if (joined.has(b)) continue;
        if (!best || dist(a, b) < dist(best[0], best[1])) best = [a, b];
      }
      links.push(best!);
      joined.add(best![1]);
    }
    const extra = Math.round(o.loops * rooms.length);
    for (let i = 0; i < extra; i++) {
      const a = Math.floor(rnd() * rooms.length);
      const b = Math.floor(rnd() * rooms.length);
      if (a !== b) links.push([a, b]);
    }
  }
  for (const [a, b] of links) {
    const p = centre(rooms[a]);
    const q = centre(rooms[b]);
    // An L-shaped corridor, turning one way or the other.
    const horizontalFirst = rnd() < 0.5;
    const corner = horizontalFirst ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
    for (const [from, to] of [[p, corner], [corner, q]] as const) {
      for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x++) for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y++) dig(x, y);
    }
  }
  return { width: o.width, height: o.height, rooms, floor, walls: dungeonWalls(floor) };
}

/** The edges between floor and rock, joined into long straight walls (so a 6-tile room side is one wall). */
export function dungeonWalls(floor: boolean[][]): DungeonWall[] {
  const h = floor.length;
  const w = floor[0]?.length ?? 0;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && floor[y][x];
  const walls: DungeonWall[] = [];
  // Horizontal edges: between row y-1 and row y.
  for (let y = 0; y <= h; y++) {
    let start = -1;
    let side = 0;
    for (let x = 0; x <= w; x++) {
      const s = x < w && at(x, y - 1) !== at(x, y) ? (at(x, y) ? 1 : -1) : 0;
      if (s !== side) {
        if (side) walls.push({ x1: start, y1: y, x2: x, y2: y });
        start = x;
        side = s;
      }
    }
  }
  // Vertical edges: between column x-1 and column x.
  for (let x = 0; x <= w; x++) {
    let start = -1;
    let side = 0;
    for (let y = 0; y <= h; y++) {
      const s = y < h && at(x - 1, y) !== at(x, y) ? (at(x, y) ? 1 : -1) : 0;
      if (s !== side) {
        if (side) walls.push({ x1: x, y1: start, x2: x, y2: y });
        start = y;
        side = s;
      }
    }
  }
  return walls;
}

/** Widest opening that gets a door: wider ones (rooms that touch, a corridor running along a wall) stay open. */
export const MAX_DOOR_WIDTH = 3;

/**
 * Doors where corridors meet rooms: each run of floor tiles just outside a room's edge, up to
 * MAX_DOOR_WIDTH tiles long, becomes one door along that edge (a DungeonWall, in tiles). Doorways
 * shared by two rooms are only counted once.
 */
export function dungeonDoors(d: Pick<Dungeon, "rooms" | "floor">): DungeonWall[] {
  const h = d.floor.length;
  const w = d.floor[0]?.length ?? 0;
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d.floor[y][x];
  const inRoom = (x: number, y: number) => d.rooms.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h);
  const doors: DungeonWall[] = [];
  const seen = new Set<string>();
  const push = (door: DungeonWall) => {
    const key = `${door.x1},${door.y1},${door.x2},${door.y2}`;
    if (!seen.has(key)) {
      seen.add(key);
      doors.push(door);
    }
  };
  // One side of a room, from position `from` to `to`: `open(i)` says whether the tile just outside
  // position i is floor that isn't another room; `edge(a, b)` makes the door from position a to b.
  // Runs that reach past the room's corners (a corridor running along its wall) stay open too.
  const side = (from: number, to: number, open: (i: number) => boolean, edge: (a: number, b: number) => DungeonWall) => {
    let start = -1;
    for (let i = from - 1; i <= to + 1; i++) {
      const o = i <= to && open(i);
      if (o && start < 0) start = i;
      if (!o && start >= 0) {
        if (start >= from && i <= to && i - start <= MAX_DOOR_WIDTH) push(edge(start, i));
        start = -1;
      }
    }
  };
  for (const r of d.rooms) {
    const outside = (x: number, y: number) => at(x, y) && !inRoom(x, y);
    side(r.x, r.x + r.w, (x) => outside(x, r.y - 1), (a, b) => ({ x1: a, y1: r.y, x2: b, y2: r.y }));
    side(r.x, r.x + r.w, (x) => outside(x, r.y + r.h), (a, b) => ({ x1: a, y1: r.y + r.h, x2: b, y2: r.y + r.h }));
    side(r.y, r.y + r.h, (y) => outside(r.x - 1, y), (a, b) => ({ x1: r.x, y1: a, x2: r.x, y2: b }));
    side(r.y, r.y + r.h, (y) => outside(r.x + r.w, y), (a, b) => ({ x1: r.x + r.w, y1: a, x2: r.x + r.w, y2: b }));
  }
  return doors;
}

/**
 * Where props go: up to `perRoom` spots in each room, on whole tiles away from the doorways' middle,
 * never two on one tile. Returns tile positions with the room they're in.
 */
export function propSpots(d: Dungeon, perRoom: number, seed: number): { x: number; y: number; room: number }[] {
  const rnd = seededRandom(seed ^ 0x5bd1e995);
  const out: { x: number; y: number; room: number }[] = [];
  d.rooms.forEach((r, i) => {
    const taken = new Set<string>();
    const n = Math.min(perRoom, Math.max(0, r.w * r.h - 1));
    for (let tries = 0; taken.size < n && tries < n * 20; tries++) {
      const x = r.x + Math.floor(rnd() * r.w);
      const y = r.y + Math.floor(rnd() * r.h);
      const c = centre(r);
      if ((x === c.x && y === c.y) || taken.has(`${x},${y}`)) continue;
      taken.add(`${x},${y}`);
      out.push({ x, y, room: i });
    }
  });
  return out;
}

/** Pixels per tile for the picture: as sharp as fits SoLP's biggest background (4096 pixels). */
export function dungeonTilePixels(d: Pick<Dungeon, "width" | "height">, max = 4096): number {
  return Math.max(16, Math.min(128, Math.floor(max / Math.max(d.width, d.height))));
}
