// Line of sight: with the Game setting "Line of sight" on, players see only the tiles their
// characters can see past the map's walls and closed doors (shared/walls.ts). It's worked out in the
// GM's browser before the table is sent, like the fog: what nobody in the party can see is treated
// as fogged, so the tokens, assets and pins there aren't sent and screens cover those tiles.
//
// A tile counts as seen when a straight line from the middle of a viewer's tile reaches its middle,
// or one of four points just inside its corners, without crossing a wall that blocks sight. There's
// no range limit or light: walls are the only thing that hides. A map without walls hides nothing.
import { fogAreas, fogMask } from "./fog.ts";
import type { MapInfo, Token } from "./types.ts";
import { blocksSight, type Wall } from "./walls.ts";

const EPS = 1e-9;
/** How far inside a tile's corners the corner sample points sit, in tiles. */
const INSET = 0.12;

/** The walls that block sight, filed under every tile they pass through or run along. */
interface WallGrid {
  width: number;
  height: number;
  cells: Wall[][];
}

function wallGrid(map: Pick<MapInfo, "width" | "height" | "walls">, blocks: (w: Wall) => boolean = blocksSight): WallGrid | undefined {
  const blocking = (map.walls ?? []).filter(blocks);
  if (!blocking.length) return undefined;
  const { width, height } = map;
  const cells: Wall[][] = Array.from({ length: width * height }, () => []);
  for (const w of blocking) {
    // Every tile whose box (a hair larger) the wall touches, so a wall along a tile edge is filed
    // under the tiles on both sides of it.
    const x0 = Math.max(0, Math.floor(Math.min(w.x1, w.x2) - 0.01));
    const x1 = Math.min(width - 1, Math.floor(Math.max(w.x1, w.x2) + 0.01));
    const y0 = Math.max(0, Math.floor(Math.min(w.y1, w.y2) - 0.01));
    const y1 = Math.min(height - 1, Math.floor(Math.max(w.y1, w.y2) + 0.01));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (segmentTouchesBox(w, x - 0.01, y - 0.01, x + 1.01, y + 1.01)) cells[y * width + x].push(w);
      }
    }
  }
  return { width, height, cells };
}

/** Whether a segment passes through (or touches) an axis-aligned box. */
function segmentTouchesBox(w: Wall, bx0: number, by0: number, bx1: number, by1: number): boolean {
  // Liang-Barsky clipping.
  let t0 = 0;
  let t1 = 1;
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const edges: [number, number][] = [
    [-dx, w.x1 - bx0],
    [dx, bx1 - w.x1],
    [-dy, w.y1 - by0],
    [dy, by1 - w.y1],
  ];
  for (const [p, q] of edges) {
    if (Math.abs(p) < EPS) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return t0 <= t1;
}

/** Whether the segment a→b crosses the wall. Touching a wall's end counts, so walls meeting at a corner leave no gap. */
export function crosses(ax: number, ay: number, bx: number, by: number, w: Wall): boolean {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = w.x2 - w.x1;
  const sy = w.y2 - w.y1;
  const denom = rx * sy - ry * sx;
  // Running alongside a wall doesn't cross it.
  if (Math.abs(denom) < EPS) return false;
  const qx = w.x1 - ax;
  const qy = w.y1 - ay;
  const t = (qx * sy - qy * sx) / denom;
  const u = (qx * ry - qy * rx) / denom;
  return t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS;
}

/** Whether the line a→b gets through: walks the tiles it passes (a grid walk) and tests only their walls. */
function clear(grid: WallGrid, ax: number, ay: number, bx: number, by: number, stamp: Map<Wall, number>, ray: number): boolean {
  let x = Math.floor(ax);
  let y = Math.floor(ay);
  const ex = Math.floor(bx);
  const ey = Math.floor(by);
  const dx = bx - ax;
  const dy = by - ay;
  const stepX = dx > 0 ? 1 : -1;
  const stepY = dy > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
  let tMaxX = dx !== 0 ? (dx > 0 ? x + 1 - ax : ax - x) * tDeltaX : Infinity;
  let tMaxY = dy !== 0 ? (dy > 0 ? y + 1 - ay : ay - y) * tDeltaY : Infinity;
  for (let guard = 0; guard < grid.width + grid.height + 4; guard++) {
    if (x >= 0 && y >= 0 && x < grid.width && y < grid.height) {
      for (const w of grid.cells[y * grid.width + x]) {
        if (stamp.get(w) === ray) continue;
        stamp.set(w, ray);
        if (crosses(ax, ay, bx, by, w)) return false;
      }
    }
    if (x === ex && y === ey) return true;
    if (tMaxX < tMaxY) {
      tMaxX += tDeltaX;
      x += stepX;
    } else {
      tMaxY += tDeltaY;
      y += stepY;
    }
  }
  return true;
}

/**
 * The tiles none of the viewers can see, row by row (index y * width + x), or undefined when the map
 * has no walls that block sight. With walls but no viewers on the map, everything is unseen.
 */
export function unseenMask(map: Pick<MapInfo, "width" | "height" | "walls">, viewers: { x: number; y: number }[]): boolean[] | undefined {
  const grid = wallGrid(map);
  if (!grid) return undefined;
  const { width, height } = map;
  const hidden = new Array<boolean>(width * height).fill(true);
  const stamp = new Map<Wall, number>();
  let ray = 0;
  const samples: [number, number][] = [
    [0.5, 0.5],
    [INSET, INSET],
    [1 - INSET, INSET],
    [INSET, 1 - INSET],
    [1 - INSET, 1 - INSET],
  ];
  const seen = new Set<string>();
  for (const v of viewers) {
    const vx = Math.floor(v.x);
    const vy = Math.floor(v.y);
    if (vx < 0 || vy < 0 || vx >= width || vy >= height || seen.has(`${vx},${vy}`)) continue;
    seen.add(`${vx},${vy}`);
    hidden[vy * width + vx] = false;
    const ax = vx + 0.5;
    const ay = vy + 0.5;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        if (!hidden[i]) continue;
        for (const [sx, sy] of samples) {
          if (clear(grid, ax, ay, x + sx, y + sy, stamp, ++ray)) {
            hidden[i] = false;
            break;
          }
        }
      }
    }
  }
  return hidden;
}

