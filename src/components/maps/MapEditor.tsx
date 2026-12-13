import { VfxPick } from "../vfx/VfxPick.tsx";
import { AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignHorizontalSpaceAround, AlignStartHorizontal, AlignStartVertical, AlignVerticalSpaceAround, BrickWall, Castle, Download, Printer, CloudFog, Eye, EyeOff, Grid3x3, ImagePlus, Images, Layers as LayersIcon, Lock, LockOpen, MapPin, MousePointer2, Redo2, RotateCcw, SlidersHorizontal, Stamp, Undo2, Users, ZoomIn, ZoomOut } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { NpcTemplate } from "../../../shared/character.ts";
import { newId } from "../../../shared/engine.ts";
import { arrivalSpot, type Corner, MAP_MAX, MAX_ITEMS, MAP_MIN, movePin, moveRect, type Rect, resizeRect, snapValue, travels } from "../../../shared/maps.ts";
import { normalizeNpc, npcSpawnData } from "../../../shared/ruleset.ts";
import type { MapInfo, MapItem, SavedMap, TableAction, TableState, Token } from "../../../shared/types.ts";
import { useCollection, useStatFormulas } from "../../api.ts";
import { ImageUpload, IMAGE_ACCEPT, useImageUpload } from "../ImageUpload.tsx";
import { NumberField } from "../NumberField.tsx";
import { PIN_COLORS, Pin } from "./MapLayers.tsx";
import { AreaLayer, LightLayer, boxAction, drawHint, FogDraw, FogLayer, FogTools, ZoneLayer, type FogMode } from "./Fog.tsx";
import { WallDraw, WallLayer, WallProps, WallTools, type WallMode } from "./Walls.tsx";
import { ThingEditor } from "./ThingEditor.tsx";
import { ItemVfxLayer } from "./MapLayers.tsx";
import { ItemEffects } from "./ItemEffects.tsx";
import { arrangeItems, pasteItems, type AlignHow, type MapClipboard } from "../../../shared/mapArrange.ts";
import { downloadUvtt, printMap } from "./mapExport.ts";
import { tileBrightness, traceWalls } from "./traceWalls.ts";
import { loadLocalImage } from "./dungeonPaint.ts";
import { MAX_WALLS } from "../../../shared/walls.ts";
import { MAX_LIGHT_RADIUS } from "../../../shared/lighting.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { useStatusVfx } from "../vfx/useVfx.ts";
import { DungeonDialog } from "./DungeonGenerator.tsx";
import { fogMask, itemInView, tokenInView } from "../../../shared/fog.ts";
import { assetName } from "../../../shared/mapAssets.ts";
import { ASSET_DRAG, type AssetDrag, AssetLibrary, saveToLibrary } from "./AssetLibrary.tsx";
import { dropTarget } from "../dragDrop.ts";
import { Rail, RailButton, ToolbarMenu } from "../RailMenu.tsx";
import { EDITOR_CELL, fitZoom } from "../gmScreen.ts";
import { StampDraw, StampTools, useBrush } from "./StampBrush.tsx";

type Act = (a: TableAction) => boolean;
type LayerKey = "pins" | "tokens" | "assets" | "background";
type Selection = { type: "item" | "token"; id: string } | null;
/** A token on the map being edited. Ghosts are player characters on a map the players aren't on: where they'll arrive. */
type EditorToken = Token & { ghost?: boolean };

const LAYERS: { key: LayerKey; label: string; hint: string }[] = [
  { key: "pins", label: "Pins & notes", hint: "Drawn over everything" },
  { key: "tokens", label: "Tokens", hint: "Players and characters" },
  { key: "assets", label: "Assets", hint: "Images over the background" },
  { key: "background", label: "Background", hint: "The map image" },
];
const BASE_CELL = EDITOR_CELL;
const HISTORY_LIMIT = 60;

/** The GM's choice to snap to the grid, remembered on this device. */
export function useSnap(): [boolean, (on: boolean) => void] {
  const [snap, setSnap] = useState(() => {
    try {
      return localStorage.getItem("solp.mapSnap") !== "off";
    } catch {
      return true;
    }
  });
  return [
    snap,
    (on) => {
      setSnap(on);
      try {
        localStorage.setItem("solp.mapSnap", on ? "on" : "off");
      } catch {
        /* private window: just not remembered */
      }
    },
  ];
}

/** The map being edited (on the table or not), and the tokens on it. */
export function editedMap(table: TableState, mapId: string): { map: MapInfo & { id: string }; tokens: EditorToken[]; current: boolean } | undefined {
  if (mapId === table.map.id) return { map: table.map as MapInfo & { id: string }, tokens: Object.values(table.tokens), current: true };
  const saved = table.maps?.[mapId];
  if (!saved) return undefined;
  const players = Object.values(table.tokens).filter(travels);
  return {
    map: saved,
    tokens: [...Object.values(saved.tokens), ...players.map((t, i) => ({ ...t, ...arrivalSpot(saved as SavedMap, t.id, i), ghost: true }))],
    current: false,
  };
}

type Drag =
  | { kind: "move" | "resize"; id: string; corner?: Corner; sx: number; sy: number; from: Rect; to: Rect; moved: boolean }
  | { kind: "pin"; id: string; sx: number; sy: number; from: { x: number; y: number }; to: { x: number; y: number }; moved: boolean }
  | { kind: "token"; id: string; sx: number; sy: number; from: { x: number; y: number }; to: { x: number; y: number }; moved: boolean };
/** A drag as it starts: the pointer position is filled in by startDrag. */
type DragStart = Drag extends infer D ? (D extends Drag ? Omit<D, "sx" | "sy" | "moved"> : never) : never;

/**
 * The map editor: three layers (background at the bottom, assets in the middle, tokens on top) with
 * pins and notes over them. Drag to move, corners to resize, snap to the grid or place freely, and
 * hide anything from players. Works on the map the players are on or one being got ready.
 */
