import { Castle, ChevronLeft, ChevronRight, Dices, Lock, Plus, X } from "lucide-react";
import { RangeInput } from "../RangeInput.tsx";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cleanDungeonOptions, DEFAULT_DUNGEON, DUNGEON_LAYOUTS, dungeonDoors, dungeonTilePixels, furthestRoom, generateDungeon, secretDoorFlags, type Dungeon, MAX_KEPT_ROOMS, PROP_PLACES, type DungeonLayout, type DungeonOptions, type PropPlace, type Room } from "../../../shared/dungeon.ts";
import { dungeonContents, dungeonKey, encounterInRoom, roomThemes, MAX_FLOORS, MAX_THEMES, MAX_TRAPS, type DungeonRecipe, type RecipeProp, type RoomTheme } from "../../../shared/dungeonStock.ts";
import type { Encounter } from "../../../shared/encounters.ts";
import { PICTURE_SIZES, type PictureSize } from "../../../shared/dungeonRecipe.ts";
import { cleanPresets, mapPresets, presetCode, PRESET_NAME_MAX, readPresetCode, savePreset, type DungeonPreset } from "../../../shared/dungeonPresets.ts";
import { STARTER_PACK, starterUrl } from "../../../shared/starterPack.ts";
import { MAX_MAP_AREAS } from "../../../shared/mapZones.ts";
import { newId } from "../../../shared/engine.ts";
import { newEntry, type LibraryEntry } from "../../../shared/library.ts";
import { libraryEntries, type MapAsset } from "../../../shared/mapAssets.ts";
import { MAP_MAX, MAX_ITEMS } from "../../../shared/maps.ts";
import { MAX_WALLS } from "../../../shared/walls.ts";
import type { Wall } from "../../../shared/walls.ts";
import type { MapInfo, MapItem, TableAction, TableState } from "../../../shared/types.ts";
import { doc, setDoc } from "firebase/firestore";
import { useCollection } from "../../api.ts";
import { auth, db, friendlyError } from "../../firebase.ts";
import { IMAGE_ACCEPT, uploadImage } from "../ImageUpload.tsx";
import { libraryLookup } from "../library/RollTableParts.tsx";
import { useDialogFocus } from "../useDialogFocus.ts";
import { canvasFile, DUNGEON_STYLES, type DungeonStyle, loadLocalImage, paintDungeon, type PaintOptions } from "./dungeonPaint.ts";

type Act = (a: TableAction) => boolean;

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** The "Generate a dungeon" button in the Maps menu; the dialog lives outside the menu, so it stays open when the menu closes. */
export function DungeonButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button className="dungeon-open" onClick={onOpen} title="Make a quick map of rooms and corridors, for a random encounter">
      <Castle aria-hidden="true" /> Generate a dungeon…
    </button>
  );
}

/** The tile of the preview under a click. */
function tileOf(canvas: HTMLCanvasElement, e: React.MouseEvent, width: number, height: number) {
  const b = canvas.getBoundingClientRect();
  return { x: Math.floor(((e.clientX - b.left) / b.width) * width), y: Math.floor(((e.clientY - b.top) / b.height) * height) };
}

/** What the stocking part of the dialog reads from the Campaign library: random tables and encounters. Loaded only once opened. */
function useStockLibrary(gameId: string, open: boolean) {
  const entries = useCollection<LibraryEntry>(open ? `games/${gameId}/library` : null);
  const tables = Object.entries(entries ?? {}).filter(([, e]) => e.kind === "table").sort((a, b) => a[1].name.localeCompare(b[1].name));
  const encounters = Object.entries(entries ?? {}).filter(([, e]) => e.kind === "encounter" && e.encounter?.groups.length).sort((a, b) => a[1].name.localeCompare(b[1].name));
  return { entries, tables, encounters };
}

/**
 * The generator. With `remake`, it opens on that map's recipe and remakes the map in place: a new
 * picture, walls and generated assets and pins; everything the GM added by hand stays.
 */
