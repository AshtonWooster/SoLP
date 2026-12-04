// Taking a map out of SoLP: a Universal VTT file (.uvtt) for other virtual tables, and a printable
// page (which the browser's print dialog also saves as a PDF).
import { exportUvtt } from "../../../shared/uvtt.ts";
import type { MapInfo } from "../../../shared/types.ts";

/** Downloads text as a file. */
function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const fileName = (name: string) => name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim().replace(/\s+/g, "_") || "map";

/**
 * Saves the map as a .uvtt file. The picture goes in when the browser can read it; Storage may not
 * allow that from the page (its CORS), and then the file has the walls and doors only. Returns
 * whether the picture made it in.
 */
export async function downloadUvtt(map: MapInfo): Promise<boolean> {
  let image: { base64: string; pixelsPerGrid: number } | undefined;
  if (map.background) {
    try {
      const blob = await (await fetch(map.background)).blob();
      const bitmap = await createImageBitmap(blob);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      image = { base64: btoa(s), pixelsPerGrid: Math.round(bitmap.width / map.width) };
    } catch {
      image = undefined;
    }
  }
  download(`${fileName(map.name)}.uvtt`, exportUvtt(map, image), "application/json");
  return !!image || !map.background;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Opens the map on a page of its own and the print dialog, to print it or save it as a PDF. With
 * `players`, only what players would see: no hidden assets or pins, and no secret doors' marks.
 */
export function printMap(map: MapInfo, o: { players: boolean; grid: boolean }) {
  const w = window.open("", "_blank");
  if (!w) return false;
  const pct = (n: number, of: number) => `${(n / of) * 100}%`;
  const items = (map.items ?? []).filter((i) => !(o.players && i.hidden));
  const assets = items
    .filter((i) => i.kind === "image" && i.url)
    .map(
      (i) =>
        `<img src="${esc(i.url!)}" style="left:${pct(i.x, map.width)};top:${pct(i.y, map.height)};width:${pct(i.w ?? 1, map.width)};height:${pct(i.h ?? 1, map.height)};${i.rotation ? `transform:rotate(${i.rotation}deg);` : ""}">`,
    )
    .join("");
  const pins = items
    .filter((i) => i.kind === "pin")
    .map((i) => `<span class="pin" style="left:${pct(i.x, map.width)};top:${pct(i.y, map.height)}">● ${esc(i.name ?? "")}</span>`)
    .join("");
  const lines = o.grid
    ? `<svg viewBox="0 0 ${map.width} ${map.height}" preserveAspectRatio="none">${Array.from({ length: map.width + 1 }, (_, x) => `<line x1="${x}" y1="0" x2="${x}" y2="${map.height}"/>`).join("")}${Array.from({ length: map.height + 1 }, (_, y) => `<line x1="0" y1="${y}" x2="${map.width}" y2="${y}"/>`).join("")}</svg>`
    : "";
  const bg = map.background && !(o.players && map.backgroundHidden) ? `<img class="bg" src="${esc(map.background)}">` : "";
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(map.name)}</title><style>
    @page { margin: 10mm; }
    body { margin: 0; font: 12px system-ui, sans-serif; color: #111; }
    h1 { font-size: 14px; margin: 0 0 6px; }
    .map { position: relative; width: 100%; aspect-ratio: ${map.width} / ${map.height}; background: #fff; overflow: hidden; }
    .map img { position: absolute; }
    .map .bg { left: 0; top: 0; width: 100%; height: 100%; }
    .map svg { position: absolute; inset: 0; width: 100%; height: 100%; }
    .map line { stroke: #0005; stroke-width: 0.02; }
    .pin { position: absolute; transform: translate(-0.35em, -50%); white-space: nowrap; background: #fffc; padding: 0 3px; border-radius: 3px; }
  </style></head><body><h1>${esc(map.name)} <small>(${map.width}×${map.height} squares)</small></h1>
  <div class="map">${bg}${assets}${lines}${pins}</div>
  <script>window.addEventListener("load", () => setTimeout(() => window.print(), 200));</script></body></html>`);
  w.document.close();
  return true;
}