export function MapEditor({
  gameId,
  table,
  mapId,
  act,
  onEditToken,
  railStart,
  banner,
}: {
  gameId: string;
  table: TableState;
  mapId: string;
  act: Act;
  /** Open a token's stats on the table screen (tokens on the players' map only). */
  onEditToken?: (tokenId: string) => void;
  /** Tools at the top of the rail, before the editor's own (the Maps menu). */
  railStart?: ReactNode;
  /** Shown over the map: whether the players are on it. */
  banner?: ReactNode;
}) {
  const scope = editedMap(table, mapId);
  const [sel, setSel] = useState<Selection>(null);
  // More assets and pins picked with Shift+click, beside the selected one: to line up, copy or delete together.
  const [extra, setExtra] = useState<string[]>([]);
  const [tool, setTool] = useState<"select" | "pin">("select");
  const [snap, setSnap] = useSnap();
  const [zoom, setZoom] = useState(1);
  const [asPlayers, setAsPlayers] = useState(false);
  const [fogMode, setFogMode] = useState<FogMode>(null);
  const [wallMode, setWallMode] = useState<WallMode>(null);
  // The wall or door being changed (secret, locked, breakable), picked with the walls' Change tool.
  const [pickedWallId, setPickedWallId] = useState<string | null>(null);
  const [brush, setBrush] = useBrush();
  const [painting, setPainting] = useState(false);
  const [layers, setLayers] = useState<Record<LayerKey, { show: boolean; lock: boolean }>>({
    pins: { show: true, lock: false },
    tokens: { show: true, lock: false },
    assets: { show: true, lock: false },
    background: { show: true, lock: false },
  });
  const [drag, setDrag] = useState<Drag | null>(null);
  // A pin whose label and note are being typed right on the map.
  const [editingPin, setEditingPin] = useState<string | null>(null);
  const [error, setError] = useState("");
  const history = useRef<Record<string, { undo: MapItem[][]; redo: MapItem[][] }>>({});
  const [, bump] = useState(0);
  const canvasRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => (setSel(null), setExtra([])), [mapId]);
  // Each map opens zoomed to fill the space it has; Reset view comes back to that.
  const fit = () => {
    const w = wrapRef.current;
    const m = scopeMap.current;
    return w && m ? fitZoom(w.clientWidth - 48, w.clientHeight - 48, m.width, m.height) : 1;
  };
  const scopeMap = useRef<MapInfo | undefined>(undefined);
  scopeMap.current = scope?.map;
  useLayoutEffect(() => setZoom(fit()), [mapId]); // eslint-disable-line react-hooks/exhaustive-deps

  const map = scope?.map;
  // The VFX library, only once an item on this map plays one.
  const itemVfx = useStatusVfx(map?.items?.some((i) => i.vfx) ? gameId : "", undefined);
  const items = map?.items ?? [];
  const cell = BASE_CELL * zoom;
  const hist = (history.current[mapId] ??= { undo: [], redo: [] });
  const selectedItem = sel?.type === "item" ? items.find((i) => i.id === sel.id) : undefined;
  const picked = selectedItem ? [selectedItem, ...items.filter((i) => extra.includes(i.id) && i.id !== selectedItem.id)] : [];
  const [copied, setCopied] = useState(0);
  /** Shift+click: add an item to (or take it out of) the picked ones. Returns whether it did. */
  const shiftPick = (e: React.PointerEvent, id: string) => {
    if (!e.shiftKey || !selectedItem || selectedItem.id === id) return false;
    e.stopPropagation();
    setExtra((x) => (x.includes(id) ? x.filter((y) => y !== id) : [...x, id]));
    return true;
  };
  const selectedToken = sel?.type === "token" ? scope?.tokens.find((t) => t.id === sel.id) : undefined;
  const pickedWall = pickedWallId ? map?.walls?.find((w) => w.id === pickedWallId) : undefined;

  /** Every change to assets and pins goes through here, so it can be undone. */
  const change = (action: TableAction) => {
    const before = structuredClone(items);
    if (!act(action)) return false;
    hist.undo.push(before);
    if (hist.undo.length > HISTORY_LIMIT) hist.undo.shift();
    hist.redo = [];
    bump((n) => n + 1);
    return true;
  };
  const undo = () => {
    const prev = hist.undo.pop();
    if (!prev) return;
    hist.redo.push(structuredClone(items));
    act({ type: "setMapItems", mapId, items: prev });
    bump((n) => n + 1);
  };
  const redo = () => {
    const next = hist.redo.pop();
    if (!next) return;
    hist.undo.push(structuredClone(items));
    act({ type: "setMapItems", mapId, items: next });
    bump((n) => n + 1);
  };
  const updateItem = (id: string, patch: Partial<MapItem>) => change({ type: "updateMapItem", mapId, itemId: id, patch });
  const removeItem = (id: string) => change({ type: "removeMapItem", mapId, itemId: id }) && setSel(null);
  const duplicate = (item: MapItem) => {
    const copy = { ...structuredClone(item), id: newId(), x: item.x + 1, y: item.y + 1 };
    if (change({ type: "addMapItem", mapId, item: copy })) setSel({ type: "item", id: copy.id });
  };

  /** The middle of what the GM is looking at, in tiles. */
  const viewCenter = () => {
    const w = wrapRef.current;
    if (!w || !map) return { x: 1, y: 1 };
    return {
      x: Math.max(0, Math.min(map.width - 1, (w.scrollLeft + w.clientWidth / 2) / cell)),
      y: Math.max(0, Math.min(map.height - 1, (w.scrollTop + w.clientHeight / 2) / cell)),
    };
  };

  /** Put an image on the asset layer, centered on `at` (in tiles) or the middle of the view. */
  const addImage = async (url: string, name?: string, at?: { x: number; y: number }) => {
    if (!map) return;
    // Sized from the picture's own shape: its longer side a quarter of the map, at least a tile.
    const ratio = await new Promise<number>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1);
      img.onerror = () => resolve(1);
      img.src = url;
    });
    const long = Math.max(1, Math.min(6, Math.round(Math.min(map.width, map.height) / 4)));
    let w = ratio >= 1 ? long : long * ratio;
    let h = ratio >= 1 ? long / ratio : long;
    w = Math.max(snap ? 1 : 0.25, snapValue(w, snap));
    h = Math.max(snap ? 1 : 0.25, snapValue(h, snap));
    const c = at ?? viewCenter();
    const item: Partial<MapItem> = { id: newId(), kind: "image", url, x: snapValue(c.x - w / 2, snap), y: snapValue(c.y - h / 2, snap), w, h };
    if (name) item.name = name.slice(0, 60);
    if (change({ type: "addMapItem", mapId, item })) {
      setSel({ type: "item", id: item.id! });
      setLayers((l) => ({ ...l, assets: { ...l.assets, show: true } }));
    }
  };
  // An asset dragged from the library (with a mouse, or a finger by pressing and holding) lands where it's let go.
  const assetTarget = dropTarget<AssetDrag>(ASSET_DRAG, ({ url, name }, at) => {
    const r = canvasRef.current!.getBoundingClientRect();
    addImage(url, name, { x: (at.x - r.left) / cell, y: (at.y - r.top) / cell });
  });
  const assetDrop = {
    ...assetTarget,
    ref: (el: HTMLDivElement | null) => {
      canvasRef.current = el;
      assetTarget.ref(el);
    },
  };

  // Keyboard: Delete, arrows to nudge, Ctrl+Z / Ctrl+Shift+Z, Ctrl+D, H to hide, Escape.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("input, textarea, select, [contenteditable], .overlay")) return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
        return;
      }
      // Copy and paste assets and pins, on this map or another.
      if (mod && e.key.toLowerCase() === "c" && picked.length) {
        e.preventDefault();
        localStorage.setItem(CLIPBOARD_KEY, JSON.stringify({ from: mapId, items: picked } satisfies MapClipboard));
        setCopied(picked.length);
        return;
      }
      if (mod && e.key.toLowerCase() === "v") {
        let clip: MapClipboard | undefined;
        try {
          clip = JSON.parse(localStorage.getItem(CLIPBOARD_KEY) ?? "");
        } catch {
          clip = undefined;
        }
        if (!clip?.items?.length) return;
        e.preventDefault();
        const pasted = pasteItems(clip, mapId, MAX_ITEMS - items.length, newId);
        if (pasted.length && change({ type: "setMapItems", mapId, items: [...items, ...pasted] })) {
          setSel({ type: "item", id: pasted[0].id });
          setExtra(pasted.slice(1).map((i) => i.id));
        }
        return;
      }
      if (extra.length && (e.key === "Delete" || e.key === "Backspace")) {
        e.preventDefault();
        const gone = new Set(picked.map((i) => i.id));
        if (change({ type: "setMapItems", mapId, items: items.filter((i) => !gone.has(i.id)) })) (setSel(null), setExtra([]));
        return;
      }
      if (e.key === "Escape") {
        setExtra([]);
        setSel(null);
        setTool("select");
        setPainting(false);
        return;
      }
      if (!selectedItem) return;
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicate(selectedItem);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        removeItem(selectedItem.id);
      } else if (e.key.toLowerCase() === "h" && !mod) {
        updateItem(selectedItem.id, { hidden: !selectedItem.hidden });
      } else if (e.key.startsWith("Arrow") && !selectedItem.locked) {
        e.preventDefault();
        const step = snap || e.shiftKey ? 1 : 0.1;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        updateItem(selectedItem.id, { x: snapValue(selectedItem.x + dx, false), y: snapValue(selectedItem.y + dy, false) });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Dragging: follow the pointer, then save once on release.
  useEffect(() => {
    if (!drag || !map) return;
    const onMove = (e: PointerEvent) => {
      const dx = (e.clientX - drag.sx) / cell;
      const dy = (e.clientY - drag.sy) / cell;
      // Alt flips snapping for this drag.
      const snapNow = e.altKey ? !snap : snap;
      const moved = drag.moved || Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 3;
      if (drag.kind === "move") setDrag({ ...drag, moved, to: moveRect(drag.from, dx, dy, snapNow) });
      else if (drag.kind === "resize") setDrag({ ...drag, moved, to: resizeRect(drag.from, drag.corner!, dx, dy, { snap: snapNow, keepAspect: e.shiftKey }) });
      else if (drag.kind === "pin") {
        setDrag({ ...drag, moved, to: movePin(drag.from, dx, dy, snapNow) });
      } else if (drag.kind === "token") {
        const tile = (v: number, max: number) => Math.max(0, Math.min(max - 1, Math.round(v)));
        setDrag({ ...drag, moved, to: { x: tile(drag.from.x + dx, map.width), y: tile(drag.from.y + dy, map.height) } });
      }
    };
    const onUp = () => {
      const d = drag;
      setDrag(null);
      if (!d.moved) return;
      if (d.kind === "token") act({ type: "placeToken", mapId, tokenId: d.id, x: d.to.x, y: d.to.y });
      else updateItem(d.id, d.to);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp, { once: true });
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  });

  if (!scope || !map) return <p className="muted">That map is gone. Pick another one.</p>;

  const startDrag = (e: React.PointerEvent, d: DragStart) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    setDrag({ ...d, sx: e.clientX, sy: e.clientY, moved: false } as Drag);
  };

  /** Where an item is drawn right now (following a drag in progress). */
  const live = (i: MapItem) => (drag && drag.id === i.id && drag.kind !== "token" ? { ...i, ...drag.to } : i);
  const shown = (hidden?: boolean) => !(asPlayers && hidden);
  // Viewing as players, what's under the fog is left out too, as it is on their screens.
  const mask = asPlayers ? fogMask(map) : undefined;
  const images = items.filter((i) => i.kind === "image" && shown(i.hidden) && itemInView(map, mask, i)).map(live);
  const pins = items.filter((i) => i.kind === "pin" && shown(i.hidden) && itemInView(map, mask, i)).map(live);
  const tokens = scope.tokens.filter((t) => shown(t.hidden) && tokenInView(map, mask, t));
  const px = (n: number) => `${n * cell}px`;
  // Every map in the game, for the asset library to count where each image is used.
  const allMaps = [table.map, ...Object.values(table.maps ?? {})];
  const hiddenCount = items.filter((i) => i.hidden).length + scope.tokens.filter((t) => t.hidden).length + (map.background && map.backgroundHidden ? 1 : 0);

  const layerRows = (
    <ul className="plain me-layers">
      {LAYERS.map((l) => (
        <li key={l.key}>
          <span>
            <strong>{l.label}</strong> <span className="muted small">{l.hint}</span>
          </span>
          <button
            className={"icon" + (layers[l.key].show ? "" : " off")}
            aria-label={`${layers[l.key].show ? "Hide" : "Show"} the ${l.label} layer while editing`}
            title="Show or hide while you edit (players aren't affected)"
            onClick={() => setLayers({ ...layers, [l.key]: { ...layers[l.key], show: !layers[l.key].show } })}
          >
            {layers[l.key].show ? <Eye aria-hidden="true" /> : <EyeOff aria-hidden="true" />}
          </button>
          {l.key === "background" ? (
            // The background can't be locked; an empty slot keeps its eye in line with the others.
            <span className="me-layer-slot" aria-hidden="true" />
          ) : (
            <button
              className={"icon" + (layers[l.key].lock ? " on" : "")}
              aria-label={`${layers[l.key].lock ? "Unlock" : "Lock"} the ${l.label} layer`}
              title="Lock: clicks go through to the layers below"
              onClick={() => setLayers({ ...layers, [l.key]: { ...layers[l.key], lock: !layers[l.key].lock } })}
            >
              {layers[l.key].lock ? <Lock aria-hidden="true" /> : <LockOpen aria-hidden="true" />}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
  const zoomBy = (d: number) => setZoom((z) => Math.max(0.4, Math.min(2.4, +(z + d).toFixed(1))));

  // Laid out like Game Mode: the tools down a rail on the left (menus open beside it), the map in
  // the middle, and what's selected on the right.
  return (
    <div className="map-editor-screen">
      <Rail label="Map editor tools" className="edit-rail">
        {railStart}
        {railStart && <span className="rail-sep" aria-hidden="true" />}
        <RailButton icon={MousePointer2} label="Select" pressed={tool === "select" && !fogMode && !wallMode && !painting} title="Select, drag and resize (Esc)" onClick={() => (setTool("select"), setFogMode(null), setWallMode(null), setPainting(false))} />
        <RailButton
          icon={MapPin}
          label="Pin"
          pressed={tool === "pin"}
          title="Click the map to drop a pin with a note"
          onClick={() => {
            setTool("pin");
            setFogMode(null);
            setWallMode(null);
            setPainting(false);
          }}
        />
        <ToolbarMenu icon={CloudFog} title="Fog of war" label="Fog" badge={fogMode ? <span className="count-badge" aria-label="Fog brush on">on</span> : null}>
          {() => (
            <FogTools
              mode={fogMode}
              setMode={(m) => {
                setFogMode(m);
                if (m) (setTool("select"), setWallMode(null), setPainting(false));
              }}
              onAll={(hidden) => act({ type: "fogAll", mapId, hidden })}
              map={map}
              act={act}
            />
          )}
        </ToolbarMenu>
        <ToolbarMenu icon={BrickWall} title="Walls and doors" label="Walls" badge={wallMode ? <span className="count-badge" aria-label="Wall brush on">on</span> : null}>
          {() => (
            <WallTools
              mode={wallMode}
              count={map.walls?.length ?? 0}
              setMode={(m) => {
                setWallMode(m);
                if (m) (setTool("select"), setFogMode(null), setPainting(false));
              }}
              onClear={() => act({ type: "setWalls", mapId, walls: [] })}
              onTrace={(file, darkFloor) =>
                loadLocalImage(file).then(
                  (img) => {
                    const walls = traceWalls(tileBrightness(img, map.width, map.height), map.width, map.height, darkFloor);
                    if (!walls.length) return setError("No walls found: the picture is all one shade.");
                    act({ type: "addWalls", mapId, walls: walls.slice(0, Math.max(0, MAX_WALLS - (map.walls?.length ?? 0))) });
                  },
                  () => setError("That picture couldn't be read."),
                )
              }
              />
            )}
          </ToolbarMenu>
        <ToolbarMenu icon={Stamp} title="Stamp brush" label="Stamp" badge={painting ? <span className="count-badge" aria-label="Stamp brush on">on</span> : null}>
          {() => (
            <StampTools
              gameId={gameId}
              maps={allMaps}
              brush={brush}
              setBrush={setBrush}
              painting={painting}
              setPainting={(on) => {
                setPainting(on);
                if (on) (setTool("select"), setFogMode(null), setWallMode(null), setSel(null), setLayers((l) => ({ ...l, assets: { ...l.assets, show: true } })));
              }}
            />
          )}
        </ToolbarMenu>
        <span className="rail-sep" aria-hidden="true" />
        <UploadButton gameId={gameId} onUploaded={(url, file) => (saveToLibrary(gameId, url, file).catch(() => {}), addImage(url, assetName(file)))} onError={setError} />
        <ToolbarMenu icon={Images} title="Asset library" label="Assets" wide>
          {() => <AssetLibrary embedded gameId={gameId} maps={allMaps} onPlace={(url, name) => addImage(url, name)} onUploaded={(url, file) => addImage(url, assetName(file))} />}
        </ToolbarMenu>
        <ToolbarMenu icon={Users} title="Add tokens" label="Tokens">
          {() => <PlaceCharacters gameId={gameId} map={map} act={act} />}
        </ToolbarMenu>
        <span className="rail-sep" aria-hidden="true" />
        <ToolbarMenu icon={LayersIcon} title="Layers" label="Layers">
          {() => (
            <>
              {layerRows}
              {hiddenCount > 0 && <p className="muted small">{hiddenCount} hidden from players. They show faded here.</p>}
            </>
          )}
        </ToolbarMenu>
        <ToolbarMenu icon={SlidersHorizontal} title="Map settings" label="Map">
          {() => <MapSettings gameId={gameId} map={map} act={act} table={table} />}
        </ToolbarMenu>
        <RailButton icon={Grid3x3} label="Snap to grid" pressed={snap} title="Snap to the grid while dragging (hold Alt to flip it for one drag)" onClick={() => setSnap(!snap)} />
        <RailButton icon={asPlayers ? EyeOff : Eye} label="As players" ariaLabel="View as players" pressed={asPlayers} title="Leave out everything hidden, the way players see this map" onClick={() => setAsPlayers(!asPlayers)} />
        <span className="rail-sep" aria-hidden="true" />
        <RailButton icon={Undo2} label="Undo" disabled={!hist.undo.length} title="Undo (Ctrl+Z)" onClick={undo} />
        <RailButton icon={Redo2} label="Redo" disabled={!hist.redo.length} title="Redo (Ctrl+Shift+Z)" onClick={redo} />
      </Rail>

      <div className="me-center">
        {banner}
        <div className="me-title-row">
          <MapName map={map} act={act} />
          {error && <span className="error small">{error}</span>}
          <span className="muted small me-hint">
            {painting ? "Drag across the map to paint stamps. Esc to stop." : fogMode ? drawHint(fogMode) : wallMode === "erase" ? "Click a wall or door to remove it. Esc to stop." : wallMode === "pick" ? "Click a wall or door to make it secret, locked or breakable. Esc to stop." : wallMode ? `Click to start a ${wallMode === "secret" ? "secret door" : wallMode}, click again to end it. Right-click or Esc ends the line.` : tool === "pin" ? "Click the map to drop a pin. Esc to stop." : "Drag to move; drag a corner to resize. Ctrl+scroll zooms."}
          </span>
        </div>
        <div className="me-canvas-box">
          <div
            className="me-canvas-wrap"
            ref={wrapRef}
            onWheel={(e) => {
              if (!e.ctrlKey) return;
              e.preventDefault();
              setZoom((z) => Math.max(0.4, Math.min(2.4, +(z - Math.sign(e.deltaY) * 0.1).toFixed(1))));
            }}
          >
            <div
              {...assetDrop}
              className={"me-canvas" + (tool === "pin" ? " placing" : "") + (drag ? " dragging" : "")}
              style={{ width: px(map.width), height: px(map.height) }}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                if (tool !== "pin") return setSel(null);
                const r = canvasRef.current!.getBoundingClientRect();
                const x = (e.clientX - r.left) / cell;
                const y = (e.clientY - r.top) / cell;
                const pin: Partial<MapItem> = { id: newId(), kind: "pin", x: snap ? Math.floor(x) + 0.5 : snapValue(x, false), y: snap ? Math.floor(y) + 0.5 : snapValue(y, false), name: "Note" };
                if (change({ type: "addMapItem", mapId, item: pin })) {
                  setSel({ type: "item", id: pin.id! });
                  setTool("select");
                  setLayers((l) => ({ ...l, pins: { ...l.pins, show: true } }));
                }
              }}
            >
              {layers.background.show && map.background && shown(map.backgroundHidden) && (
                <img className={"me-bg" + (map.backgroundHidden ? " is-hidden" : "")} src={map.background} alt="" draggable={false} />
              )}
              {layers.assets.show && (
                <div className={"me-layer" + (layers.assets.lock ? " locked" : "")}>
                  {images.map((i) => (
                    <div
                      key={i.id}
                      className={"me-asset" + (i.hidden ? " is-hidden" : "") + (i.locked ? " is-locked" : "") + (i.above ? " is-above" : "") + (selectedItem?.id === i.id ? " selected" : "") + (extra.includes(i.id) ? " also-picked" : "")}
                      style={{ left: px(i.x), top: px(i.y), width: px(i.w!), height: px(i.h!) }}
                      onPointerDown={(e) => {
                        if (tool === "pin") return;
                        if (shiftPick(e, i.id)) return;
                        if (!extra.includes(i.id)) setExtra([]);
                        setSel({ type: "item", id: i.id });
                        if (i.locked) return e.stopPropagation();
                        startDrag(e, { kind: "move", id: i.id, from: { x: i.x, y: i.y, w: i.w!, h: i.h! }, to: { x: i.x, y: i.y, w: i.w!, h: i.h! } });
                      }}
                      title={i.name ?? "Asset"}
                    >
                      <img src={i.url} alt={i.name ?? ""} draggable={false} style={{ rotate: i.rotation ? `${i.rotation}deg` : undefined }} />
                      {i.hidden && <span className="hidden-tag">Hidden</span>}
                      {selectedItem?.id === i.id &&
                        !i.locked &&
                        (["nw", "ne", "sw", "se"] as Corner[]).map((c) => (
                          <span
                            key={c}
                            className={`me-handle ${c}`}
                            onPointerDown={(e) => startDrag(e, { kind: "resize", id: i.id, corner: c, from: { x: i.x, y: i.y, w: i.w!, h: i.h! }, to: { x: i.x, y: i.y, w: i.w!, h: i.h! } })}
                          />
                        ))}
                    </div>
                  ))}
                </div>
              )}
              {!map.hideGrid && <div className="me-gridlines" style={{ backgroundSize: `${cell}px ${cell}px` }} />}
              <ZoneLayer map={map} />
              <ItemVfxLayer map={map} vfx={itemVfx} />
              <LightLayer map={map} tokens={scope.tokens} gm={!asPlayers} />
              <FogLayer map={map} gm={!asPlayers} />
              {!asPlayers && <AreaLayer map={map} />}
              <WallLayer map={map} gm={!asPlayers} picked={pickedWall?.id} />
              {layers.tokens.show && (
                <div className={"me-layer" + (layers.tokens.lock ? " locked" : "")}>
                  {tokens.map((t) => {
                    const at = drag?.kind === "token" && drag.id === t.id ? drag.to : t;
                    return (
                      <button
                        key={t.id}
                        className={`me-token ${t.side}` + (t.hidden ? " is-hidden" : "") + (t.ghost ? " ghost" : "") + (t.locked ? " is-locked" : "") + (selectedToken?.id === t.id ? " selected" : "")}
                        style={{
                          left: px(at.x + 0.08),
                          top: px(at.y + 0.08),
                          width: px(0.84),
                          height: px(0.84),
                          background: t.portrait ? `center / cover no-repeat url("${t.portrait}"), ${t.color}` : t.color,
                        }}
                        title={t.ghost ? `${t.name} arrives here` : t.hidden ? `${t.name} (hidden from players)` : t.name}
                        onPointerDown={(e) => {
                          if (tool === "pin") return;
                          setSel({ type: "token", id: t.id });
                          if (t.locked) return;
                          startDrag(e, { kind: "token", id: t.id, from: { x: t.x, y: t.y }, to: { x: t.x, y: t.y } });
                        }}
                      >
                        <span className="token-name">{t.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {layers.pins.show && (
                <div className={"me-layer" + (layers.pins.lock ? " locked" : "")} style={{ ["--cell" as string]: `${cell}px` }}>
                  {pins.map((p) => (
                    <div
                      key={p.id}
                      className={"me-pin-wrap" + (extra.includes(p.id) ? " also-picked" : "")}
                      style={{ left: px(p.x), top: px(p.y) }}
                      title="Double-click to type its label and note here"
                      onDoubleClick={() => setEditingPin(p.id)}
                      onPointerDown={(e) => {
                        if (tool === "pin") return;
                        if (shiftPick(e, p.id)) return;
                        if (!extra.includes(p.id)) setExtra([]);
                        setSel({ type: "item", id: p.id });
                        if (p.locked) return e.stopPropagation();
                        startDrag(e, { kind: "pin", id: p.id, from: { x: p.x, y: p.y }, to: { x: p.x, y: p.y } });
                      }}
                    >
                      <Pin map={{ ...map, width: 1, height: 1 }} pin={{ ...p, x: 0, y: 0 }} selected={selectedItem?.id === p.id} />
                      {editingPin === p.id && <PinBubble pin={p} onChange={(patch) => updateItem(p.id, patch)} onClose={() => setEditingPin(null)} />}
                    </div>
                  ))}
                </div>
              )}
              {painting && brush.images.length > 0 && (
                <StampDraw
                  map={map}
                  brush={brush}
                  room={MAX_ITEMS - items.length}
                  onPlace={(added) => change({ type: "setMapItems", mapId, items: [...items, ...(added as MapItem[])] })}
                />
              )}
              {fogMode && <FogDraw map={map} mode={fogMode} onDraw={(r) => act(boxAction({ ...map, id: mapId }, fogMode, r))} />}
              {wallMode && (
                <WallDraw
                  map={map}
                  mode={wallMode}
                  snap={snap}
                  onAdd={(w) => act({ type: "addWalls", mapId, walls: [w] })}
                  onAddMany={(walls) => act({ type: "addWalls", mapId, walls })}
                  onRemove={(w) => act({ type: "removeWalls", mapId, wallIds: [w.id] })}
                  onPick={(w) => setPickedWallId(w?.id ?? null)}
                />
              )}
            </div>
          </div>
          <div className="map-overlay-tools">
            <div className="map-zoom-icons" role="toolbar" aria-label="Zoom">
              <button type="button" className="icon" onClick={() => zoomBy(-0.2)} disabled={zoom <= 0.4} aria-label="Zoom out" title="Zoom out (or Ctrl+scroll)">
                <ZoomOut aria-hidden="true" />
              </button>
              <span className="map-zoom-level">{Math.round(zoom * 100)}%</span>
              <button type="button" className="icon" onClick={() => zoomBy(0.2)} disabled={zoom >= 2.4} aria-label="Zoom in" title="Zoom in (or Ctrl+scroll)">
                <ZoomIn aria-hidden="true" />
              </button>
              <button type="button" className="icon" onClick={() => setZoom(fit())} aria-label="Reset view" title="Reset view: fit the whole map">
                <RotateCcw aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <aside className="me-side" aria-label="Selected">
        {selectedItem?.kind === "image" && (
          <AssetInspector
            key={selectedItem.id}
            item={selectedItem}
            onChange={(patch) => updateItem(selectedItem.id, patch)}
            onArrange={(to) => change({ type: "arrangeMapItem", mapId, itemId: selectedItem.id, to })}
            onDuplicate={() => duplicate(selectedItem)}
            onRemove={() => removeItem(selectedItem.id)}
          />
        )}
        {selectedItem?.kind === "pin" && (
          <PinInspector key={selectedItem.id} pin={selectedItem} onChange={(patch) => updateItem(selectedItem.id, patch)} onRemove={() => removeItem(selectedItem.id)} />
        )}
        {picked.length > 1 && <ArrangePanel count={picked.length} copied={copied} onArrange={(how) => change({ type: "setMapItems", mapId, items: arrangeItems(items, picked.map((i) => i.id), how) })} />}
        {selectedItem && <ThingEditor key={`use-${selectedItem.id}`} gameId={gameId} map={map} item={selectedItem} table={table} act={act} onChange={(patch) => updateItem(selectedItem.id, patch)} />}
        {selectedItem && <ItemEffects key={`fx-${selectedItem.id}`} gameId={gameId} item={selectedItem} onChange={(patch) => updateItem(selectedItem.id, patch)} />}
        {pickedWall && <WallProps wall={pickedWall} onChange={(patch) => act({ type: "updateWall", mapId, wallId: pickedWall.id, patch })} onClose={() => setPickedWallId(null)} />}
        {selectedToken && (
          <TokenInspector
            token={selectedToken}
            onHide={(hidden) => act({ type: "setTokenHidden", mapId, tokenId: selectedToken.id, hidden })}
            onRemove={() => act({ type: "removeToken", tokenId: selectedToken.id, mapId }) && setSel(null)}
            onEdit={scope.current && onEditToken ? () => onEditToken(selectedToken.id) : undefined}
            onLight={map?.dark ? (radius) => act({ type: "setTokenLight", mapId, tokenId: selectedToken.id, radius }) : undefined}
          />
        )}
        {!selectedItem && !selectedToken && !pickedWall && (
          <section className="me-section me-empty">
            <h4>Nothing selected</h4>
            <p className="muted small">Click an asset, pin or token on the map to change it here.</p>
            {hiddenCount > 0 && <p className="muted small">{hiddenCount} thing{hiddenCount === 1 ? " is" : "s are"} hidden from players. They show faded.</p>}
          </section>
        )}
        <p className="muted small me-help">
          Drag to move; drag a corner to resize (Shift keeps the shape, Alt flips snapping). Arrows nudge, Delete removes, Ctrl+D duplicates, H hides. Ctrl+scroll zooms.
        </p>
      </aside>
    </div>
  );
}

function UploadButton({ gameId, onUploaded, onError }: { gameId: string; onUploaded: (url: string, name: string) => void; onError: (m: string) => void }) {
  const { busy, pick, editor } = useImageUpload(`games/${gameId}/assets/maps`, "mapImage", (url, file) => onUploaded(url, file.name), onError);
  const label = busy ? "Uploading…" : "Add image";
  return (
    <>
      <label className={"button-like rail-btn" + (busy ? " disabled" : "")} title="Upload an image onto the asset layer">
        <ImagePlus aria-hidden="true" />
        <span className="rail-tip" aria-hidden="true">
          {label}
        </span>
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          aria-label={label}
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            pick(file);
          }}
        />
      </label>
      {editor}
    </>
  );
}

function HiddenSwitch({ hidden, onChange, disabled, title }: { hidden: boolean; onChange: (hidden: boolean) => void; disabled?: boolean; title?: string }) {
  return (
    <label className="toggle-row compact" title={title}>
      <span>
        <strong>Hidden from players</strong>
        <span className="muted small">Only you see it</span>
      </span>
      <input type="checkbox" role="switch" className="switch" aria-label="Hidden from players" checked={hidden} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function AssetInspector({
  item,
  onChange,
  onArrange,
  onDuplicate,
  onRemove,
}: {
  item: MapItem;
  onChange: (patch: Partial<MapItem>) => void;
  onArrange: (to: "front" | "back" | "forward" | "backward") => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const [name, setName] = useState(item.name ?? "");
  return (
    <section className="me-section">
      <h4>Asset</h4>
      <input aria-label="Asset name" placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (item.name ?? "") && onChange({ name })} />
      <div className="me-grid4">
        {(["x", "y", "w", "h"] as const).map((k) => (
          <label key={k} className="inline">
            {k.toUpperCase()} <NumberField label={`Asset ${k}`} step={0.25} value={item[k] ?? 0} onCommit={(n) => onChange({ [k]: n })} />
          </label>
        ))}
      </div>
      <label className="inline">
        Rotate <NumberField label="Rotation in degrees" step={15} value={item.rotation ?? 0} onCommit={(n) => onChange({ rotation: n })} />°
      </label>
      <HiddenSwitch hidden={!!item.hidden} onChange={(hidden) => onChange({ hidden })} />
      <label className="me-check">
        <input type="checkbox" checked={!!item.locked} onChange={(e) => onChange({ locked: e.target.checked })} /> Locked in place
      </label>
      <label className="me-check" title="Roofs, treetops, bridges: drawn over the tokens, and see-through while a token is under it.">
        <input type="checkbox" checked={!!item.above} onChange={(e) => onChange({ above: e.target.checked })} /> Above tokens (roof)
      </label>
      <div className="row wrap">
        <button onClick={() => onArrange("front")} title="Bring to front">To front</button>
        <button onClick={() => onArrange("forward")} title="Bring forward">Forward</button>
        <button onClick={() => onArrange("backward")} title="Send backward">Backward</button>
        <button onClick={() => onArrange("back")} title="Send to back">To back</button>
      </div>
      <div className="row">
        <button onClick={onDuplicate}>Duplicate</button>
        <button className="danger" onClick={onRemove}>
          Delete
        </button>
      </div>
    </section>
  );
}

/** Type a pin's label and note right beside it on the map; saves when you click away or press Enter. */
function PinBubble({ pin, onChange, onClose }: { pin: MapItem; onChange: (patch: Partial<MapItem>) => void; onClose: () => void }) {
  const [name, setName] = useState(pin.name ?? "");
  const [note, setNote] = useState(pin.note ?? "");
  const save = () => {
    const patch: Partial<MapItem> = {};
    if (name !== (pin.name ?? "")) patch.name = name;
    if (note !== (pin.note ?? "")) patch.note = note;
    if (Object.keys(patch).length) onChange(patch);
    onClose();
  };
  return (
    <div
      className="me-pin-bubble"
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && save()}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") save();
      }}
    >
      <input autoFocus aria-label="Pin label" placeholder="Label" value={name} onChange={(e) => setName(e.target.value)} />
      <textarea aria-label="Pin note" placeholder="Note (players can read it by tapping the pin, unless it's hidden)" value={note} onChange={(e) => setNote(e.target.value)} />
    </div>
  );
}

function PinInspector({ pin, onChange, onRemove }: { pin: MapItem; onChange: (patch: Partial<MapItem>) => void; onRemove: () => void }) {
  const [name, setName] = useState(pin.name ?? "");
  const [note, setNote] = useState(pin.note ?? "");
  // Follow edits made on the map itself (or undone).
  useEffect(() => setName(pin.name ?? ""), [pin.name]);
  useEffect(() => setNote(pin.note ?? ""), [pin.note]);
  return (
    <section className="me-section">
      <h4>Pin</h4>
      <input aria-label="Pin label" placeholder="Label" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== (pin.name ?? "") && onChange({ name })} />
      <textarea aria-label="Pin note" placeholder="Note (players can read it by tapping the pin, unless it's hidden)" value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (pin.note ?? "") && onChange({ note })} />
      <div className="row pin-colors" role="radiogroup" aria-label="Pin color">
        {PIN_COLORS.map((c) => (
          <button
            key={c}
            role="radio"
            aria-checked={(pin.color ?? PIN_COLORS[0]) === c}
            aria-label={c}
            className={"swatch-button" + ((pin.color ?? PIN_COLORS[0]) === c ? " on" : "")}
            style={{ background: c }}
            onClick={() => onChange({ color: c })}
          />
        ))}
      </div>
      <HiddenSwitch hidden={!!pin.hidden} onChange={(hidden) => onChange({ hidden })} />
      <label className="me-check">
        <input type="checkbox" checked={!!pin.locked} onChange={(e) => onChange({ locked: e.target.checked })} /> Locked in place
      </label>
      <button className="danger" onClick={onRemove}>
        Delete pin
      </button>
    </section>
  );
}

function TokenInspector({ token, onHide, onRemove, onEdit, onLight }: { token: EditorToken; onHide: (h: boolean) => void; onRemove: () => void; onEdit?: () => void; onLight?: (radius: number) => void }) {
  if (token.ghost) {
    return (
      <section className="me-section">
        <h4>{token.name}</h4>
        <p className="muted small">The players aren't on this map yet. Drag {token.name} to where they'll arrive when you move the players here.</p>
      </section>
    );
  }
  const player = !!token.ownerId;
  return (
    <section className="me-section">
      <h4>
        <span className="swatch" style={{ background: token.color }} /> {token.name} <span className="muted small">({token.side})</span>
      </h4>
      <HiddenSwitch
        hidden={!!token.hidden}
        onChange={onHide}
        disabled={player}
        title={player ? "Players' characters are always shown to them" : "Hidden tokens appear when they join combat"}
      />
      {!player && <p className="muted small">A hidden token is revealed when it joins combat.</p>}
      {onLight && (
        <label className="inline small" title="A torch or lantern it carries: on a dark map, players see what it lights (Lighting in Game settings)">
          Carries a light
          <input type="number" min={0} max={MAX_LIGHT_RADIUS} aria-label={`${token.name}'s light, tiles`} value={token.lightRadius ?? 0} onChange={(e) => onLight(Number(e.target.value) || 0)} />
          tiles
        </label>
      )}
      <div className="row">
        {onEdit && <button onClick={onEdit}>Stats and notes</button>}
        {!player && (
          <button className="danger" onClick={onRemove}>
            Remove token
          </button>
        )}
      </div>
    </section>
  );
}

/** The map's name as the editor's title: type over it to rename the map. */
function MapName({ map, act }: { map: MapInfo & { id: string }; act: Act }) {
  const [name, setName] = useState(map.name);
  useEffect(() => setName(map.name), [map.name]);
  const commit = () => (name.trim() && name !== map.name ? act({ type: "updateMap", mapId: map.id, name }) : setName(map.name));
  return <input className="me-map-name" aria-label="Map name" title="Rename this map" value={name} onChange={(e) => setName(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />;
}

/** Size in tiles, background, and grid lines. */
function MapSettings({ gameId, map, act, table }: { gameId: string; map: MapInfo & { id: string }; act: Act; table: TableState }) {
  const [remaking, setRemaking] = useState(false);
  return (
    <section className="me-section">
      <h4>Map</h4>
      {map.dungeon && (
        <>
          <button onClick={() => setRemaking(true)} title="Open the generator on how this map was made: roll again, change the look, keep rooms you like">
            <Castle aria-hidden="true" /> Remake this dungeon…
          </button>
          {remaking && <DungeonDialog gameId={gameId} table={table} act={act} remake={map} onClose={() => setRemaking(false)} onCreated={() => setRemaking(false)} />}
        </>
      )}
      <div className="row map-size">
        <label className="inline">
          Width <NumberField label="Width in tiles" value={map.width} onCommit={(n) => act({ type: "updateMap", mapId: map.id, width: n })} />
        </label>
        <label className="inline">
          Height <NumberField label="Height in tiles" value={map.height} onCommit={(n) => act({ type: "updateMap", mapId: map.id, height: n })} />
        </label>
        <span className="muted small">
          tiles ({MAP_MIN}–{MAP_MAX})
        </span>
      </div>
      <ImageUpload folder={`games/${gameId}/assets/maps`} kind="mapBackground" label="Background" value={map.background} onChange={(url) => act({ type: "updateMap", mapId: map.id, background: url ?? null })} />
      {map.background && <HiddenSwitch hidden={!!map.backgroundHidden} onChange={(backgroundHidden) => act({ type: "updateMap", mapId: map.id, backgroundHidden })} />}
      <label className="me-check">
        <input type="checkbox" checked={!map.hideGrid} onChange={(e) => act({ type: "updateMap", mapId: map.id, hideGrid: !e.target.checked })} /> Show grid lines
      </label>
      <VfxPick
        gameId={gameId}
        label="Weather"
        value={map.weather}
        onChange={(weather) => act({ type: "updateMap", mapId: map.id, weather: weather ?? null })}
        filter={(d) => d.layers.some((l) => l.type === "weather")}
        hint="A VFX with Weather layers (rain, snow, ash, embers, fog) over the whole map."
      />
      <label className="me-check" title="With the Game setting Lighting on, players see only what a light reaches and the tiles around their characters">
        <input type="checkbox" checked={!!map.dark} onChange={(e) => act({ type: "setMapLight", mapId: map.id, dark: e.target.checked })} /> Dark (needs Lighting in Game settings)
      </label>
      {map.dark && <p className="muted small">Give pins, assets and characters a light under Effects, or when you pick a character.</p>}
      <MapExportButtons map={map} />
      {map.explored && (
        <ConfirmButton onConfirm={() => act({ type: "setMapLight", mapId: map.id, forget: true })} confirmLabel="Sure?" confirmHint="Players stop seeing the parts of this map they explored until they see them again" title="Forget what the party has explored on this map">
          Forget explored areas
        </ConfirmButton>
      )}
    </section>
  );
}

const CLIPBOARD_KEY = "solp.mapClipboard";

/** Several assets and pins picked: line them up or spread them out. */
function ArrangePanel({ count, copied, onArrange }: { count: number; copied: number; onArrange: (how: AlignHow) => void }) {
  const buttons: { how: AlignHow; icon: typeof AlignStartVertical; label: string }[] = [
    { how: "left", icon: AlignStartVertical, label: "Line up left edges" },
    { how: "centre", icon: AlignCenterVertical, label: "Line up middles, across" },
    { how: "right", icon: AlignEndVertical, label: "Line up right edges" },
    { how: "top", icon: AlignStartHorizontal, label: "Line up top edges" },
    { how: "middle", icon: AlignCenterHorizontal, label: "Line up middles, up and down" },
    { how: "bottom", icon: AlignEndHorizontal, label: "Line up bottom edges" },
    { how: "spreadX", icon: AlignHorizontalSpaceAround, label: "Spread out evenly, across" },
    { how: "spreadY", icon: AlignVerticalSpaceAround, label: "Spread out evenly, up and down" },
  ];
  return (
    <section className="me-section arrange-panel">
      <h4>{count} picked</h4>
      <div className="row wrap" role="toolbar" aria-label="Line up">
        {buttons.map(({ how, icon: Icon, label }) => (
          <button key={how} className="icon" title={label} aria-label={label} onClick={() => onArrange(how)}>
            <Icon aria-hidden="true" />
          </button>
        ))}
      </div>
      <p className="muted small">Shift+click adds or takes one out. Ctrl+C copies them{copied ? ` (${copied} copied)` : ""}; Ctrl+V pastes on this map or another. Delete removes them all.</p>
    </section>
  );
}

/** Take the map out of SoLP: a .uvtt file for other tables, or printed (or saved as a PDF). */
function MapExportButtons({ map }: { map: MapInfo }) {
  const [note, setNote] = useState("");
  const [players, setPlayers] = useState(true);
  return (
    <div className="map-export">
      <div className="row wrap">
        <button title="A Universal VTT file with the map's walls and doors (and its picture when it can be read), for Foundry, Owlbear Rodeo and other tables" onClick={() => downloadUvtt(map).then((all) => setNote(all ? "" : "Saved the walls and doors; the picture couldn't be read from here, so add it in the other table."))}>
          <Download aria-hidden="true" /> Export .uvtt
        </button>
        <button title="Opens the map on a page of its own to print, or to save as a PDF from the print dialog" onClick={() => printMap(map, { players, grid: !map.hideGrid }) || setNote("Allow pop-ups for this site to print the map.")}>
          <Printer aria-hidden="true" /> Print or save as PDF
        </button>
      </div>
      <label className="me-check small">
        <input type="checkbox" checked={players} onChange={(e) => setPlayers(e.target.checked)} /> Print only what players see
      </label>
      {note && <p className="muted small">{note}</p>}
    </div>
  );
}

/** Put the GM's characters on this map, shown or hidden. */
function PlaceCharacters({ gameId, map, act }: { gameId: string; map: MapInfo & { id: string }; act: Act }) {
  const formulas = useStatFormulas(gameId);
  const templates = useCollection<NpcTemplate>(`games/${gameId}/enemies`);
  const [hidden, setHidden] = useState(false);
  const list = Object.entries(templates ?? {})
    .map(([tid, raw]) => [tid, normalizeNpc(raw)] as const)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const y = Math.floor(map.height / 2);
  return (
    <section className="me-section">
      <h4>Add tokens</h4>
      <label className="me-check">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Place hidden
      </label>
      {templates && list.length === 0 && <p className="muted small">No characters yet. Make some in the Character editor.</p>}
      <ul className="plain me-place">
        {list.map(([tid, t]) => (
          <li key={tid}>
            <span>
              <span className="swatch" style={{ background: t.color }} /> {t.name || "Unnamed"}
            </span>
            <button
              onClick={() =>
                act({ type: "spawnEnemy", templateId: tid, template: npcSpawnData(t, formulas), x: t.side === "enemy" ? map.width - 3 : 2, y, mapId: map.id, hidden })
              }
            >
              Place
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
