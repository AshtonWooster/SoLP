// The room and dungeon generator: a quick map of rooms joined by corridors, for random encounters.
// Everything is worked out here from a seed (so the preview and the map made match), then the
// Map editor draws it into one background picture with the GM's own floor and wall images
// (src/components/maps/DungeonGenerator.tsx) and scatters their props in the rooms as assets.
import { MAP_MAX, MAP_MIN } from "./maps.ts";
import { seededRandom } from "./random.ts";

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
  /** rooms: rooms joined by corridors. cave: organic caverns. building: rooms split from one block, sharing walls. */
  layout?: DungeonLayout;
  /** rooms layout: mix round and cross-shaped rooms in with the rectangles. */
  shapes?: boolean;
  /** rooms layout, 0 to 1: how much corridors wander instead of turning once. */
  winding?: number;
  /** rooms layout, 0 to 1: extra corridors that lead nowhere. */
  deadEnds?: number;
  /** rooms layout: rooms the GM kept (locked) from an earlier roll; they stay put and the rest grows around them. */
  keep?: Room[];
  /** cave layout: smooth, slanted walls instead of square tile edges (marching squares). */
  smooth?: boolean;
}

export type DungeonLayout = "rooms" | "cave" | "building";

export const DUNGEON_LAYOUTS: { key: DungeonLayout; label: string; hint: string }[] = [
  { key: "rooms", label: "Rooms and corridors", hint: "Rooms placed apart, joined by corridors" },
  { key: "cave", label: "Cave", hint: "Winding caverns with no straight walls" },
  { key: "building", label: "Building", hint: "Rooms packed side by side with doors between them: a manor, inn or keep" },
];

/** Most rooms the GM can keep from one roll to the next. */
export const MAX_KEPT_ROOMS = 12;

export const DEFAULT_DUNGEON: DungeonOptions = { width: 30, height: 20, rooms: 7, minRoom: 3, maxRoom: 7, corridor: 1, loops: 0.2, seed: 1 };

export interface Room {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Not a rectangle: a round or cross-shaped room, or a cave's chamber. Such rooms get no doors. */
  shape?: "round" | "cross" | "cave";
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
  /** Doors worked out while generating (a building's); missing: dungeonDoors finds them. */
  doors?: DungeonWall[];
  /** Its walls follow the floor's smoothed outline (smoothOutline) rather than tile edges. */
  smooth?: true;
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
    // The newer options only show up when set, so older recipes and tests read the same.
    ...(r.layout === "cave" || r.layout === "building" ? { layout: r.layout } : {}),
    ...(r.shapes === true ? { shapes: true } : {}),
    ...(fraction(r.winding) ? { winding: fraction(r.winding) } : {}),
    ...(fraction(r.deadEnds) ? { deadEnds: fraction(r.deadEnds) } : {}),
    ...(keptRooms(r.keep, width, height).length ? { keep: keptRooms(r.keep, width, height) } : {}),
    ...(r.smooth === true && r.layout === "cave" ? { smooth: true } : {}),
  };
}

const fraction = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, Math.round(n * 100) / 100)) : 0;
};

/** Kept rooms that still fit the map inside its rock edge, without overlapping each other. */
function keptRooms(raw: unknown, width: number, height: number): Room[] {
  const out: Room[] = [];
  for (const r of (Array.isArray(raw) ? raw : []).slice(0, MAX_KEPT_ROOMS)) {
    const room: Room = { x: int(r?.x, 1, width - 3, 1), y: int(r?.y, 1, height - 3, 1), w: int(r?.w, 2, Math.max(2, width - 2), 3), h: int(r?.h, 2, Math.max(2, height - 2), 3) };
    if (r?.shape === "round" || r?.shape === "cross") room.shape = r.shape;
    if (room.x + room.w > width - 1 || room.y + room.h > height - 1) continue;
    if (!out.some((o) => overlaps(o, room, 1))) out.push(room);
  }
  return out;
}

