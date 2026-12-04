// Draws a generated dungeon (shared/dungeon.ts) onto a canvas: floor, rock, walls and doors, in a
// built-in look or with the GM's own floor and rock pictures (picked from their computer, so the canvas
// never reads an image from Storage, which would need the bucket's CORS set up). Rooms can each have
// their own floor, and a detail setting scatters rubble, stains, moss and cobwebs. Everything comes
// from the seed, so the preview and the picture made match.
import { type Dungeon, type DungeonWall, dungeonTilePixels, inShape, smoothOutline } from "../../../shared/dungeon.ts";
import type { DungeonLook } from "../../../shared/dungeonRecipe.ts";
import { seededRandom } from "../../../shared/random.ts";

export type DungeonStyle = DungeonLook;

export const DUNGEON_STYLES: { key: DungeonStyle; label: string }[] = [
  { key: "stone", label: "Stone" },
  { key: "wood", label: "Wooden floors" },
  { key: "cave", label: "Cave" },
  { key: "marble", label: "Marble" },
  { key: "dirt", label: "Dirt" },
  { key: "blueprint", label: "Blueprint" },
];

interface Palette {
  floor: string;
  floor2: string;
  rock: string;
  rock2: string;
  wall: string;
  /** The lighter top edge of a wall. */
  wallTop: string;
  joint: string;
  door: string;
}

const PALETTE: Record<DungeonStyle, Palette> = {
  stone: { floor: "#77706a", floor2: "#857d76", rock: "#1c1a19", rock2: "#262321", wall: "#0b0a0a", wallTop: "#4a4541", joint: "#4f4a45", door: "#6b4a2c" },
  wood: { floor: "#7a5434", floor2: "#8a6040", rock: "#1d1a17", rock2: "#25211d", wall: "#0d0b09", wallTop: "#4a3c30", joint: "#4b301b", door: "#5a3a20" },
  cave: { floor: "#6b5a45", floor2: "#5f503d", rock: "#231d17", rock2: "#2c251d", wall: "#120e0b", wallTop: "#43372b", joint: "#56483a", door: "#5d4027" },
  marble: { floor: "#c9c4bb", floor2: "#d6d1c8", rock: "#1f1e1c", rock2: "#272523", wall: "#0c0b0b", wallTop: "#57524c", joint: "#9d978d", door: "#6b4a2c" },
  dirt: { floor: "#6d5638", floor2: "#62502f", rock: "#1e1912", rock2: "#272017", wall: "#100c08", wallTop: "#41352a", joint: "#4f3f27", door: "#5d4027" },
  blueprint: { floor: "#1f4f86", floor2: "#235894", rock: "#122c4d", rock2: "#122c4d", wall: "#e8f1ff", wallTop: "#e8f1ff", joint: "#3d6fa8", door: "#e8f1ff" },
};

/** A door to paint: closed doors show as doors, secret ones as plain wall. */
export type PaintDoor = DungeonWall & { secret?: boolean };

export interface PaintOptions {
  style: DungeonStyle;
  /** The GM's own floor pictures, mixed one per tile; they replace the look's floor. */
  floorImages?: CanvasImageSource[];
  /** The GM's own rock picture, tiled one per tile. */
  rockImage?: CanvasImageSource;
  /** Pixels per tile; the full picture uses dungeonTilePixels, a preview fewer. */
  tile?: number;
  /** Each room's own floor look; missing: the map's. */
  roomLooks?: (DungeonStyle | undefined)[];
  /** 0 to 1: rubble, stains, moss and cobwebs. */
  detail?: number;
  /** Doors painted in. */
  doors?: PaintDoor[];
}

