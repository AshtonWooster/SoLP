// Trace walls from a map picture: the picture is shrunk to the map's grid, each tile's brightness
// measured, and tiles split into floor and rock at the brightness that best separates them (Otsu's
// method). The walls are the edges between, joined into long straight pieces, as the dungeon
// generator makes them. The picture is one the GM picks from their computer, so nothing is read from
// Storage (which would need the bucket's CORS set up).
import { dungeonWalls, type DungeonWall } from "../../../shared/dungeon.ts";

/** Each tile's brightness, 0 to 255, row by row. */
export function tileBrightness(img: CanvasImageSource, width: number, height: number, samples = 8): number[] {
  const c = document.createElement("canvas");
  c.width = width * samples;
  c.height = height * samples;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, c.width, c.height);
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const out = new Array<number>(width * height).fill(0);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      out[Math.floor(y / samples) * width + Math.floor(x / samples)] += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
  }
  return out.map((v) => v / (samples * samples));
}

/** The brightness that best splits the tiles into two groups (Otsu's method). */
export function splitPoint(values: number[]): number {
  const hist = new Array<number>(256).fill(0);
  for (const v of values) hist[Math.max(0, Math.min(255, Math.round(v)))]++;
  const total = values.length;
  const sum = hist.reduce((s, n, i) => s + n * i, 0);
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let at = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      at = t;
    }
  }
  return at + 0.5;
}

/** Walls around the floor: light tiles are floor (or dark ones, with `darkFloor`). */
export function traceWalls(brightness: number[], width: number, height: number, darkFloor = false): DungeonWall[] {
  const cut = splitPoint(brightness);
  const floor = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (brightness[y * width + x] > cut) !== darkFloor));
  return dungeonWalls(floor);
}