/** Whether a tile of the room is floor: rectangles fill their box; round and cross rooms don't. */
export function inShape(r: Room, x: number, y: number): boolean {
  if (x < r.x || y < r.y || x >= r.x + r.w || y >= r.y + r.h) return false;
  if (r.shape === "round") {
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    return ((x + 0.5 - cx) / (r.w / 2)) ** 2 + ((y + 0.5 - cy) / (r.h / 2)) ** 2 <= 1.05;
  }
  if (r.shape === "cross") {
    const bx = Math.max(1, Math.floor(r.w / 3));
    const by = Math.max(1, Math.floor(r.h / 3));
    return (x >= r.x + bx && x < r.x + r.w - bx) || (y >= r.y + by && y < r.y + r.h - by);
  }
  return true;
}

function overlaps(a: Room, b: Room, gap: number) {
  return overlapsBox(a, b, gap);
}
const overlapsBox = (a: Room, b: Room, gap: number) => a.x - gap < b.x + b.w && b.x - gap < a.x + a.w && a.y - gap < b.y + b.h && b.y - gap < a.y + a.h;
const centre = (r: Room) => ({ x: Math.floor(r.x + r.w / 2), y: Math.floor(r.y + r.h / 2) });

/** Make a dungeon: rooms placed at random without touching, every room reachable, a few loops. */
export function generateDungeon(opts: Partial<DungeonOptions>): Dungeon {
  const o = cleanDungeonOptions(opts);
  if (o.layout === "cave") return generateCave(o);
  if (o.layout === "building") return generateBuilding(o);
  const rnd = seededRandom(o.seed);
  const between = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const rooms: Room[] = [...(o.keep ?? []).map((r) => ({ ...r }))];
  // Keep a tile of rock around the edge, so walls have somewhere to be.
  const maxW = Math.min(o.maxRoom, o.width - 2);
  const maxH = Math.min(o.maxRoom, o.height - 2);
  for (let tries = 0; rooms.length < o.rooms && tries < o.rooms * 60; tries++) {
    const w = between(Math.min(o.minRoom, maxW), maxW);
    const h = between(Math.min(o.minRoom, maxH), maxH);
    const room: Room = { x: between(1, o.width - w - 1), y: between(1, o.height - h - 1), w, h };
    if (rooms.some((r) => overlaps(r, room, 2))) continue;
    // Only drawn when asked for, so dungeons rolled before shapes existed come out the same.
    if (o.shapes && w >= 5 && h >= 5) {
      const pick = rnd();
      if (pick < 0.3) room.shape = "round";
      else if (pick < 0.55) room.shape = "cross";
    }
    rooms.push(room);
  }
  const floor = Array.from({ length: o.height }, () => Array<boolean>(o.width).fill(false));
  const dig = (x: number, y: number) => {
    for (let dy = 0; dy < o.corridor; dy++) for (let dx = 0; dx < o.corridor; dx++) {
      const fx = x + dx;
      const fy = y + dy;
      if (fx >= 1 && fy >= 1 && fx < o.width - 1 && fy < o.height - 1) floor[fy][fx] = true;
    }
  };
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) if (inShape(r, x, y)) floor[y][x] = true;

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
    if (o.winding) {
      // A wandering corridor: each step heads for the far room, now and then sideways.
      let x = p.x;
      let y = p.y;
      dig(x, y);
      for (let steps = 0; (x !== q.x || y !== q.y) && steps < o.width * o.height; steps++) {
        const dx = Math.sign(q.x - x);
        const dy = Math.sign(q.y - y);
        if (rnd() < o.winding * 0.5) {
          // Sideways, staying inside the rock edge.
          if (dx !== 0 && rnd() < 0.5) y = Math.min(o.height - 2, Math.max(1, y + (rnd() < 0.5 ? 1 : -1)));
          else if (dy !== 0) x = Math.min(o.width - 2, Math.max(1, x + (rnd() < 0.5 ? 1 : -1)));
          else x += dx;
        } else if (dx !== 0 && (dy === 0 || rnd() < 0.5)) x += dx;
        else y += dy;
        dig(x, y);
      }
      dig(q.x, q.y);
      continue;
    }
    // An L-shaped corridor, turning one way or the other.
    const horizontalFirst = rnd() < 0.5;
    const corner = horizontalFirst ? { x: q.x, y: p.y } : { x: p.x, y: q.y };
    for (const [from, to] of [[p, corner], [corner, q]] as const) {
      for (let x = Math.min(from.x, to.x); x <= Math.max(from.x, to.x); x++) for (let y = Math.min(from.y, to.y); y <= Math.max(from.y, to.y); y++) dig(x, y);
    }
  }
  if (o.deadEnds && rooms.length) {
    // Corridors that lead nowhere: straight out from a room's side for a few tiles.
    const count = Math.round(o.deadEnds * Math.max(2, rooms.length));
    for (let i = 0; i < count; i++) {
      const r = rooms[Math.floor(rnd() * rooms.length)];
      const c = centre(r);
      const [dx, dy] = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(rnd() * 4)];
      const len = 3 + Math.floor(rnd() * 6);
      let x = c.x;
      let y = c.y;
      while (inShape(r, x, y)) (x += dx), (y += dy);
      for (let k = 0; k < len && x > 0 && y > 0 && x < o.width - 1 && y < o.height - 1; k++, x += dx, y += dy) dig(x, y);
    }
  }
  return { width: o.width, height: o.height, rooms, floor, walls: dungeonWalls(floor) };
}

