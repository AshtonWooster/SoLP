// Draws a generated dungeon (shared/dungeon.ts) onto a canvas: floor, rock and walls, in a built-in
// style or with the GM's own floor and rock pictures (picked from their computer, so the canvas never
// reads an image from Storage, which would need the bucket's CORS set up).
import { type Dungeon, dungeonTilePixels } from "../../../shared/dungeon.ts";
import { seededRandom } from "../../../shared/stamps.ts";

export type DungeonStyle = "stone" | "wood" | "cave" | "blueprint";

export const DUNGEON_STYLES: { key: DungeonStyle; label: string }[] = [
  { key: "stone", label: "Stone" },
  { key: "wood", label: "Wooden floors" },
  { key: "cave", label: "Cave" },
  { key: "blueprint", label: "Blueprint" },
];

const PALETTE: Record<DungeonStyle, { floor: string; floor2: string; rock: string; rock2: string; wall: string; joint: string }> = {
  stone: { floor: "#77706a", floor2: "#857d76", rock: "#1c1a19", rock2: "#262321", wall: "#0b0a0a", joint: "#4f4a45" },
  wood: { floor: "#7a5434", floor2: "#8a6040", rock: "#1d1a17", rock2: "#25211d", wall: "#0d0b09", joint: "#4b301b" },
  cave: { floor: "#6b5a45", floor2: "#5f503d", rock: "#231d17", rock2: "#2c251d", wall: "#120e0b", joint: "#56483a" },
  blueprint: { floor: "#1f4f86", floor2: "#235894", rock: "#122c4d", rock2: "#122c4d", wall: "#e8f1ff", joint: "#3d6fa8" },
};

export interface PaintOptions {
  style: DungeonStyle;
  /** The GM's own pictures, tiled one per tile; they replace the style's floor or rock. */
  floorImage?: CanvasImageSource;
  rockImage?: CanvasImageSource;
  /** Pixels per tile; the full picture uses dungeonTilePixels, a preview fewer. */
  tile?: number;
}

/** Paint the dungeon onto `canvas` (resized to fit). */
export function paintDungeon(canvas: HTMLCanvasElement, d: Dungeon, o: PaintOptions) {
  const t = o.tile ?? dungeonTilePixels(d);
  canvas.width = d.width * t;
  canvas.height = d.height * t;
  const g = canvas.getContext("2d")!;
  const p = PALETTE[o.style];
  const rnd = seededRandom(d.width * 977 + d.height);
  for (let y = 0; y < d.height; y++) {
    for (let x = 0; x < d.width; x++) {
      const floor = d.floor[y][x];
      const img = floor ? o.floorImage : o.rockImage;
      if (img) {
        g.drawImage(img, x * t, y * t, t, t);
        continue;
      }
      g.fillStyle = floor ? (rnd() < 0.5 ? p.floor : p.floor2) : rnd() < 0.5 ? p.rock : p.rock2;
      g.fillRect(x * t, y * t, t, t);
      if (!floor) continue;
      g.strokeStyle = p.joint;
      g.lineWidth = Math.max(1, t / 32);
      if (o.style === "wood") {
        // Planks: three to a tile, with a staggered end.
        for (let i = 1; i < 3; i++) {
          g.beginPath();
          g.moveTo(x * t, y * t + (i * t) / 3);
          g.lineTo(x * t + t, y * t + (i * t) / 3);
          g.stroke();
        }
        const cut = x * t + ((x + y) % 2 ? t / 2 : t / 4);
        g.beginPath();
        g.moveTo(cut, y * t);
        g.lineTo(cut, y * t + t / 3);
        g.stroke();
      } else if (o.style === "stone") {
        g.strokeRect(x * t + 0.5, y * t + 0.5, t - 1, t - 1);
        if (rnd() < 0.25) {
          // A crack now and then.
          g.beginPath();
          g.moveTo(x * t + rnd() * t, y * t + rnd() * t);
          g.lineTo(x * t + rnd() * t, y * t + rnd() * t);
          g.stroke();
        }
      } else if (o.style === "cave") {
        g.fillStyle = p.joint;
        for (let i = 0; i < 3; i++) g.fillRect(x * t + rnd() * t, y * t + rnd() * t, t / 14, t / 14);
      } else {
        g.globalAlpha = 0.5;
        g.strokeRect(x * t + 0.5, y * t + 0.5, t - 1, t - 1);
        g.globalAlpha = 1;
      }
    }
  }
  // Walls: a thick line along every edge between floor and rock.
  g.strokeStyle = p.wall;
  g.lineCap = "square";
  g.lineWidth = Math.max(2, t / 8);
  g.beginPath();
  for (const w of d.walls) {
    g.moveTo(w.x1 * t, w.y1 * t);
    g.lineTo(w.x2 * t, w.y2 * t);
  }
  g.stroke();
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