/** Paint the dungeon onto `canvas` (resized to fit). */
export function paintDungeon(canvas: HTMLCanvasElement, d: Dungeon, o: PaintOptions) {
  const t = o.tile ?? dungeonTilePixels(d);
  canvas.width = d.width * t;
  canvas.height = d.height * t;
  const g = canvas.getContext("2d")!;
  const base = PALETTE[o.style];
  const seed = d.width * 977 + d.height + d.rooms.reduce((n, r) => n + r.x * 31 + r.y * 17, 0);
  const lookAt = lookOfTile(d, o);

  // Rock first, everywhere.
  const rockRnd = seededRandom(seed);
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    if (o.rockImage) g.drawImage(o.rockImage, x * t, y * t, t, t);
    else {
      g.fillStyle = rockRnd() < 0.5 ? base.rock : base.rock2;
      g.fillRect(x * t, y * t, t, t);
    }
  }
  if (!o.rockImage && o.style !== "blueprint") hatchRock(g, d, t, base, seed);

  // The floor, tile by tile in its look. A smooth cave paints it on its own canvas and cuts it to the outline.
  const smooth = d.smooth ? smoothOutline(d.floor) : undefined;
  const target = smooth ? document.createElement("canvas") : canvas;
  if (smooth) {
    target.width = canvas.width;
    target.height = canvas.height;
  }
  const fg = target.getContext("2d")!;
  const floorRnd = seededRandom(seed ^ 0x9e3779b9);
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    // A smooth cave's outline reaches into rock tiles' corners, so their neighbours' floor is painted too.
    if (!d.floor[y][x] && !(smooth && nearFloor(d, x, y))) continue;
    const look = lookAt(x, y);
    const img = o.floorImages?.length ? o.floorImages[hash(x, y, seed) % o.floorImages.length] : undefined;
    if (img) fg.drawImage(img, x * t, y * t, t, t);
    else floorTile(fg, look, x, y, t, floorRnd);
  }
  if (smooth) {
    g.save();
    g.beginPath();
    for (const cell of smooth.cells) {
      cell.forEach(([px, py], i) => (i ? g.lineTo(px * t, py * t) : g.moveTo(px * t, py * t)));
      g.closePath();
    }
    g.clip("nonzero");
    g.drawImage(target, 0, 0);
    g.restore();
  }

  if (o.detail) paintDetail(g, d, t, o, seed, lookAt);
  paintWalls(g, [...d.walls, ...(o.doors ?? []).filter((w) => w.secret)], t, base, o.style);
  for (const door of o.doors ?? []) if (!door.secret) paintDoor(g, door, t, base, o.style);
}

/** Which look each floor tile has: its room's own, or the map's. */
function lookOfTile(d: Dungeon, o: PaintOptions): (x: number, y: number) => DungeonStyle {
  if (!o.roomLooks?.some(Boolean)) return () => o.style;
  return (x, y) => {
    const i = d.rooms.findIndex((r) => inShape(r, x, y));
    return (i >= 0 && o.roomLooks![i]) || o.style;
  };
}

function nearFloor(d: Dungeon, x: number, y: number) {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (d.floor[y + dy]?.[x + dx]) return true;
  return false;
}

const hash = (x: number, y: number, seed: number) => {
  let h = (x * 374761393 + y * 668265263 + seed) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
};

function floorTile(g: CanvasRenderingContext2D, look: DungeonStyle, x: number, y: number, t: number, rnd: () => number) {
  const p = PALETTE[look];
  const px = x * t;
  const py = y * t;
  g.fillStyle = rnd() < 0.5 ? p.floor : p.floor2;
  g.fillRect(px, py, t, t);
  g.strokeStyle = p.joint;
  g.lineWidth = Math.max(1, t / 32);
  if (look === "wood") {
    // Planks: three to a tile, with a staggered end.
    for (let i = 1; i < 3; i++) line(g, px, py + (i * t) / 3, px + t, py + (i * t) / 3);
    const cut = px + ((x + y) % 2 ? t / 2 : t / 4);
    line(g, cut, py, cut, py + t / 3);
    line(g, px + ((x + y) % 2 ? t / 4 : (t * 3) / 4), py + t / 3, px + ((x + y) % 2 ? t / 4 : (t * 3) / 4), py + (t * 2) / 3);
  } else if (look === "stone") {
    g.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
    if (rnd() < 0.25) line(g, px + rnd() * t, py + rnd() * t, px + rnd() * t, py + rnd() * t);
  } else if (look === "marble") {
    // Big slabs, two tiles across, with a faint vein.
    if (x % 2 === 0) line(g, px + 0.5, py, px + 0.5, py + t);
    if (y % 2 === 0) line(g, px, py + 0.5, px + t, py + 0.5);
    g.globalAlpha = 0.35;
    g.beginPath();
    g.moveTo(px + rnd() * t, py);
    g.quadraticCurveTo(px + rnd() * t, py + t / 2, px + rnd() * t, py + t);
    g.stroke();
    g.globalAlpha = 1;
  } else if (look === "cave" || look === "dirt") {
    g.fillStyle = p.joint;
    for (let i = 0; i < (look === "dirt" ? 6 : 3); i++) g.fillRect(px + rnd() * t, py + rnd() * t, t / 14, t / 14);
  } else {
    g.globalAlpha = 0.5;
    g.strokeRect(px + 0.5, py + 0.5, t - 1, t - 1);
    g.globalAlpha = 1;
  }
}

