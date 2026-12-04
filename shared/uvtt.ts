// Universal VTT map files (.dd2vtt from Dungeondraft, .uvtt from other map makers): one JSON file
// holding the map picture (base64), its size in grid squares, and walls and doors in grid units.
// Everything here is plain parsing, so it runs in the GM's browser with no upload but the picture.
//
// The format (version 0.2 and 0.3): https://github.com/moo-man/FVTT-DD-Import and Arkenforge's
// write-up. `resolution.map_size` is in grid squares, `pixels_per_grid` the picture's scale, and
// every point (walls in `line_of_sight` and `objects_line_of_sight`, doors in `portals`) is in
// grid squares from the map's top-left (minus `map_origin`).
import { MAP_MAX, MAP_MIN } from "./maps.ts";

/** A straight piece of wall, in tiles from the map's top-left corner. */
export interface UvttSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** A door (a "portal"): a segment that can be open or shut. */
export interface UvttDoor extends UvttSegment {
  closed: boolean;
}

export interface UvttMap {
  /** In tiles (grid squares). */
  width: number;
  height: number;
  pixelsPerGrid: number;
  /** The picture's type, read from its first bytes. */
  imageType: "image/png" | "image/jpeg" | "image/webp";
  /** The picture, still base64 (it can be tens of megabytes; decode only to upload). */
  imageBase64: string;
  walls: UvttSegment[];
  doors: UvttDoor[];
}

/** Biggest .dd2vtt or .uvtt file the importer reads (the picture is inside it). */
export const UVTT_MAX_BYTES = 60 * 1024 * 1024;
/** Most wall pieces kept from one file: big Dungeondraft caves have a few thousand. */
export const UVTT_MAX_WALLS = 5000;
export const UVTT_MAX_DOORS = 500;

export class UvttError extends Error {}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
const round = (n: number) => Math.round(n * 1000) / 1000;

function point(raw: unknown, origin: { x: number; y: number }): { x: number; y: number } | undefined {
  const r = raw as { x?: unknown; y?: unknown } | null;
  const x = num(r?.x);
  const y = num(r?.y);
  if (Number.isNaN(x) || Number.isNaN(y)) return undefined;
  return { x: round(x - origin.x), y: round(y - origin.y) };
}

/** The picture's type from its first base64 characters (PNG, JPEG or WebP), or undefined. */
export function imageTypeOf(base64: string): UvttMap["imageType"] | undefined {
  if (base64.startsWith("iVBORw0KGgo")) return "image/png";
  if (base64.startsWith("/9j/")) return "image/jpeg";
  // "RIFF", 4 bytes of length, then "WEBP".
  if (base64.startsWith("UklGR")) {
    try {
      if (atob(base64.slice(0, 16)).slice(8, 12) === "WEBP") return "image/webp";
    } catch {
      // Not base64.
    }
  }
  return undefined;
}

/** A wall drawn as a line through several points becomes one segment per pair of points. */
function segments(lines: unknown, origin: { x: number; y: number }, into: UvttSegment[]) {
  if (!Array.isArray(lines)) return;
  for (const line of lines) {
    if (!Array.isArray(line)) continue;
    let prev: { x: number; y: number } | undefined;
    for (const raw of line) {
      const p = point(raw, origin);
      if (!p) continue;
      if (prev && (prev.x !== p.x || prev.y !== p.y)) into.push({ x1: prev.x, y1: prev.y, x2: p.x, y2: p.y });
      prev = p;
    }
  }
}

/**
 * Read a .dd2vtt or .uvtt file's text. Throws UvttError with a sentence for the GM when it isn't
 * one, has no picture, or is bigger than SoLP's biggest map.
 */
export function parseUvtt(text: string): UvttMap {
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new UvttError("That file isn't a Universal VTT map (.dd2vtt or .uvtt).");
  }
  if (!raw || typeof raw !== "object" || !raw.resolution) throw new UvttError("That file isn't a Universal VTT map (.dd2vtt or .uvtt).");
  const res = raw.resolution as { map_origin?: unknown; map_size?: { x?: unknown; y?: unknown }; pixels_per_grid?: unknown };
  const w = num(res.map_size?.x);
  const h = num(res.map_size?.y);
  const ppg = num(res.pixels_per_grid);
  if (!(w > 0 && h > 0)) throw new UvttError("The map file doesn't say how many grid squares it has.");
  const width = Math.round(w);
  const height = Math.round(h);
  if (width > MAP_MAX || height > MAP_MAX) {
    throw new UvttError(`This map is ${width}×${height} squares; SoLP maps go up to ${MAP_MAX}×${MAP_MAX}. Export it smaller, or in parts.`);
  }
  const image = typeof raw.image === "string" ? raw.image.replace(/^data:[^,]*,/, "").replace(/\s+/g, "") : "";
  const imageType = image && imageTypeOf(image);
  if (!imageType) throw new UvttError("The map file has no picture in it (or one SoLP can't read). Export it with the image included.");
  const origin = point(res.map_origin, { x: 0, y: 0 }) ?? { x: 0, y: 0 };

  const walls: UvttSegment[] = [];
  segments(raw.line_of_sight, origin, walls);
  segments(raw.objects_line_of_sight, origin, walls);
  const doors: UvttDoor[] = [];
  if (Array.isArray(raw.portals)) {
    for (const p of raw.portals as { bounds?: unknown[]; closed?: unknown }[]) {
      const a = point(p?.bounds?.[0], origin);
      const b = point(p?.bounds?.[1], origin);
      if (!a || !b || (a.x === b.x && a.y === b.y)) continue;
      doors.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, closed: p.closed !== false });
    }
  }
  return {
    width: Math.max(MAP_MIN, width),
    height: Math.max(MAP_MIN, height),
    pixelsPerGrid: ppg > 0 ? ppg : 0,
    imageType,
    imageBase64: image,
    walls: walls.slice(0, UVTT_MAX_WALLS),
    doors: doors.slice(0, UVTT_MAX_DOORS),
  };
}