/** Floor reachable from (x, y), by steps up, down, left and right. */
function region(floor: boolean[][], x: number, y: number, seen: Set<number>): number[] {
  const w = floor[0].length;
  const out: number[] = [];
  const stack = [y * w + x];
  seen.add(y * w + x);
  while (stack.length) {
    const i = stack.pop()!;
    out.push(i);
    const cx = i % w;
    const cy = (i - cx) / w;
    for (const [nx, ny] of [[cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]]) {
      const j = ny * w + nx;
      if (floor[ny]?.[nx] && !seen.has(j)) {
        seen.add(j);
        stack.push(j);
      }
    }
  }
  return out;
}

/**
 * A cave: noise smoothed into caverns (cellular automata), keeping only the biggest connected one.
 * Its "rooms" are open chambers in it, for props and room numbers; caves get no doors.
 */
function generateCave(o: DungeonOptions): Dungeon {
  const rnd = seededRandom(o.seed);
  const { width: w, height: h } = o;
  const inner = (x: number, y: number) => x > 0 && y > 0 && x < w - 1 && y < h - 1;
  let floor = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => inner(x, y) && rnd() >= 0.44));
  for (let pass = 0; pass < 5; pass++) {
    floor = floor.map((row, y) =>
      row.map((_, x) => {
        if (!inner(x, y)) return false;
        let rock = 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!floor[y + dy]?.[x + dx]) rock++;
        return rock < 5;
      }),
    );
  }
  // Only the biggest cavern, so everything is reachable.
  const seen = new Set<number>();
  let biggest: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (floor[y][x] && !seen.has(y * w + x)) {
    const r = region(floor, x, y, seen);
    if (r.length > biggest.length) biggest = r;
  }
  const keep = new Set(biggest);
  floor = floor.map((row, y) => row.map((f, x) => f && keep.has(y * w + x)));
  // Chambers: open 3×3 spots spread across the cave.
  const rooms: Room[] = [];
  const open = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!floor[y + dy]?.[x + dx]) return false;
    return true;
  };
  for (let tries = 0; rooms.length < o.rooms && tries < o.rooms * 80 && biggest.length; tries++) {
    const i = biggest[Math.floor(rnd() * biggest.length)];
    const x = i % w;
    const y = (i - x) / w;
    if (!open(x, y)) continue;
    const room: Room = { x: x - 1, y: y - 1, w: 3, h: 3, shape: "cave" };
    if (!rooms.some((r) => overlaps(r, room, 3))) rooms.push(room);
  }
  return { width: w, height: h, rooms, floor, ...(o.smooth ? { walls: smoothOutline(floor).walls, smooth: true as const } : { walls: dungeonWalls(floor) }) };
}