/**
 * The tiles lit by any of `lights` (shared/lighting.ts), row by row: within a light's radius of its
 * middle (a point in tiles), and not cut off from it by walls that block sight.
 */
export function litMask(map: Pick<MapInfo, "width" | "height" | "walls">, lights: { x: number; y: number; radius: number }[]): boolean[] {
  const grid = wallGrid(map);
  const { width, height } = map;
  const lit = new Array<boolean>(width * height).fill(false);
  const stamp = new Map<Wall, number>();
  let ray = 0;
  const samples: [number, number][] = [
    [0.5, 0.5],
    [INSET, INSET],
    [1 - INSET, INSET],
    [INSET, 1 - INSET],
    [1 - INSET, 1 - INSET],
  ];
  for (const l of lights) {
    const r = l.radius + 0.5;
    for (let y = Math.max(0, Math.floor(l.y - r)); y <= Math.min(height - 1, Math.floor(l.y + r)); y++) {
      for (let x = Math.max(0, Math.floor(l.x - r)); x <= Math.min(width - 1, Math.floor(l.x + r)); x++) {
        const i = y * width + x;
        if (lit[i] || Math.hypot(x + 0.5 - l.x, y + 0.5 - l.y) > r) continue;
        // A light just inside a wall's line still lights its own tile.
        if (!grid || (Math.floor(l.x) === x && Math.floor(l.y) === y)) {
          lit[i] = true;
          continue;
        }
        for (const [sx, sy] of samples) {
          if (clear(grid, l.x, l.y, x + sx, y + sy, stamp, ++ray)) {
            lit[i] = true;
            break;
          }
        }
      }
    }
  }
  return lit;
}

/** The party's eyes: the player characters on the map that the GM hasn't hidden. A phone's own (viewerId) only, when `own` is set. */
export function sightViewers(tokens: Token[], opts: { viewerId?: string; own?: boolean } = {}): Token[] {
  return tokens.filter((t) => t.side === "player" && !t.hidden && (!opts.own || !opts.viewerId || t.ownerId === opts.viewerId));
}

// The last answer, since the host works it out for every change it sends and most changes don't move anyone.
let cache: { key: string; mask: boolean[] | undefined } | undefined;

