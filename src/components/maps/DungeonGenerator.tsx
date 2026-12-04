import { Castle, Dices, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cleanDungeonOptions, DEFAULT_DUNGEON, dungeonDoors, type DungeonOptions, generateDungeon, propSpots } from "../../../shared/dungeon.ts";
import { newId } from "../../../shared/engine.ts";
import { libraryEntries, type MapAsset } from "../../../shared/mapAssets.ts";
import { MAP_MAX, MAX_ITEMS } from "../../../shared/maps.ts";
import { seededRandom } from "../../../shared/stamps.ts";
import { MAX_WALLS } from "../../../shared/walls.ts";
import type { MapInfo, MapItem, TableAction } from "../../../shared/types.ts";
import { useCollection } from "../../api.ts";
import { friendlyError } from "../../firebase.ts";
import { IMAGE_ACCEPT, uploadImage } from "../ImageUpload.tsx";
import { useDialogFocus } from "../useDialogFocus.ts";
import { canvasFile, DUNGEON_STYLES, type DungeonStyle, loadLocalImage, paintDungeon } from "./dungeonPaint.ts";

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

export function DungeonDialog({ gameId, maps, act, onClose, onCreated }: { gameId: string; maps: Pick<MapInfo, "items">[]; act: Act; onClose: () => void; onCreated: (mapId: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useDialogFocus(box);
  const preview = useRef<HTMLCanvasElement>(null);
  const [opts, setOpts] = useState<DungeonOptions>(() => ({ ...DEFAULT_DUNGEON, seed: newSeed() }));
  const [style, setStyle] = useState<DungeonStyle>("stone");
  const [floorImage, setFloorImage] = useState<HTMLImageElement>();
  const [rockImage, setRockImage] = useState<HTMLImageElement>();
  const [name, setName] = useState("Dungeon");
  const [props, setProps] = useState<{ url: string; name: string }[]>([]);
  const [perRoom, setPerRoom] = useState(2);
  const [fog, setFog] = useState(true);
  const [numbers, setNumbers] = useState(true);
  const [walls, setWalls] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saved = useCollection<MapAsset>(`games/${gameId}/mapAssets`);
  const entries = libraryEntries(saved, maps);
  const dungeon = generateDungeon(opts);

  useEffect(() => {
    if (preview.current) paintDungeon(preview.current, dungeon, { style, floorImage, rockImage, tile: Math.max(6, Math.floor(560 / Math.max(dungeon.width, dungeon.height))) });
  }, [opts, style, floorImage, rockImage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const set = (patch: Partial<DungeonOptions>) => setOpts(cleanDungeonOptions({ ...opts, ...patch }));
  const pickLocal = (file: File | undefined, to: (img: HTMLImageElement) => void) => {
    if (!file) return;
    loadLocalImage(file).then(to, (e) => setError(friendlyError(e)));
  };

  const create = async () => {
    setBusy(true);
    setError("");
    try {
      const canvas = document.createElement("canvas");
      paintDungeon(canvas, dungeon, { style, floorImage, rockImage });
      const url = await uploadImage(`games/${gameId}/assets/maps`, await canvasFile(canvas, name || "Dungeon"), "mapBackground");
      const id = newId();
      if (!act({ type: "createMap", id, name: name || "Dungeon", width: dungeon.width, height: dungeon.height, background: url })) return;
      const items: Partial<MapItem>[] = [];
      if (props.length) {
        const rnd = seededRandom(opts.seed);
        for (const s of propSpots(dungeon, perRoom, opts.seed)) {
          const p = props[Math.floor(rnd() * props.length)];
          const rotation = Math.floor(rnd() * 4) * 90;
          items.push({ id: newId(), kind: "image", url: p.url, name: p.name, x: s.x, y: s.y, w: 1, h: 1, ...(rotation ? { rotation } : {}) });
        }
      }
      if (numbers) {
        // Room numbers for the GM's notes: hidden pins in each room's top-left corner.
        dungeon.rooms.forEach((r, i) => items.push({ id: newId(), kind: "pin", x: r.x + 0.5, y: r.y + 0.5, name: `Room ${i + 1}`, hidden: true }));
      }
      if (items.length) act({ type: "setMapItems", mapId: id, items: items.slice(0, MAX_ITEMS) as MapItem[] });
      if (walls) {
        // Walls along every rock edge, and closed doors where corridors meet rooms (shared/walls.ts).
        // They only hide or block anything with the Game settings "Line of sight" or "Walls block movement" on.
        const all = [...dungeon.walls, ...dungeonDoors(dungeon).map((d) => ({ ...d, door: true as const }))];
        act({ type: "addWalls", mapId: id, walls: all.slice(0, MAX_WALLS) });
      }
      if (fog) act({ type: "fogAll", mapId: id, hidden: true });
      onCreated(id);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const numField = (key: "width" | "height" | "rooms" | "minRoom" | "maxRoom", label: string, min: number, max: number) => (
    <label className="inline">
      {label}
      <input type="number" min={min} max={max} value={opts[key]} aria-label={label} onChange={(e) => set({ [key]: Number(e.target.value) })} />
    </label>
  );

  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Generate a dungeon">
      <div className="overlay-box wide dungeon-dialog" ref={box}>
        <div className="overlay-head">
          <h2>Generate a dungeon</h2>
          <button className="icon" aria-label="Close" onClick={onClose} disabled={busy}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="overlay-body dungeon-body">
          <div className="dungeon-preview">
            <canvas ref={preview} aria-label={`Preview: ${dungeon.rooms.length} rooms on a ${dungeon.width}×${dungeon.height} map`} />
            <button onClick={() => set({ seed: newSeed() })} disabled={busy}>
              <Dices aria-hidden="true" /> Roll again
            </button>
            {dungeon.rooms.length < opts.rooms && (
              <p className="muted small">
                {dungeon.rooms.length} of {opts.rooms} rooms fit. Make the map bigger or the rooms smaller for more.
              </p>
            )}
          </div>
          <div className="dungeon-fields">
            <input aria-label="Map name" placeholder="Map name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <div className="row wrap">
              {numField("width", "Width", 8, MAP_MAX)}
              {numField("height", "Height", 8, MAP_MAX)}
              {numField("rooms", "Rooms", 1, 30)}
            </div>
            <div className="row wrap">
              {numField("minRoom", "Room size from", 2, 12)}
              {numField("maxRoom", "to", 2, 16)}
              <label className="inline">
                Corridors
                <select value={opts.corridor} onChange={(e) => set({ corridor: Number(e.target.value) as 1 | 2 })}>
                  <option value={1}>1 tile wide</option>
                  <option value={2}>2 tiles wide</option>
                </select>
              </label>
            </div>
            <label className="stamp-field">
              <span>
                Loops <span className="muted small">{Math.round(opts.loops * 100)}%</span>
              </span>
              <input type="range" min={0} max={1} step={0.05} value={opts.loops} aria-label="Loops" onChange={(e) => set({ loops: Number(e.target.value) })} />
            </label>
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
              <LocalPicture label="Floor picture" set={!!floorImage} onPick={(f) => pickLocal(f, setFloorImage)} onClear={() => setFloorImage(undefined)} />
              <LocalPicture label="Rock picture" set={!!rockImage} onPick={(f) => pickLocal(f, setRockImage)} onClear={() => setRockImage(undefined)} />
            </div>
            <p className="muted small">Your own pictures are tiled one per square in place of the look's floor or rock.</p>
            <fieldset className="dungeon-props">
              <legend>Props from your asset library</legend>
              {saved && entries.length === 0 && <p className="muted small">Upload crates, rubble or furniture to the asset library to scatter them in the rooms.</p>}
              <ul className="plain stamp-grid">
                {entries.map((e) => {
                  const on = props.some((p) => p.url === e.url);
                  return (
                    <li key={e.id}>
                      <button
                        className={"me-library-thumb" + (on ? " on" : "")}
                        aria-pressed={on}
                        title={e.name}
                        aria-label={`Scatter ${e.name} in the rooms`}
                        onClick={() => setProps(on ? props.filter((p) => p.url !== e.url) : [...props, { url: e.url, name: e.name }].slice(0, 8))}
                      >
                        <img src={e.url} alt="" draggable={false} />
                      </button>
                    </li>
                  );
                })}
              </ul>
              {props.length > 0 && (
                <label className="inline">
                  Up to <input type="number" min={1} max={8} value={perRoom} aria-label="Props per room" onChange={(e) => setPerRoom(Math.max(1, Math.min(8, Number(e.target.value) || 1)))} /> per room
                </label>
              )}
            </fieldset>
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
                {busy ? "Making the map…" : "Create map"}
              </button>
              <span className="muted small">Uploads one background picture (about 0.3 to 1 MB of your game's storage).</span>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function LocalPicture({ label, set, onPick, onClear }: { label: string; set: boolean; onPick: (f: File | undefined) => void; onClear: () => void }) {
  return (
    <span className="row">
      <label className="button-like small">
        {set ? `${label} ✓` : `${label}…`}
        <input
          type="file"
          accept={IMAGE_ACCEPT}
          className="sr-only"
          aria-label={label}
          onChange={(e) => {
            onPick(e.target.files?.[0]);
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