const line = (g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number) => {
  g.beginPath();
  g.moveTo(x1, y1);
  g.lineTo(x2, y2);
  g.stroke();
};

/** Rock beside the floor gets short hatching strokes, like a hand-drawn dungeon map. */
function hatchRock(g: CanvasRenderingContext2D, d: Dungeon, t: number, p: Palette, seed: number) {
  const rnd = seededRandom(seed ^ 0x51ed27);
  g.strokeStyle = p.wallTop;
  g.lineWidth = Math.max(1, t / 28);
  g.globalAlpha = 0.45;
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    if (d.floor[y][x] || !nearFloor(d, x, y)) continue;
    const slant = rnd() < 0.5 ? 1 : -1;
    for (let i = 0; i < 3; i++) {
      const cx = x * t + (0.2 + rnd() * 0.6) * t;
      const cy = y * t + (0.2 + rnd() * 0.6) * t;
      const len = t * (0.15 + rnd() * 0.12);
      line(g, cx - len, cy - len * slant, cx + len, cy + len * slant);
    }
  }
  g.globalAlpha = 1;
}

/** Walls as a dark band with a lighter top edge, so they read as stone rather than a line. */
function paintWalls(g: CanvasRenderingContext2D, walls: DungeonWall[], t: number, p: Palette, style: DungeonStyle) {
  const stroke = (color: string, width: number) => {
    g.strokeStyle = color;
    g.lineWidth = width;
    g.beginPath();
    for (const w of walls) {
      g.moveTo(w.x1 * t, w.y1 * t);
      g.lineTo(w.x2 * t, w.y2 * t);
    }
    g.stroke();
  };
  g.lineCap = "round";
  g.lineJoin = "round";
  if (style === "blueprint") return stroke(p.wall, Math.max(2, t / 10));
  stroke(p.wall, Math.max(3, t / 5));
  stroke(p.wallTop, Math.max(1, t / 18));
}

/** A closed wooden door with its frame posts; on a blueprint, an outline with its swing. */
function paintDoor(g: CanvasRenderingContext2D, w: DungeonWall, t: number, p: Palette, style: DungeonStyle) {
  const across = w.y1 === w.y2;
  const len = (across ? Math.abs(w.x2 - w.x1) : Math.abs(w.y2 - w.y1)) * t;
  const x = Math.min(w.x1, w.x2) * t;
  const y = Math.min(w.y1, w.y2) * t;
  const thick = Math.max(3, t * 0.22);
  const post = Math.max(3, t * 0.2);
  const rect = (along: number, size: number, depth: number): [number, number, number, number] =>
    across ? [x + along, y - depth / 2, size, depth] : [x - depth / 2, y + along, depth, size];
  g.save();
  if (style === "blueprint") {
    g.strokeStyle = p.door;
    g.lineWidth = Math.max(1, t / 24);
    g.strokeRect(...rect(0, len, thick / 2));
    // The swing, into the room below or to the right.
    g.beginPath();
    g.arc(x, y, len, 0, Math.PI / 2);
    g.globalAlpha = 0.5;
    g.stroke();
    g.restore();
    return;
  }
  g.fillStyle = p.door;
  g.strokeStyle = p.wall;
  g.lineWidth = Math.max(1, t / 28);
  g.fillRect(...rect(0, len, thick));
  g.strokeRect(...rect(0, len, thick));
  // Planks across the door.
  g.globalAlpha = 0.5;
  for (let i = 1; i < Math.round(len / (t / 3)); i++) {
    const [ax, ay, aw, ah] = rect((i * t) / 3, 0, thick);
    line(g, ax, ay, ax + (across ? 0 : aw), ay + (across ? ah : 0));
  }
  g.globalAlpha = 1;
  // Frame posts at each end.
  g.fillStyle = p.wall;
  g.fillRect(...rect(-post / 2, post, thick * 1.5));
  g.fillRect(...rect(len - post / 2, post, thick * 1.5));
  g.restore();
}