export function DungeonDialog({ gameId, table, act, onClose, onCreated, remake }: { gameId: string; table: TableState; act: Act; onClose: () => void; onCreated: (mapId: string) => void; remake?: MapInfo & { id: string } }) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);
  const preview = useRef<HTMLCanvasElement>(null);
  const from = remake?.dungeon;
  const [opts, setOpts] = useState<DungeonOptions>(() => (from ? from.options : { ...DEFAULT_DUNGEON, seed: newSeed() }));
  const [style, setStyle] = useState<DungeonStyle>(() => (DUNGEON_STYLES.some((s) => s.key === from?.style) ? (from!.style as DungeonStyle) : "stone"));
  const [floorImages, setFloorImages] = useState<HTMLImageElement[]>([]);
  const [detail, setDetail] = useState(from?.detail ?? 0.4);
  const [size, setSize] = useState<PictureSize>(from?.size ?? "large");
  const [rockImage, setRockImage] = useState<HTMLImageElement>();
  const [name, setName] = useState(remake?.name ?? "Dungeon");
  const [props, setProps] = useState<RecipeProp[]>(from?.props ?? []);
  const [perRoom, setPerRoom] = useState(from?.perRoom ?? 2);
  const [themes, setThemes] = useState<RoomTheme[]>(from?.themes ?? []);
  const [secretDoors, setSecretDoors] = useState(from?.secretDoors ?? 0);
  const [traps, setTraps] = useState(from?.traps ?? 0);
  const [entrance, setEntrance] = useState(from?.entrance ?? false);
  const [floors, setFloors] = useState(1);
  /** Which floor the preview shows (1 = top). */
  const [shown, setShown] = useState(1);
  /** Floors below the first that were rolled on their own (or held while the first was rolled again). */
  const [floorRolls, setFloorRolls] = useState<Record<number, { seed: number; keep?: Room[] }>>({});
  /** Rooms clicked to keep, per floor: they take effect at the next roll of that floor. */
  const [locked, setLocked] = useState<Record<number, Room[]>>(() => ({ 1: from?.options.keep ?? [] }));
  const [encounterId, setEncounterId] = useState("");
  const [makeKey, setMakeKey] = useState(false);
  const [stocking, setStocking] = useState(!!from?.themes?.length);
  const [fog, setFog] = useState(true);
  const [numbers, setNumbers] = useState(true);
  const [walls, setWalls] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = useCollection<MapAsset>(`games/${gameId}/mapAssets`);
  const maps = [table.map, ...Object.values(table.maps ?? {})];
  // Starter props placed on a map show up as used assets too; they're listed once, with the pack.
  const entries = libraryEntries(saved, maps).filter((e) => !STARTER_PACK.some((p) => e.url === starterUrl(location.origin, p.file)));
  const library = useStockLibrary(gameId, stocking || !!encounterId);
  const lookup = libraryLookup(library.entries);
  /** A floor's own options: the first floor's are the dialog's; each floor below has its own roll. */
  const floorOptions = (floor: number): DungeonOptions =>
    floor === 1 ? opts : { ...opts, seed: floorRolls[floor]?.seed ?? derivedSeed(opts.seed, floor), keep: floorRolls[floor]?.keep };
  const shownOpts = floorOptions(shown);
  const dungeon = generateDungeon(shownOpts);
  const kept = locked[shown] ?? [];
  const sameRoom = (a: Room, b: Room) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
  /** Rolls the shown floor again, keeping the rooms clicked on it. Other floors stay as they are. */
  const rollAgain = () => {
    const keep = kept.length ? kept : undefined;
    if (shown === 1) {
      // Floors below were made from the first floor's seed: hold them before it changes.
      const held = { ...floorRolls };
      for (let f = 2; f <= MAX_FLOORS; f++) held[f] ??= { seed: derivedSeed(opts.seed, f) };
      setFloorRolls(held);
      set({ seed: newSeed(), keep: keep ?? [] });
    } else setFloorRolls({ ...floorRolls, [shown]: { seed: newSeed(), ...(keep ? { keep } : {}) } });
  };
  const recipe = (floor?: number): DungeonRecipe => ({
    options: opts,
    style,
    ...(props.length ? { props, perRoom } : {}),
    ...(themes.length ? { themes } : {}),
    ...(secretDoors ? { secretDoors } : {}),
    ...(traps ? { traps } : {}),
    ...(entrance ? { entrance: true } : {}),
    ...(floor && floors > 1 ? { floor, floors } : {}),
    ...(detail ? { detail } : {}),
    ...(size !== "large" ? { size } : {}),
  });
  const encounterFor = (floor: number) => (encounterId && floor === floors ? library.entries?.[encounterId] : undefined);
  /** What dungeonContents needs for a floor: its stairs, room pins and the encounter's room. */
  const contentOptions = (floor: number, makeId: () => string, d: Dungeon) => {
    const encounter = encounterFor(floor);
    return {
      newId: makeId,
      lookup,
      numbers,
      walls,
      ...(floor > 1 ? { stairsUp: `Up to ${name || "Dungeon"}, floor ${floor - 1}` } : {}),
      ...(floor < floors ? { stairsDown: `Down to ${name || "Dungeon"}, floor ${floor + 1}` } : {}),
      ...(encounter ? { encounter: { name: encounter.name, room: furthestRoom(d) } } : {}),
    };
  };
  // The props, pins and stairs the shown floor gets, drawn on the preview.
  let previewId = 0;
  const shownContents = dungeonContents(dungeon, { ...recipe(shown), options: shownOpts }, shownOpts.seed, contentOptions(shown, () => `p${previewId++}`, dungeon));
  const propImages = useImages(props.map((p) => p.url));
  /** How a floor is painted: its look, doors (secret ones as wall), each room's floor and the detail. */
  const paintWith = (d: Dungeon, seed: number, tile?: number): PaintOptions => {
    const doors = walls ? dungeonDoors(d) : [];
    const secret = secretDoorFlags(doors, secretDoors, seed);
    const looks = roomThemes(d.rooms.length, themes, seed).map((i) => (i === undefined ? undefined : (themes[i]?.floor as DungeonStyle | undefined)));
    return { style, floorImages, rockImage, tile, detail, doors: doors.map((w, i) => ({ ...w, secret: secret[i] })), roomLooks: entrance ? [undefined, ...looks.slice(1)] : looks };
  };

  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    const tile = Math.max(6, Math.floor(560 / Math.max(dungeon.width, dungeon.height)));
    paintDungeon(c, dungeon, paintWith(dungeon, shownOpts.seed, tile));
    drawContents(c.getContext("2d")!, shownContents.items, tile, propImages);
    // Kept rooms are outlined, so the GM sees what a re-roll won't touch.
    const g = c.getContext("2d")!;
    g.strokeStyle = "#e0b04f";
    g.lineWidth = 2;
    g.setLineDash([6, 4]);
    for (const r of kept) g.strokeRect(r.x * tile + 1, r.y * tile + 1, r.w * tile - 2, r.h * tile - 2);
    g.setLineDash([]);
  }, [opts, shown, floorRolls, locked, style, floorImages, rockImage, detail, themes, walls, secretDoors, entrance, props, perRoom, numbers, traps, floors, encounterId, propImages, library.entries]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  /** Loads a preset's settings into the generator (the picture's own images aren't part of it). */
  const applyPreset = (p: DungeonPreset) => {
    const r = p.recipe;
    setOpts(cleanDungeonOptions(r.options));
    setStyle(DUNGEON_STYLES.some((s) => s.key === r.style) ? (r.style as DungeonStyle) : "stone");
    setDetail(r.detail ?? 0);
    setSize(r.size ?? "large");
    setProps(r.props ?? []);
    setPerRoom(r.perRoom ?? 2);
    setThemes(r.themes ?? []);
    setStocking(!!r.themes?.length);
    setSecretDoors(r.secretDoors ?? 0);
    setTraps(r.traps ?? 0);
    setEntrance(!!r.entrance);
    if (!remake) setFloors(r.floors ?? 1);
    if (name === "Dungeon" || !name) setName(p.name);
  };
  const set = (patch: Partial<DungeonOptions>) => setOpts(cleanDungeonOptions({ ...opts, ...patch }));
  const pickLocal = (file: File | undefined, to: (img: HTMLImageElement) => void) => {
    if (!file) return;
    loadLocalImage(file).then(to, (e) => setError(friendlyError(e)));
  };
  /** Clicking a room on the preview keeps it (or lets it go) for the next roll. */
  const toggleKeep = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (opts.layout === "cave") return;
    const t = tileOf(e.currentTarget, e, dungeon.width, dungeon.height);
    const at = (r: Room) => t.x >= r.x && t.y >= r.y && t.x < r.x + r.w && t.y < r.y + r.h;
    // Only marks the room: the map changes when Roll again is pressed.
    const already = kept.find(at);
    if (already) return setLocked({ ...locked, [shown]: kept.filter((r) => r !== already) });
    const room = dungeon.rooms.find(at);
    if (room && kept.length < MAX_KEPT_ROOMS && !kept.some((k) => sameRoom(k, room))) setLocked({ ...locked, [shown]: [...kept, { ...room }] });
  };

  /** Makes one floor's picture, and the map (or remakes `remake`). Returns the map id. */
  const makeFloor = async (floor: number, folder: string | undefined, mapIds: string[]): Promise<{ id: string; d: ReturnType<typeof generateDungeon> }> => {
    // Each floor is the one its preview shows.
    const fo = floorOptions(floor);
    const d = generateDungeon(fo);
    const canvas = document.createElement("canvas");
    paintDungeon(canvas, d, paintWith(d, fo.seed, dungeonTilePixels(d, PICTURE_SIZES[size])));
    const floorName = floors > 1 ? `${name || "Dungeon"}, floor ${floor}` : name || "Dungeon";
    const url = await uploadImage(`games/${gameId}/assets/maps`, await canvasFile(canvas, floorName), "mapBackground");
    const r = { ...recipe(floor), options: fo };
    const id = remake?.id ?? mapIds[floor - 1];
    if (remake) {
      if (!act({ type: "updateMap", mapId: id, name: floorName, width: d.width, height: d.height, background: url, dungeon: r })) throw new Error("The map couldn't be changed.");
    } else if (!act({ type: "createMap", id, name: floorName, width: d.width, height: d.height, background: url, dungeon: r, ...(folder ? { folder } : {}) })) throw new Error("The map couldn't be made.");
    const encounter = encounterFor(floor);
    const content = dungeonContents(d, r, fo.seed, contentOptions(floor, newId, d));
    // Remaking keeps what the GM added by hand.
    const handMade = remake ? (remake.items ?? []).filter((i) => !i.gen) : [];
    const items = [...handMade, ...content.items].slice(0, MAX_ITEMS);
    if (items.length || remake) act({ type: "setMapItems", mapId: id, items: items as MapItem[] });
    if (remake || content.walls.length) act({ type: "setWalls", mapId: id, walls: content.walls.slice(0, MAX_WALLS).map((w) => ({ ...w, id: newId() })) as Wall[] });
    // Each room is an area, to reveal in one click from the Fog menu.
    const areas = [
      ...(remake?.areas ?? []).filter((x) => !x.gen),
      ...d.rooms.map((r, i) => ({ id: newId(), name: content.stock[i]?.label ?? `Room ${i + 1}`, x: r.x, y: r.y, w: r.w, h: r.h, gen: true })),
    ].slice(0, MAX_MAP_AREAS);
    if (areas.length || remake?.areas) act({ type: "setAreas", mapId: id, areas });
    if (fog) {
      act({ type: "fogAll", mapId: id, hidden: true });
      if (content.reveal) act({ type: "drawFog", mapId: id, ...content.reveal, reveal: true });
    }
    // The party arrives in the entrance, when this map isn't the one they're on.
    if (content.arrivals.length && id !== table.map.id) {
      Object.values(table.tokens)
        .filter((t) => t.side === "player")
        .forEach((t, i) => content.arrivals[i] && act({ type: "placeToken", mapId: id, tokenId: t.id, ...content.arrivals[i] }));
    }
    const by = auth.currentUser?.uid;
    const now = Date.now();
    if (encounter?.encounter && d.rooms.length) {
      // A copy of the encounter, standing in the furthest room, ready to place from the library.
      const copy: Encounter = encounterInRoom(encounter.encounter, id, d, d.rooms[furthestRoom(d)]);
      await setDoc(doc(db, "games", gameId, "library", newId()), newEntry("encounter", { name: `${encounter.name} (${floorName})`, encounter: copy, now, by }));
    }
    if (makeKey) {
      const body = dungeonKey(floorName, content.stock, { traps: content.traps, secretDoors: content.secretDoors, ...(encounter ? { encounter: { name: encounter.name, room: furthestRoom(d) } } : {}) });
      await setDoc(doc(db, "games", gameId, "library", newId()), newEntry("doc", { name: `${floorName}: key`, body, now, by }));
    }
    return { id, d };
  };

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const mapIds = Array.from({ length: remake ? 1 : floors }, () => newId());
      let folder: string | undefined;
      if (!remake && floors > 1) {
        folder = newId();
        act({ type: "createMapFolder", id: folder, name: name || "Dungeon" });
      }
      const first = await makeFloor(1, folder, mapIds);
      for (let f = 2; f <= (remake ? 1 : floors); f++) await makeFloor(f, folder, mapIds);
      onCreated(first.id);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const numField = (key: "width" | "height" | "rooms" | "minRoom" | "maxRoom", label: string, min: number, max: number) => (
    <label className="inline">
      {label}
      <DraftNumber min={min} max={max} value={opts[key]} label={label} onChange={(n) => set({ [key]: n })} />
    </label>
  );
  const slider = (label: string, value: number, onChange: (n: number) => void, hint?: string) => (
    <label className="stamp-field" title={hint}>
      <span>
        {label} <span className="muted small">{Math.round(value * 100)}%</span>
      </span>
      <RangeInput min={0} max={1} step={0.05} value={value} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
  const layout = opts.layout ?? "rooms";

  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label={remake ? "Remake this dungeon" : "Generate a dungeon"}>
      <div className="overlay-box wide dungeon-dialog" ref={box}>
        <div className="overlay-head">
          <h2>{remake ? "Remake this dungeon" : "Generate a dungeon"}</h2>
          <button className="icon" aria-label="Close" onClick={onClose} disabled={busy}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body dungeon-body">
          <div className="dungeon-preview">
            {floors > 1 && !remake && (
              <div className="row dungeon-floor-nav" role="group" aria-label="Which floor the preview shows">
                <button className="icon" aria-label="Floor above" disabled={shown <= 1} onClick={() => setShown(shown - 1)}>
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span aria-live="polite">
                  Floor {shown} of {floors}
                </span>
                <button className="icon" aria-label="Floor below" disabled={shown >= floors} onClick={() => setShown(shown + 1)}>
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>
            )}
            <canvas
              ref={preview}
              onClick={toggleKeep}
              className={layout !== "cave" ? "keepable" : ""}
              data-rooms={dungeon.rooms.map((r) => `${r.x},${r.y},${r.w},${r.h}`).join(" ")}
              aria-label={`Preview: ${dungeon.rooms.length} rooms on a ${dungeon.width}×${dungeon.height} map${kept.length ? `, ${kept.length} kept` : ""}`}
            />
            <div className="row wrap">
              <button onClick={rollAgain} disabled={busy}>
                <Dices aria-hidden="true" /> {floors > 1 && !remake ? `Roll floor ${shown} again` : "Roll again"}
              </button>
              {kept.length > 0 && (
                <button className="link" onClick={() => setLocked({ ...locked, [shown]: [] })}>
                  Let go of {kept.length} kept room{kept.length === 1 ? "" : "s"}
                </button>
              )}
            </div>
            {layout !== "cave" && (
              <p className="muted small">
                <Lock aria-hidden="true" className="inline-icon" /> Click a room to keep it when you roll again; the rest grows around it.
              </p>
            )}
            {layout === "rooms" && dungeon.rooms.length < opts.rooms && (
              <p className="muted small">
                {dungeon.rooms.length} of {opts.rooms} rooms fit. Make the map bigger or the rooms smaller for more.
              </p>
            )}
          </div>
          <div className="dungeon-fields">
            <PresetBar maps={maps} current={recipe} name={name} onApply={applyPreset} />
            <input aria-label="Map name" placeholder="Map name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <label className="inline">
              Layout
              <select value={layout} onChange={(e) => {
                  set({ layout: e.target.value === "rooms" ? undefined : (e.target.value as DungeonLayout), keep: [], smooth: e.target.value === "cave" || undefined });
                  // Kept rooms belong to the old layout.
                  setLocked({});
                  setFloorRolls(Object.fromEntries(Object.entries(floorRolls).map(([f, r]) => [f, { seed: r.seed }])));
                }}>
                {DUNGEON_LAYOUTS.map((l) => (
                  <option key={l.key} value={l.key} title={l.hint}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="row wrap">
              {numField("width", "Width", 8, MAP_MAX)}
              {numField("height", "Height", 8, MAP_MAX)}
              {layout !== "building" && numField("rooms", layout === "cave" ? "Chambers" : "Rooms", 1, 30)}
            </div>
            {layout !== "cave" && (
              <div className="row wrap">
                {numField("minRoom", "Room size from", 2, 12)}
                {numField("maxRoom", "to", 2, 16)}
                {layout === "rooms" && (
                  <label className="inline">
                    Corridors
                    <select value={opts.corridor} onChange={(e) => set({ corridor: Number(e.target.value) as 1 | 2 })}>
                      <option value={1}>1 tile wide</option>
                      <option value={2}>2 tiles wide</option>
                    </select>
                  </label>
                )}
              </div>
            )}
            {layout === "cave" && (
              <label className="me-check">
                <input type="checkbox" checked={!!opts.smooth} onChange={(e) => set({ smooth: e.target.checked || undefined })} /> Smooth cave walls (slanted, not in steps)
              </label>
            )}
            {layout !== "cave" && slider(layout === "building" ? "Extra doors" : "Loops", opts.loops, (loops) => set({ loops }))}
            {layout === "rooms" && (
              <>
                {slider("Winding corridors", opts.winding ?? 0, (winding) => set({ winding }), "How much corridors wander instead of turning once")}
                {slider("Dead ends", opts.deadEnds ?? 0, (deadEnds) => set({ deadEnds }), "Corridors that lead nowhere")}
                <label className="me-check">
                  <input type="checkbox" checked={!!opts.shapes} onChange={(e) => set({ shapes: e.target.checked || undefined })} /> Round and cross-shaped rooms too
                </label>
              </>
            )}
            <label className="inline">
              Look
              <select value={style} onChange={(e) => setStyle(e.target.value as DungeonStyle)}>
                {DUNGEON_STYLES.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="row wrap">
              <LocalPicture
                label={floorImages.length ? `Floor pictures (${floorImages.length})` : "Floor pictures"}
                set={floorImages.length > 0}
                multiple
                onPick={(files) => files.slice(0, 4 - floorImages.length).forEach((f) => pickLocal(f, (img) => setFloorImages((list) => [...list, img].slice(0, 4))))}
                onClear={() => setFloorImages([])}
              />
              <LocalPicture label="Rock picture" set={!!rockImage} onPick={(files) => pickLocal(files[0], setRockImage)} onClear={() => setRockImage(undefined)} />
            </div>
            <p className="muted small">Your own pictures are tiled one per square in place of the look's floor or rock. Pick up to 4 floor pictures to mix them.</p>
            {slider("Detail", detail, setDetail, "Rubble along the walls, stains, moss and cobwebs in corners")}
            <label className="inline">
              Picture size
              <select value={size} onChange={(e) => setSize(e.target.value as PictureSize)}>
                <option value="small">Small (quicker, about a quarter of the storage)</option>
                <option value="medium">Medium</option>
                <option value="large">Large (sharpest)</option>
              </select>
            </label>
            <fieldset className="dungeon-props">
              <legend>Props: the starter pack, then your asset library</legend>
              <ul className="plain stamp-grid">
                {[...STARTER_PACK.map((p) => ({ id: `starter-${p.file}`, url: starterUrl(location.origin, p.file), name: p.name, place: p.place })), ...entries.map((e) => ({ ...e, place: "any" as PropPlace }))].map((e) => {
                  const on = props.some((p) => p.url === e.url);
                  return (
                    <li key={e.id}>
                      <button
                        className={"me-library-thumb" + (on ? " on" : "")}
                        aria-pressed={on}
                        title={e.name}
                        aria-label={`Scatter ${e.name} in the rooms`}
                        onClick={() => setProps(on ? props.filter((p) => p.url !== e.url) : [...props, { url: e.url, name: e.name, place: e.place }].slice(0, 8))}
                      >
                        <img src={e.url} alt="" draggable={false} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {props.length > 0 && (
                <>
                  <ul className="plain dungeon-prop-places">
                    {props.map((p, i) => (
                      <li key={p.url}>
                        <img src={p.url} alt="" />
                        <span>{p.name}</span>
                        <select aria-label={`Where ${p.name} goes`} value={p.place} onChange={(e) => setProps(props.map((x, j) => (j === i ? { ...x, place: e.target.value as PropPlace } : x)))}>
                          {PROP_PLACES.map((k) => (
                            <option key={k.key} value={k.key}>
                              {k.label}
                            </option>
                          ))}
                        </select>
                      </li>
                    ))}
                  </ul>
                  <label className="inline">
                    Up to <input type="number" min={1} max={8} value={perRoom} aria-label="Props per room" onChange={(e) => setPerRoom(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} /> per room
                  </label>
                  <p className="muted small">Against a wall, a prop is turned to face into the room (its picture's bottom edge is its front).</p>
                </>
              )}
            </fieldset>
            <details className="dungeon-stock" open={stocking} onToggle={(e) => setStocking((e.target as HTMLDetailsElement).open)}>
              <summary>Stock the rooms</summary>
              <p className="muted small">Name kinds of room, each with a random table from your Campaign library rolled for what's in it and the props it gets. Loot a roll turns up becomes a hidden cache to search.</p>
              <ul className="plain dungeon-themes">
                {themes.map((t, i) => (
                  <li key={i}>
                    <input aria-label="Room type" value={t.name} maxLength={40} onChange={(e) => setThemes(themes.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <select aria-label={`${t.name || "Room"} table`} value={t.tableId ?? ""} onChange={(e) => setThemes(themes.map((x, j) => (j === i ? { ...x, tableId: e.target.value || undefined } : x)))}>
                      <option value="">{library.entries === undefined ? "Loading…" : "No table"}</option>
                      {library.tables.map(([id, e]) => (
                        <option key={id} value={id}>
                          {e.name}
                        </option>
                      ))}
                    </select>
                    <select aria-label={`${t.name || "Room"} floor`} value={t.floor ?? ""} onChange={(e) => setThemes(themes.map((x, j) => (j === i ? { ...x, floor: e.target.value || undefined } : x)))}>
                      <option value="">Map's floor</option>
                      {DUNGEON_STYLES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    {props.length > 0 && (
                      <span className="row wrap">
                        {props.map((p, pi) => (
                          <label key={p.url} className="me-check small" title={`${t.name || "This room"} gets ${p.name}`}>
                            <input
                              type="checkbox"
                              checked={!t.props?.length || t.props.includes(pi)}
                              onChange={(e) => {
                                const all = t.props?.length ? t.props : props.map((_, k) => k);
                                const next = e.target.checked ? [...all, pi] : all.filter((k) => k !== pi);
                                setThemes(themes.map((x, j) => (j === i ? { ...x, props: next.length === props.length ? undefined : next } : x)));
                              }}
                            />
                            {p.name}
                          </label>
                        ))}
                      </span>
                    )}
                    <button className="icon" aria-label={`Remove ${t.name || "this room type"}`} onClick={() => setThemes(themes.filter((_, j) => j !== i))}>
                      <X aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {themes.length < MAX_THEMES && (
                <button onClick={() => setThemes([...themes, { name: ["Guard room", "Shrine", "Storeroom", "Library", "Barracks", "Crypt"][themes.length] ?? "Room" }])}>
                  <Plus aria-hidden="true" /> Add a kind of room
                </button>
              )}
              <label className="inline">
                Encounter in the furthest room
                <select value={encounterId} onChange={(e) => setEncounterId(e.target.value)}>
                  <option value="">{library.entries === undefined ? "Loading…" : "None"}</option>
                  {library.encounters.map(([id, e]) => (
                    <option key={id} value={id}>
                      {e.name}
                    </option>
                  ))}
                </select>
              </label>
              {encounterId && <p className="muted small">Adds a copy of the encounter to your library with its characters standing, hidden, in the room furthest from the entrance. Place it from the library when the party gets there.</p>}
              <label className="me-check">
                <input type="checkbox" checked={makeKey} onChange={(e) => setMakeKey(e.target.checked)} /> Write a dungeon key in the Campaign library (only you can read it)
              </label>
            </details>
            {slider("Secret doors", secretDoors, setSecretDoors, "Share of doors players see as walls until found")}
            <label className="inline" title="Hidden pressure plates in the corridors: an Insight save, 5 damage on a fail. Players' characters set them off by walking on them.">
              Traps in the corridors <input type="number" min={0} max={MAX_TRAPS} value={traps} aria-label="Traps" onChange={(e) => setTraps(Math.max(0, Math.min(MAX_TRAPS, Math.round(Number(e.target.value) || 0))))} />
            </label>
            {!remake && (
              <label className="inline" title="Each floor is its own map, in a folder, with stairs pins between them">
                Floors <input type="number" min={1} max={MAX_FLOORS} value={floors} aria-label="Floors" onChange={(e) => {
                  const n = Math.max(1, Math.min(MAX_FLOORS, Math.round(Number(e.target.value) || 1)));
                  setFloors(n);
                  setShown(Math.min(shown, n));
                }} />
              </label>
            )}
            <label className="me-check">
              <input type="checkbox" checked={entrance} onChange={(e) => setEntrance(e.target.checked)} /> Room 1 is the entrance: the party arrives there, with its fog lifted
            </label>
            <label className="me-check">
              <input type="checkbox" checked={fog} onChange={(e) => setFog(e.target.checked)} /> Cover it in fog (reveal rooms as the party explores)
            </label>
            <label className="me-check">
              <input type="checkbox" checked={walls} onChange={(e) => setWalls(e.target.checked)} /> Add walls, with closed doors where corridors meet rooms (for Line of sight)
            </label>
            <label className="me-check">
              <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} /> Number the rooms with pins only you see
            </label>
            {error && <p className="error small">{error}</p>}
            <div className="row">
              <button className="big-button" onClick={create} disabled={busy || !dungeon.rooms.length}>
                {busy ? "Making the map…" : remake ? "Remake map" : floors > 1 ? `Create ${floors} maps` : "Create map"}
              </button>
              <span className="muted small">
                {remake
                  ? "Replaces the picture, walls and generated pins and props. What you added by hand stays."
                  : `Uploads ${floors > 1 ? `${floors} background pictures` : "one background picture"} (${size === "small" ? "about 0.1 to 0.3" : size === "medium" ? "about 0.2 to 0.6" : "about 0.3 to 1"} MB each of your game's storage).`}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function LocalPicture({ label, set, multiple, onPick, onClear }: { label: string; set: boolean; multiple?: boolean; onPick: (files: File[]) => void; onClear: () => void }) {
  return (
    <span className="row">
      <label className="button-like small">
        {set ? `${label} ✓` : `${label}…`}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          aria-label={label}
          multiple={multiple}
          onChange={(e) => {
            onPick([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
      </label>
      {set && (
        <button className="icon" aria-label={`Clear the ${label.toLowerCase()}`} onClick={onClear}>
          <X aria-hidden="true" />
        </button>
      )}
    </span>
  );
}

const PRESETS_KEY = "solp.dungeonPresets";

/**
 * Presets: the generator's settings saved under a name on this device, or shared as a code. The
 * game's generated maps (Workshop maps included) are offered too, since each keeps its recipe.
 */
function PresetBar({ maps, current, name, onApply }: { maps: (MapInfo | undefined)[]; current: () => DungeonRecipe; name: string; onApply: (p: DungeonPreset) => void }) {
  const [saved, setSaved] = useState<DungeonPreset[]>(() => {
    try {
      return cleanPresets(JSON.parse(localStorage.getItem(PRESETS_KEY) ?? "[]"));
    } catch {
      return [];
    }
  });
  const [note, setNote] = useState("");
  const [paste, setPaste] = useState("");
  const fromMaps = mapPresets(maps);
  const keep = (list: DungeonPreset[]) => {
    setSaved(list);
    try {
      localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
    } catch {
      /* storage full or off: the list still works until the page closes */
    }
  };
  const pick = (v: string) => {
    const [from, i] = v.split(":");
    const p = (from === "map" ? fromMaps : saved)[Number(i)];
    if (p) {
      onApply(p);
      setNote(`Loaded “${p.name}”.`);
    }
  };
  const save = () => {
    const p = { name: (name || "Dungeon").slice(0, PRESET_NAME_MAX), recipe: current() };
    keep(savePreset(saved, p));
    setNote(`Saved “${p.name}” on this device.`);
  };
  const copy = async () => {
    const code = presetCode({ name: name || "Dungeon", recipe: current() });
    try {
      await navigator.clipboard.writeText(code);
      setNote("Preset code copied. Anyone can paste it into their generator.");
    } catch {
      setPaste(code);
      setNote("Copy the code from the box below.");
    }
  };
  const load = () => {
    const p = readPresetCode(paste);
    if (!p) return setNote("That isn't a preset code.");
    onApply(p);
    keep(savePreset(saved, p));
    setPaste("");
    setNote(`Loaded and saved “${p.name}”.`);
  };
  return (
    <fieldset className="dungeon-presets">
      <legend>Presets</legend>
      <div className="row wrap">
        <select aria-label="Load a preset" value="" onChange={(e) => pick(e.target.value)}>
          <option value="">Load a preset…</option>
          {saved.length > 0 && (
            <optgroup label="Saved on this device">
              {saved.map((p, i) => (
                <option key={p.name} value={`saved:${i}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
          {fromMaps.length > 0 && (
            <optgroup label="Generated maps in this game">
              {fromMaps.map((p, i) => (
                <option key={i} value={`map:${i}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
        <button onClick={save}>Save as preset</button>
        <button onClick={copy}>Copy code</button>
        {saved.length > 0 && (
          <button className="link" onClick={() => keep([])} title="Forget every preset saved on this device">
            Clear saved
          </button>
        )}
      </div>
      <div className="row">
        <input aria-label="Preset code" placeholder="Paste a preset code" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button onClick={load} disabled={!paste.trim()}>
          Load
        </button>
      </div>
      {note && (
        <p className="muted small" role="status">
          {note}
        </p>
      )}
    </fieldset>
  );
}

/** The seed a floor below the first gets from the first floor's, until it's rolled on its own. */
const derivedSeed = (seed: number, floor: number) => (seed + floor * 7919) % 2 ** 31;

/**
 * A number box that lets the GM type freely: "4" on the way to "45" isn't pushed up to the
 * smallest allowed value while they type. It changes the value once what's typed is in range, and
 * on leaving the box (or Enter) it settles on the nearest allowed number.
 */
export function DraftNumber({ value, min, max, label, onChange }: { value: number; min: number; max: number; label: string; onChange: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(String(value));
  }, [value, editing]);
  const settle = () => {
    setEditing(false);
    const n = Math.round(Number(text));
    const v = Number.isFinite(n) && text.trim() !== "" ? Math.min(max, Math.max(min, n)) : value;
    setText(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <input
      type="number"
      min={min}
      max={max}
      value={text}
      aria-label={label}
      onFocus={() => setEditing(true)}
      onChange={(e) => {
        setEditing(true);
        setText(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value.trim() !== "" && Number.isInteger(n) && n >= min && n <= max && n !== value) onChange(n);
      }}
      onBlur={settle}
      onKeyDown={(e) => e.key === "Enter" && settle()}
    />
  );
}

/** Loads pictures for the preview; the list it returns grows as each one arrives. */
function useImages(urls: string[]): Record<string, HTMLImageElement> {
  const [loaded, setLoaded] = useState<Record<string, HTMLImageElement>>({});
  const key = urls.join("|");
  useEffect(() => {
    let live = true;
    for (const url of urls) {
      if (loaded[url]) continue;
      const img = new Image();
      img.onload = () => live && setLoaded((m) => ({ ...m, [url]: img }));
      img.src = url;
    }
    return () => {
      live = false;
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return loaded;
}

/** Props and pins on the preview, as they'll be placed: props as their pictures, pins as markers. */
function drawContents(g: CanvasRenderingContext2D, items: MapItem[], tile: number, images: Record<string, HTMLImageElement>) {
  for (const i of items) {
    if (i.kind !== "image" || !i.url) continue;
    const img = images[i.url];
    if (!img) continue;
    const w = (i.w ?? 1) * tile;
    const h = (i.h ?? 1) * tile;
    g.save();
    g.translate(i.x * tile + w / 2, i.y * tile + h / 2);
    if (i.rotation) g.rotate((i.rotation * Math.PI) / 180);
    g.drawImage(img, -w / 2, -h / 2, w, h);
    g.restore();
  }
  const r = Math.max(4, tile * 0.32);
  g.font = `600 ${Math.max(9, Math.round(tile * 0.55))}px system-ui, sans-serif`;
  g.textBaseline = "middle";
  for (const i of items) {
    if (i.kind !== "pin") continue;
    const x = i.x * tile;
    const y = i.y * tile;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = "#e0b04f";
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = "#1a1410";
    g.stroke();
    const label = (i.name ?? "").replace(/^Room (\d+).*/, "$1").slice(0, 18);
    if (!label) continue;
    const tx = x + r + 2;
    const tw = g.measureText(label).width;
    g.fillStyle = "rgba(20, 16, 12, 0.75)";
    g.fillRect(tx - 2, y - r - 1, tw + 4, r * 2 + 2);
    g.fillStyle = "#f3e9d2";
    g.fillText(label, tx, y);
  }
}