type Pt = [number, number];

/**
 * The floor's outline smoothed by marching squares over the tile centres: each square between four
 * tile centres gets the floor part of it as a polygon, cut at the midpoints where floor meets rock, so
 * walls run at 45 degrees around corners instead of in steps. `cells` are those polygons (for painting
 * the floor) and `walls` the cuts, joined into straight runs (for Line of sight), all in tiles.
 */
export function smoothOutline(floor: boolean[][]): { cells: Pt[][]; walls: DungeonWall[] } {
  const h = floor.length;
  const w = floor[0]?.length ?? 0;
  const at = (x: number, y: number) => !!floor[y]?.[x];
  const cells: Pt[][] = [];
  const segs: [Pt, Pt][] = [];
  for (let y = -1; y < h; y++) {
    for (let x = -1; x < w; x++) {
      // The square's corners clockwise from top left: tile centres.
      const corners: [Pt, boolean][] = [
        [[x + 0.5, y + 0.5], at(x, y)],
        [[x + 1.5, y + 0.5], at(x + 1, y)],
        [[x + 1.5, y + 1.5], at(x + 1, y + 1)],
        [[x + 0.5, y + 1.5], at(x, y + 1)],
      ];
      if (!corners.some((c) => c[1])) continue;
      const poly: Pt[] = [];
      const mids: number[] = [];
      for (let i = 0; i < 4; i++) {
        const [p, f] = corners[i];
        const [q, g] = corners[(i + 1) % 4];
        if (f) poly.push(p);
        if (f !== g) {
          mids.push(poly.length);
          poly.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
        }
      }
      cells.push(poly);
      // A cut is an edge of the polygon from one midpoint straight to the next.
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length;
        if (mids.includes(i) && mids.includes(j)) segs.push([poly[i], poly[j]]);
      }
    }
  }
  return { cells, walls: joinSegments(segs) };
}

/** Joins wall pieces that meet end to end in the same direction into one longer wall. */
function joinSegments(segs: [Pt, Pt][]): DungeonWall[] {
  const key = (p: Pt) => `${p[0]},${p[1]}`;
  const dir = (a: Pt, b: Pt) => `${Math.sign(b[0] - a[0])},${Math.sign(b[1] - a[1])}`;
  // Each piece pointed one way, so a run's pieces all point the same direction.
  const ends = new Map<string, number[]>();
  segs.forEach(([a, b], i) => {
    for (const p of [a, b]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i]);
  });
  const used = new Set<number>();
  const out: DungeonWall[] = [];
  segs.forEach(([a0, b0], i) => {
    if (used.has(i)) return;
    used.add(i);
    let a = a0;
    let b = b0;
    const d = dir(a, b);
    const back = dir(b, a);
    const grow = (from: Pt, way: string): Pt => {
      for (;;) {
        const next = (ends.get(key(from)) ?? []).find((j) => !used.has(j) && (dir(from, segs[j][0][0] === from[0] && segs[j][0][1] === from[1] ? segs[j][1] : segs[j][0]) === way));
        if (next === undefined) return from;
        used.add(next);
        const [p, q] = segs[next];
        from = p[0] === from[0] && p[1] === from[1] ? q : p;
      }
    };
    b = grow(b, d);
    a = grow(a, back);
    out.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
  });
  return out;
}

/**
 * A building: the map split again and again into rooms side by side (binary space partition), a
 * tile of wall between neighbours, and a door through it joining each pair of halves, plus a few
 * more for loops.
 */