/** unseenMask, remembered for the last walls and viewer positions asked about. */
export function unseenMaskCached(map: Pick<MapInfo, "id" | "width" | "height" | "walls">, viewers: { x: number; y: number }[]): boolean[] | undefined {
  const key = JSON.stringify([map.id, map.width, map.height, (map.walls ?? []).filter(blocksSight).map((w) => [w.x1, w.y1, w.x2, w.y2]), viewers.map((v) => [Math.floor(v.x), Math.floor(v.y)]).sort()]);
  if (cache?.key === key) return cache.mask;
  const mask = unseenMask(map, viewers);
  cache = { key, mask };
  return mask;
}

/**
 * The map as the party sees it: the fog widened to everything they can't see, and only the walls
 * beside a tile they can see (so the layout of the rest stays hidden). Returns the map unchanged when
 * the walls hide nothing.
 */
export function withSight<M extends MapInfo>(map: M, viewers: { x: number; y: number }[]): M {
  const unseen = unseenMaskCached(map, viewers);
  if (!unseen) return map;
  const fog = fogMask(map);
  const hidden = unseen.map((h, i) => h || !!fog?.[i]);
  const out = { ...map } as M;
  if (hidden.some(Boolean)) out.fog = { rects: fogAreas(map, hidden) };
  else delete out.fog;
  const shownWalls = (map.walls ?? []).filter((w) => touchesSeen(map, unseen, w));
  if (shownWalls.length) out.walls = shownWalls;
  else delete out.walls;
  return out;
}

/** Whether a wall touches a tile someone can see. */
export function touchesSeen(map: Pick<MapInfo, "width" | "height">, unseen: boolean[], w: Wall): boolean {
  const x0 = Math.max(0, Math.floor(Math.min(w.x1, w.x2) - 0.01));
  const x1 = Math.min(map.width - 1, Math.floor(Math.max(w.x1, w.x2) + 0.01));
  const y0 = Math.max(0, Math.floor(Math.min(w.y1, w.y2) - 0.01));
  const y1 = Math.min(map.height - 1, Math.floor(Math.max(w.y1, w.y2) + 0.01));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!unseen[y * map.width + x] && segmentTouchesBox(w, x - 0.01, y - 0.01, x + 1.01, y + 1.01)) return true;
    }
  }
  return false;
}

/**
 * For "Walls block movement": how many steps it takes to walk from one tile to each tile within
 * `maxSteps`, a step being to any of the 8 tiles around, and a step blocked when the line between
 * the two tiles' middles crosses a wall that blocks movement (so no slipping diagonally through a
 * corner). Keys are "x,y". Tiles that can't be reached aren't in it.
 */
export function walkSteps(
  map: Pick<MapInfo, "width" | "height" | "walls">,
  from: { x: number; y: number },
  maxSteps: number,
  blocks: (w: Wall) => boolean,
  /** What entering a tile costs (difficult terrain costs 2, shared/mapZones.ts); missing: 1 a step. */
  cost?: (x: number, y: number) => number,
): Map<string, number> {
  const grid = wallGrid(map, blocks);
  const out = new Map<string, number>([[`${from.x},${from.y}`, 0]]);
  const cell = (x: number, y: number) => (grid && x >= 0 && y >= 0 && x < grid.width && y < grid.height ? grid.cells[y * grid.width + x] : []);
  // A step crosses only walls filed under the tiles it touches: the two ends, and for a diagonal the other two corners.
  const stepBlocked = (ax: number, ay: number, bx: number, by: number) =>
    !!grid && [cell(ax, ay), cell(bx, by), cell(ax, by), cell(bx, ay)].some((list) => list.some((w) => crosses(ax + 0.5, ay + 0.5, bx + 0.5, by + 0.5, w)));
  // Tiles grouped by what it costs to reach them (a step costs 1 or 2), cheapest first.
  const buckets: { x: number; y: number }[][] = [[{ x: from.x, y: from.y }]];
  for (let spent = 0; spent <= maxSteps; spent++) {
    for (const p of buckets[spent] ?? []) {
      if (out.get(`${p.x},${p.y}`) !== spent) continue;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const x = p.x + dx;
          const y = p.y + dy;
          if (x < 0 || y < 0 || x >= map.width || y >= map.height) continue;
          const total = spent + (cost ? cost(x, y) : 1);
          if (total > maxSteps || (out.get(`${x},${y}`) ?? Infinity) <= total) continue;
          if (stepBlocked(p.x, p.y, x, y)) continue;
          out.set(`${x},${y}`, total);
          (buckets[total] ??= []).push({ x, y });
        }
      }
    }
  }
  return out;
}