/** A readable map name from the file's name: "Goblin_Cave.dd2vtt" → "Goblin Cave". */
export function uvttMapName(fileName: string): string {
  return (
    fileName
      .replace(/\.(dd2vtt|uvtt|df2vtt|json)$/i, "")
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "Imported map"
  );
}

/** The picture as bytes, to upload. */
export function uvttImageBytes(m: Pick<UvttMap, "imageBase64">): Uint8Array {
  const bin = atob(m.imageBase64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * A file's walls and doors as map walls (shared/walls.ts), both in tiles from the top-left. Pieces
 * that carry straight on from the one before are joined, since map makers send long walls in many
 * short pieces. Doors come first; past `max`, the rest of the walls are left out (`dropped`).
 */
export function uvttWalls(map: Pick<UvttMap, "walls" | "doors">, max: number): { walls: { x1: number; y1: number; x2: number; y2: number; door?: true; open?: true }[]; dropped: number } {
  const doors = map.doors.map((d) => ({ x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2, door: true as const, ...(d.closed ? {} : { open: true as const }) }));
  const joined: UvttSegment[] = [];
  for (const s of map.walls) {
    const p = joined[joined.length - 1];
    const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    if (p && near(p.x2, s.x1) && near(p.y2, s.y1)) {
      const cross = (p.x2 - p.x1) * (s.y2 - s.y1) - (p.y2 - p.y1) * (s.x2 - s.x1);
      const dot = (p.x2 - p.x1) * (s.x2 - s.x1) + (p.y2 - p.y1) * (s.y2 - s.y1);
      if (Math.abs(cross) < 1e-6 && dot > 0) {
        joined[joined.length - 1] = { ...p, x2: s.x2, y2: s.y2 };
        continue;
      }
    }
    joined.push({ ...s });
  }
  const all = [...doors.slice(0, max), ...joined.slice(0, Math.max(0, max - doors.length))];
  return { walls: all, dropped: doors.length + joined.length - all.length };
}

/**
 * A map as a Universal VTT file (format 0.3), for Foundry, Owlbear Rodeo, Arkenforge and other
 * tables: its size, walls as `line_of_sight`, doors (secret ones too) as `portals`, and the picture
 * when the GM's browser could read it (base64; missing otherwise, which most importers accept).
 * Windows are left out: the format has nothing that blocks movement but not sight.
 */
export function exportUvtt(
  map: { width: number; height: number; walls?: { x1: number; y1: number; x2: number; y2: number; door?: boolean; open?: boolean; seeThrough?: boolean }[] },
  image?: { base64: string; pixelsPerGrid: number },
): string {
  const pt = (x: number, y: number) => ({ x, y });
  const walls = (map.walls ?? []).filter((w) => !w.door && !w.seeThrough);
  const doors = (map.walls ?? []).filter((w) => w.door);
  return JSON.stringify({
    format: 0.3,
    resolution: { map_origin: pt(0, 0), map_size: pt(map.width, map.height), pixels_per_grid: image?.pixelsPerGrid ?? 70 },
    line_of_sight: walls.map((w) => [pt(w.x1, w.y1), pt(w.x2, w.y2)]),
    objects_line_of_sight: [],
    portals: doors.map((w) => ({
      position: pt((w.x1 + w.x2) / 2, (w.y1 + w.y2) / 2),
      bounds: [pt(w.x1, w.y1), pt(w.x2, w.y2)],
      rotation: Math.atan2(w.y2 - w.y1, w.x2 - w.x1),
      closed: !w.open,
      freestanding: false,
    })),
    environment: { baked_lighting: false, ambient_light: "ffffffff" },
    lights: [],
    ...(image ? { image: image.base64 } : {}),
  });
}
