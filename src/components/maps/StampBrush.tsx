import { Stamp } from "lucide-react";
import { RangeInput } from "../RangeInput.tsx";
import { useEffect, useRef, useState } from "react";
import { newId } from "../../../shared/engine.ts";
import { libraryEntries, type MapAsset, searchLibrary } from "../../../shared/mapAssets.ts";
import {
  BRUSH_IMAGES_MAX,
  BRUSH_SIZE_MAX,
  BRUSH_SIZE_MIN,
  BRUSH_SPACING_MAX,
  BRUSH_SPACING_MIN,
  cleanBrush,
  pointsAlong,
  seededRandom,
  type StampBrush,
  stampItems,
} from "../../../shared/stamps.ts";
import type { MapInfo, MapItem } from "../../../shared/types.ts";
import { useCollection } from "../../api.ts";

const KEY = "solp.stampBrush";

/** The GM's brush, remembered on this device. */
export function useBrush(): [StampBrush, (b: StampBrush) => void] {
  const [brush, setBrush] = useState<StampBrush>(() => {
    try {
      return cleanBrush(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
    } catch {
      return cleanBrush(undefined);
    }
  });
  return [
    brush,
    (b) => {
      const next = cleanBrush(b);
      setBrush(next);
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {
        /* private window: just not remembered */
      }
    },
  ];
}

/** Each image's width over height, measured once it loads, so stamps keep their pictures' shapes. */
const aspects = new Map<string, number>();
function measure(url: string) {
  if (aspects.has(url)) return;
  aspects.set(url, 1);
  const img = new Image();
  img.onload = () => img.naturalWidth && img.naturalHeight && aspects.set(url, img.naturalWidth / img.naturalHeight);
  img.src = url;
}

/** The brush's settings: which library images it paints with, how big, how far apart, and how varied. */
export function StampTools({
  gameId,
  maps,
  brush,
  setBrush,
  painting,
  setPainting,
}: {
  gameId: string;
  maps: Pick<MapInfo, "items">[];
  brush: StampBrush;
  setBrush: (b: StampBrush) => void;
  painting: boolean;
  setPainting: (on: boolean) => void;
}) {
  const saved = useCollection<MapAsset>(`games/${gameId}/mapAssets`);
  const [search, setSearch] = useState("");
  const entries = libraryEntries(saved, maps);
  const shown = searchLibrary(entries, search);
  const picked = new Set(brush.images.map((i) => i.url));
  useEffect(() => {
    if (!painting) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPainting(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [painting, setPainting]);
  const toggle = (url: string, name: string) => {
    if (picked.has(url)) setBrush({ ...brush, images: brush.images.filter((i) => i.url !== url) });
    else if (brush.images.length < BRUSH_IMAGES_MAX) setBrush({ ...brush, images: [...brush.images, { url, name }] });
  };
  const num = (key: "size" | "spacing" | "sizeJitter" | "scatter", label: string, min: number, max: number, step: number, unit = "") => (
    <label className="stamp-field">
      <span>
        {label} <span className="muted small">{unit === "%" ? `${Math.round(brush[key] * 100)}%` : `${brush[key]}${unit}`}</span>
      </span>
      <RangeInput min={min} max={max} step={step} value={brush[key]} aria-label={label} onChange={(e) => setBrush({ ...brush, [key]: Number(e.target.value) })} />
    </label>
  );
  return (
    <section className="me-section stamp-tools">
      <button className={"big-button" + (painting ? " on" : "")} aria-pressed={painting} disabled={!brush.images.length} onClick={() => setPainting(!painting)}>
        <Stamp aria-hidden="true" /> {painting ? "Painting… (Esc stops)" : "Paint with this brush"}
      </button>
      {!brush.images.length && <p className="muted small">Pick one or more images to paint with. Several mix at random.</p>}
      {entries.length > 8 && <input type="search" aria-label="Search brush images" placeholder="Search assets" value={search} onChange={(e) => setSearch(e.target.value)} />}
      {saved && entries.length === 0 && <p className="muted small">Upload images to the asset library first; the brush paints with them.</p>}
      <ul className="plain stamp-grid" aria-label="Brush images">
        {shown.map((e) => (
          <li key={e.id}>
            <button className={"me-library-thumb" + (picked.has(e.url) ? " on" : "")} aria-pressed={picked.has(e.url)} title={e.name} aria-label={`Paint with ${e.name}`} onClick={() => toggle(e.url, e.name)}>
              <img src={e.url} alt="" draggable={false} />
            </button>
          </li>
        ))}
      </ul>
      <label className="me-check">
        <input type="checkbox" checked={!!brush.tiles} onChange={(e) => setBrush({ ...brush, tiles: e.target.checked })} /> Paint whole tiles (floors, roads, water)
      </label>
      {!brush.tiles && (
        <>
          {num("size", "Size", BRUSH_SIZE_MIN, BRUSH_SIZE_MAX, 0.25, " tiles")}
          {num("spacing", "Spacing", BRUSH_SPACING_MIN, BRUSH_SPACING_MAX, 0.25, " tiles")}
          {num("sizeJitter", "Vary size", 0, 0.5, 0.05, "%")}
          {num("scatter", "Scatter", 0, 2, 0.1, " tiles")}
          <label className="me-check">
            <input type="checkbox" checked={brush.rotate} onChange={(e) => setBrush({ ...brush, rotate: e.target.checked })} /> Turn each one at random
          </label>
        </>
      )}
      <label className="me-check">
        <input type="checkbox" checked={brush.hidden} onChange={(e) => setBrush({ ...brush, hidden: e.target.checked })} /> Place hidden from players
      </label>
    </section>
  );
}

/**
 * Over the map while painting: drag to lay stamps along the way. They show as a preview while the
 * pointer is down and are placed together on release, as one step to undo.
 */
export function StampDraw({ map, brush, room, onPlace }: { map: MapInfo; brush: StampBrush; room: number; onPlace: (items: Partial<MapItem>[]) => void }) {
  const [path, setPath] = useState<{ x: number; y: number }[] | null>(null);
  const seed = useRef(1);
  const ids = useRef<string[]>([]);
  for (const i of brush.images) measure(i.url);
  const at = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * map.width, y: ((e.clientY - b.top) / b.height) * map.height };
  };
  // The same seed and ids for the whole stroke, so the preview doesn't flicker and matches what's placed.
  const preview = path
    ? stampItems(pointsAlong(path, brush.tiles ? 0.25 : brush.spacing), brush, {
        random: seededRandom(seed.current),
        newId: (() => {
          let n = 0;
          return () => (ids.current[n] ??= newId(), ids.current[n++]);
        })(),
        room,
        aspect: (url) => aspects.get(url) ?? 1,
      })
    : [];
  const pct = (n: number, of: number) => `${(n / of) * 100}%`;
  return (
    <div
      className="stamp-draw"
      role="application"
      aria-label="Drag across the map to paint with the stamp brush"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        seed.current = (Math.random() * 2 ** 32) >>> 0;
        ids.current = [];
        setPath([at(e)]);
      }}
      onPointerMove={(e) => {
        if (!path) return;
        const p = at(e);
        const last = path[path.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) > 0.05) setPath([...path, p]);
      }}
      onPointerUp={() => {
        if (preview.length) onPlace(preview);
        setPath(null);
      }}
      onPointerCancel={() => setPath(null)}
      onClick={(e) => e.stopPropagation()}
    >
      {preview.map((i) => (
        <span key={i.id} className="stamp-ghost" style={{ left: pct(i.x!, map.width), top: pct(i.y!, map.height), width: pct(i.w!, map.width), height: pct(i.h!, map.height) }}>
          <img src={i.url} alt="" draggable={false} style={{ rotate: i.rotation ? `${i.rotation}deg` : undefined }} />
        </span>
      ))}
      {room <= 0 && <span className="stamp-full small">This map holds no more assets.</span>}
    </div>
  );
}