/** Rubble along the walls, stains, moss and cobwebs in corners, more of each with more detail. */
function paintDetail(g: CanvasRenderingContext2D, d: Dungeon, t: number, o: PaintOptions, seed: number, lookAt: (x: number, y: number) => DungeonStyle) {
  const a = o.detail ?? 0;
  const rnd = seededRandom(seed ^ 0x7f4a7c15);
  const rock = (x: number, y: number) => !d.floor[y]?.[x];
  for (let y = 0; y < d.height; y++) for (let x = 0; x < d.width; x++) {
    if (!d.floor[y][x]) continue;
    const look = lookAt(x, y);
    const p = PALETTE[look];
    const px = x * t;
    const py = y * t;
    const sides = { top: rock(x, y - 1), bottom: rock(x, y + 1), left: rock(x - 1, y), right: rock(x + 1, y) };
    const walled = sides.top || sides.bottom || sides.left || sides.right;
    if (look === "blueprint") continue;
    // Rubble: a handful of stones against a wall.
    if (walled && rnd() < a * 0.35) {
      const n = 3 + Math.floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const sx = sides.left ? rnd() * 0.3 : sides.right ? 0.7 + rnd() * 0.3 : rnd();
        const sy = sides.top ? rnd() * 0.3 : sides.bottom ? 0.7 + rnd() * 0.3 : rnd();
        const r = t * (0.03 + rnd() * 0.05);
        g.fillStyle = i % 2 ? p.wallTop : p.joint;
        g.beginPath();
        g.ellipse(px + sx * t, py + sy * t, r, r * (0.6 + rnd() * 0.4), rnd() * Math.PI, 0, Math.PI * 2);
        g.fill();
      }
    }
    // A stain.
    if (rnd() < a * 0.08) {
      const cx = px + rnd() * t;
      const cy = py + rnd() * t;
      const r = t * (0.3 + rnd() * 0.5);
      const grad = g.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, "rgba(20, 12, 6, 0.35)");
      grad.addColorStop(1, "rgba(20, 12, 6, 0)");
      g.fillStyle = grad;
      g.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    // Moss creeping from a wall.
    if (walled && look !== "wood" && look !== "marble" && rnd() < a * 0.07) {
      g.fillStyle = "rgba(78, 104, 52, 0.45)";
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(px + (sides.left ? rnd() * 0.4 : sides.right ? 0.6 + rnd() * 0.4 : rnd()) * t, py + (sides.top ? rnd() * 0.4 : sides.bottom ? 0.6 + rnd() * 0.4 : rnd()) * t, t * (0.06 + rnd() * 0.1), 0, Math.PI * 2);
        g.fill();
      }
    }
    // Cobwebs in a room's corners.
    const corner = sides.top && sides.left ? [0, 0, 1, 1] : sides.top && sides.right ? [1, 0, -1, 1] : sides.bottom && sides.left ? [0, 1, 1, -1] : sides.bottom && sides.right ? [1, 1, -1, -1] : undefined;
    if (corner && rnd() < a * 0.5) {
      const [cx, cy, sx, sy] = corner;
      const ox = px + cx * t;
      const oy = py + cy * t;
      const r = t * (0.45 + rnd() * 0.3);
      g.strokeStyle = "rgba(235, 235, 230, 0.35)";
      g.lineWidth = Math.max(1, t / 48);
      for (let i = 0; i <= 4; i++) {
        const ang = (i / 4) * (Math.PI / 2);
        line(g, ox, oy, ox + sx * Math.cos(ang) * r, oy + sy * Math.sin(ang) * r);
      }
      for (const k of [0.35, 0.65, 0.95]) {
        g.beginPath();
        for (let i = 0; i <= 4; i++) {
          const ang = (i / 4) * (Math.PI / 2);
          const qx = ox + sx * Math.cos(ang) * r * k;
          const qy = oy + sy * Math.sin(ang) * r * k;
          if (i) g.lineTo(qx, qy);
          else g.moveTo(qx, qy);
        }
        g.stroke();
      }
    }
  }
}

/** A picture the GM picked from their computer, ready to draw. */
export function loadLocalImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => (URL.revokeObjectURL(url), reject(new Error("That picture couldn't be read.")));
    img.src = url;
  });
}

/** The canvas as a WebP file (PNG where the browser can't make WebP). */
export function canvasFile(canvas: HTMLCanvasElement, name: string): Promise<File> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(new File([blob], `${name}.${blob.type === "image/webp" ? "webp" : "png"}`, { type: blob.type })) : reject(new Error("The picture couldn't be made."))),
      "image/webp",
      0.85,
    ),
  );
}