function generateBuilding(o: DungeonOptions): Dungeon {
  const rnd = seededRandom(o.seed);
  const { width: w, height: h } = o;
  type Box = { x: number; y: number; w: number; h: number };
  const min = o.minRoom + 1;
  const leaves: Box[] = [];
  const splits: { a: Box[]; b: Box[]; vertical: boolean; at: number }[] = [];
  // Kept rooms, as the boxes they fill (a room plus its right and bottom wall tile).
  const kept: Box[] = (o.keep ?? []).map((r) => ({ x: r.x, y: r.y, w: r.w + 1, h: r.h + 1 }));
  const inside = (k: Box, b: Box) => k.x >= b.x && k.y >= b.y && k.x + k.w <= b.x + b.w && k.y + k.h <= b.y + b.h;
  /** Where a box may be cut: anywhere leaving two big enough rooms, but never through a kept room. */
  const cuts = (b: Box, vertical: boolean): number[] => {
    const size = vertical ? b.w : b.h;
    const out: number[] = [];
    for (let at = min; at <= size - min; at++) out.push(at);
    if (!kept.length) return out;
    const start = vertical ? b.x : b.y;
    const mine = kept.filter((k) => inside(k, b));
    // A kept room's own edges may be cut along even when that leaves a smaller room beside it.
    for (const k of mine) for (const edge of vertical ? [k.x, k.x + k.w] : [k.y, k.y + k.h]) if (edge - start >= 2 && size - (edge - start) >= 2 && !out.includes(edge - start)) out.push(edge - start);
    return out
      .filter((at) =>
        !mine.some((k) => {
          const c = start + at;
          const lo = vertical ? k.x : k.y;
          const hi = lo + (vertical ? k.w : k.h);
          // Not through it, and not one tile off it (a strip too thin to be a room).
          return (lo < c && c < hi) || c === lo - 1 || c === hi + 1;
        }),
      )
      .sort((a, c) => a - c);
  };
  const split = (b: Box): Box[] => {
    const isKept = kept.some((k) => k.x === b.x && k.y === b.y && k.w === b.w && k.h === b.h);
    const holdsKept = !isKept && kept.some((k) => inside(k, b));
    const canV = b.w >= min * 2;
    const canH = b.h >= min * 2;
    const small = b.w <= o.maxRoom + 1 && b.h <= o.maxRoom + 1;
    if (isKept || (!holdsKept && ((!canV && !canH) || (small && rnd() < 0.5)))) {
      leaves.push(b);
      return [b];
    }
    let vertical = canV && (!canH || b.w > b.h || (b.w === b.h && rnd() < 0.5));
    let options = cuts(b, vertical);
    if (!options.length) {
      vertical = !vertical;
      options = cuts(b, vertical);
    }
    if (!options.length) {
      leaves.push(b);
      return [b];
    }
    const at = options[Math.floor(rnd() * options.length)];
    const [p, q]: Box[] = vertical ? [{ ...b, w: at }, { ...b, x: b.x + at, w: b.w - at }] : [{ ...b, h: at }, { ...b, y: b.y + at, h: b.h - at }];
    const a = split(p);
    const c = split(q);
    splits.push({ a, b: c, vertical, at: vertical ? b.x + at : b.y + at });
    return [...a, ...c];
  };
  // Inside the rock edge; each box keeps its right and bottom tile as wall.
  split({ x: 1, y: 1, w: w - 1, h: h - 1 });
  const rooms: Room[] = leaves.map((b) => ({ x: b.x, y: b.y, w: b.w - 1, h: b.h - 1 }));
  const floor = Array.from({ length: h }, () => Array<boolean>(w).fill(false));
  for (const r of rooms) for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) floor[y][x] = true;
  const roomOf = new Map(leaves.map((b, i) => [b, rooms[i]]));
  const doors: DungeonWall[] = [];
  const seen = new Set<string>();
  /** A doorway through the wall tile between two rooms that touch across it; false if they don't. */
  const doorway = (r: Room, s: Room, vertical: boolean): boolean => {
    const lo = vertical ? Math.max(r.y, s.y) : Math.max(r.x, s.x);
    const hi = vertical ? Math.min(r.y + r.h, s.y + s.h) : Math.min(r.x + r.w, s.x + s.w);
    if (hi - lo < 1) return false;
    const at = lo + Math.floor(rnd() * (hi - lo));
    const key = vertical ? `v${r.x + r.w},${at}` : `h${at},${r.y + r.h}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (vertical) {
      floor[at][r.x + r.w] = true;
      doors.push({ x1: r.x + r.w, y1: at, x2: r.x + r.w, y2: at + 1 });
    } else {
      floor[r.y + r.h][at] = true;
      doors.push({ x1: at, y1: r.y + r.h, x2: at + 1, y2: r.y + r.h });
    }
    return true;
  };
  /** Pairs of rooms either side of a split line that touch across it. */
  const pairs = (sp: (typeof splits)[number]) => {
    const out: [Room, Room][] = [];
    for (const a of sp.a) for (const b of sp.b) {
      const r = roomOf.get(a)!;
      const s = roomOf.get(b)!;
      if (sp.vertical ? r.x + r.w + 1 === s.x : r.y + r.h + 1 === s.y) out.push([r, s]);
    }
    return out;
  };
  for (const sp of splits) {
    const list = pairs(sp);
    if (!list.length) continue;
    // One door joins the halves (so everything is reachable); loops add more.
    const order = list.map((p) => [rnd(), p] as const).sort((x, y) => x[0] - y[0]).map(([, p]) => p);
    let made = 0;
    for (const [r, s] of order) {
      if (made && rnd() >= o.loops) continue;
      if (doorway(r, s, sp.vertical)) made++;
    }
  }
  return { width: w, height: h, rooms, floor, walls: dungeonWalls(floor), doors };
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
export function dungeonDoors(d: Pick<Dungeon, "rooms" | "floor" | "doors">): DungeonWall[] {
  if (d.doors) return d.doors;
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
  // Round, cross-shaped and cave rooms are open archways.
  for (const r of d.rooms.filter((x) => !x.shape)) {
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

/** Floor tiles outside every room: the corridors (and a cave's passages). */
export function corridorTiles(d: Pick<Dungeon, "rooms" | "floor">): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  d.floor.forEach((row, y) =>
    row.forEach((f, x) => {
      if (f && !d.rooms.some((r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h)) out.push({ x, y });
    }),
  );
  return out;
}

/** Up to `count` corridor tiles for hidden traps, picked from the seed, never two side by side. */
export function trapSpots(d: Pick<Dungeon, "rooms" | "floor">, count: number, seed: number): { x: number; y: number }[] {
  const rnd = seededRandom(seed ^ 0x2c1b3c6d);
  const tiles = corridorTiles(d);
  const out: { x: number; y: number }[] = [];
  for (let tries = 0; out.length < count && tries < count * 30 && tiles.length; tries++) {
    const t = tiles[Math.floor(rnd() * tiles.length)];
    if (!out.some((o) => Math.abs(o.x - t.x) <= 1 && Math.abs(o.y - t.y) <= 1)) out.push(t);
  }
  return out;
}

/** Which doors are secret: each with chance `share`, from the seed (so a re-roll keeps them). */
export function secretDoorFlags(doors: DungeonWall[], share: number, seed: number): boolean[] {
  const rnd = seededRandom(seed ^ 0x1b873593);
  return doors.map(() => share > 0 && rnd() < share);
}

/** Where a prop goes in a room. any: anywhere; wall: along a side, facing in; corner: in a corner; centre: near the middle. */
export type PropPlace = "any" | "wall" | "corner" | "centre";

export const PROP_PLACES: { key: PropPlace; label: string }[] = [
  { key: "any", label: "Anywhere" },
  { key: "wall", label: "Against a wall" },
  { key: "corner", label: "In a corner" },
  { key: "centre", label: "In the middle" },
];

/**
 * Smart prop spots: up to `perRoom` props per room, each from `places` (one entry per prop the GM
 * picked) put where it belongs. Props against a wall are turned to face into the room, as if their
 * picture's bottom edge is their front. Only floor tiles, one prop per tile.
 */
export function smartPropSpots(
  d: Pick<Dungeon, "rooms" | "floor">,
  places: PropPlace[],
  perRoom: number,
  seed: number,
  rooms?: number[],
): { x: number; y: number; room: number; prop: number; rotation: number }[] {
  const rnd = seededRandom(seed ^ 0x68e31da4);
  const out: { x: number; y: number; room: number; prop: number; rotation: number }[] = [];
  if (!places.length) return out;
  d.rooms.forEach((r, ri) => {
    if (rooms && !rooms.includes(ri)) return;
    const taken = new Set<string>();
    const c = centre(r);
    const floorAt = (x: number, y: number) => !!d.floor[y]?.[x] && x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
    const candidates = (place: PropPlace): { x: number; y: number; rotation: number }[] => {
      const all: { x: number; y: number; rotation: number }[] = [];
      for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
        if (!floorAt(x, y) || (x === c.x && y === c.y) || taken.has(`${x},${y}`)) continue;
        const top = !floorAt(x, y - 1);
        const bottom = !floorAt(x, y + 1);
        const left = !floorAt(x - 1, y);
        const right = !floorAt(x + 1, y);
        const sides = [top, bottom, left, right].filter(Boolean).length;
        if (place === "wall" && sides === 1) all.push({ x, y, rotation: top ? 0 : bottom ? 180 : left ? 270 : 90 });
        else if (place === "corner" && sides >= 2) all.push({ x, y, rotation: 0 });
        else if (place === "centre" && Math.abs(x - c.x) <= 1 && Math.abs(y - c.y) <= 1) all.push({ x, y, rotation: Math.floor(rnd() * 4) * 90 });
        else if (place === "any") all.push({ x, y, rotation: Math.floor(rnd() * 4) * 90 });
      }
      return all;
    };
    for (let n = 0; n < perRoom; n++) {
      const prop = Math.floor(rnd() * places.length);
      const list = candidates(places[prop]);
      if (!list.length) continue;
      const spot = list[Math.floor(rnd() * list.length)];
      taken.add(`${spot.x},${spot.y}`);
      out.push({ ...spot, room: ri, prop });
    }
  });
  return out;
}

/** A room's middle tile (for stairs, encounter positions and fog). */
export function roomCentre(r: Room): { x: number; y: number } {
  return centre(r);
}

/** The rooms' order from the entrance (room 0) outward, by corridor steps; the last is the furthest. */
export function furthestRoom(d: Pick<Dungeon, "rooms" | "floor">): number {
  if (d.rooms.length < 2) return 0;
  const w = d.floor[0].length;
  const start = centre(d.rooms[0]);
  const dist = new Map<number, number>([[start.y * w + start.x, 0]]);
  const queue = [start.y * w + start.x];
  for (let qi = 0; qi < queue.length; qi++) {
    const i = queue[qi];
    const x = i % w;
    const y = (i - x) / w;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const j = ny * w + nx;
      if (d.floor[ny]?.[nx] && !dist.has(j)) {
        dist.set(j, dist.get(i)! + 1);
        queue.push(j);
      }
    }
  }
  let best = 0;
  let far = -1;
  d.rooms.forEach((r, i) => {
    const c = centre(r);
    const v = dist.get(c.y * w + c.x) ?? -1;
    if (v > far) (far = v), (best = i);
  });
  return best;
}
