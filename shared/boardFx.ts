// Board VFX (shared/vfx.ts Travel and Strike layers): where they go and how they're shaped, in map
// units of 100 per tile. src/components/vfx/BoardFx.tsx draws them as SVG over the map. They come
// from what every screen already gets (token positions and the combat's procs), so they cost nothing
// to send or store.
import type { EffectProc, Token } from "./types.ts";
import { hasBoardLayers, MAX_VFX_PER_TOKEN, recolorVfx, type TravelPath, type StrikeStyle, type VfxDef, type VfxLayer } from "./vfx.ts";

export const TILE = 100;

export interface Point {
  x: number;
  y: number;
}

/** The middle of a token, in map units. */
export function tokenCenter(t: Pick<Token, "x" | "y"> & { size?: number }): Point {
  const s = Math.max(1, t.size ?? 1);
  return { x: (t.x + s / 2) * TILE, y: (t.y + s / 2) * TILE };
}

export const tilesBetween = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y) / TILE;

/** A small seeded random (0 to 1) so a chain's zigzag looks the same on every screen. */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/**
 * Points along a Travel layer's way from a to b, start to end: straight for bolts, beams and waves,
 * an arc for a lobbed shot (higher the further it goes), and a zigzag for chain lightning.
 */
export function travelPoints(path: TravelPath, a: Point, b: Point, steps = 16, seed = ""): Point[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const pts: Point[] = [];
  if (path === "chain") {
    const rnd = seeded(seed + path);
    const n = Math.max(4, Math.min(14, Math.round(len / 45)));
    const nx = -dy / len;
    const ny = dx / len;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const off = i === 0 || i === n ? 0 : (rnd() - 0.5) * 50;
      pts.push({ x: a.x + dx * u + nx * off, y: a.y + dy * u + ny * off });
    }
    return pts;
  }
  const lift = path === "lob" ? Math.min(400, 0.45 * len + 40) : 0;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    pts.push({ x: a.x + dx * u, y: a.y + dy * u - lift * 4 * u * (1 - u) });
  }
  return pts;
}

/** Degrees from a to b (0: to the right, 90: down), to turn a bolt or wave the way it flies. */
export const heading = (a: Point, b: Point) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

/** How big a Strike layer is: its radius in map units (Size 1: a tile and a half across). */
export const strikeRadius = (l: Pick<VfxLayer, "size">) => Math.max(10, l.size * 75);

/**
 * A Strike's strokes, as SVG path data around (0, 0) with radius r, before it's turned by its angle.
 * Each is drawn on with its stroke over time, so order matters (a cross's second cut comes after).
 */
export function strikePaths(style: StrikeStyle, r: number): string[] {
  const arc = (y: number, bend: number) => `M ${-r} ${y + bend * 0.2} Q 0 ${y - bend} ${r} ${y + bend * 0.2}`;
  switch (style) {
    case "slash":
      return [arc(0, r * 0.35)];
    case "cross":
      return [`M ${-r * 0.8} ${-r * 0.8} L ${r * 0.8} ${r * 0.8}`, `M ${r * 0.8} ${-r * 0.8} L ${-r * 0.8} ${r * 0.8}`];
    case "claw":
      return [-0.35, 0, 0.35].map((k) => arc(k * r, r * 0.2));
    case "impact": {
      // A starburst: long and short spikes in turn.
      const n = 12;
      const pts = Array.from({ length: n * 2 }, (_, i) => {
        const a = (i / (n * 2)) * Math.PI * 2;
        const rr = i % 2 ? r * 0.38 : r * (i % 4 ? 0.8 : 1);
        return `${(Math.cos(a) * rr).toFixed(1)} ${(Math.sin(a) * rr).toFixed(1)}`;
      });
      return [`M ${pts.join(" L ")} Z`];
    }
    case "shockwave":
      return [`M ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0`];
    case "pillar":
      return [`M 0 ${-r * 2.2} L 0 ${r * 0.3}`];
  }
}

export interface TravelPlay {
  key: string;
  def: VfxDef;
  from: string;
  to: string;
}

/**
 * Travel layers to play for Pages and Dice effects that went off since a screen last looked: from the
 * one using it (the proc's token) to the one it's used on. A proc with no one on the other end has
 * nowhere to go, so its Travel layers don't play (its other layers still do).
 */
export function travelPlays(procs: EffectProc[] | undefined, seenUpTo: number, byStatus: Map<string, { id: string; def: VfxDef }[]>): TravelPlay[] {
  const out: TravelPlay[] = [];
  for (const p of procs ?? []) {
    if (p.id <= seenUpTo || !p.die || !p.otherId) continue;
    for (const v of byStatus.get(p.defId) ?? []) {
      if (!v.def.layers.some((l) => l.type === "travel")) continue;
      // A Page's VFX that plays on each hit plays from the clash animation instead (shared/vfxStudio.ts stepPlays).
      if (v.def.perHit && p.defId.startsWith("map:")) continue;
      if (out.filter((x) => x.from === p.tokenId).length >= MAX_VFX_PER_TOKEN) continue;
      out.push({ key: `${p.id}:${v.id}`, def: p.hue ? recolorVfx(v.def, p.hue) : v.def, from: p.tokenId, to: p.otherId });
    }
  }
  return out;
}

export { hasBoardLayers };
