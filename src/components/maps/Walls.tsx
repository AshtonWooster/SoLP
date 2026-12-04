// Walls and doors on a map (shared/walls.ts): drawn over the map for everyone who gets them, and the
// GM's tools to draw, erase and open them.
import { BrickWall, DoorClosed, DoorClosedLocked, Eraser, MousePointerClick, PanelTop, ScanLine, Square, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { MapInfo } from "../../../shared/types.ts";
import { KEY_NAME_MAX, MAX_NEED, MAX_THING_HP, wallAt, wallFlags, wallPoint, WALL_KINDS, type Wall, type WallKind, type WallPatch } from "../../../shared/walls.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";

/** Drawing walls of a kind, erasing them, picking one to change, or not drawing (null). */
export type WallMode = WallKind | "room" | "erase" | "pick" | null;

const KIND_ICON = { wall: BrickWall, door: DoorClosed, secret: DoorClosedLocked, window: PanelTop } as const;

/**
 * The walls and doors, as lines over the map. The GM (`gm`) sees every wall, doors marked open or
 * closed, and can click a door to open or close it with `onDoor`. Players see the walls they were
 * sent (the ones beside what they can see).
 */
export function WallLayer({ map, gm, onDoor, picked }: { map: MapInfo; gm?: boolean; onDoor?: (w: Wall) => void; picked?: string }) {
  const walls = map.walls ?? [];
  if (!walls.length) return null;
  return (
    <svg className={"map-layer walls" + (gm ? " walls-gm" : "") + (onDoor ? " doors-live" : "")} viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden={onDoor ? undefined : "true"}>
      {walls.map((w) => {
        const kind =
          (w.door ? (w.open ? "door open" : "door") : w.seeThrough ? "window" : "wall") +
          (w.secret ? " secret" : "") +
          (w.locked ? " locked" : "") +
          (w.hp ? " breakable" : "") +
          (picked === w.id ? " picked" : "");
        const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
        return (
          <g key={w.id} className={"wall " + kind}>
            <line x1={w.x1} y1={w.y1} x2={w.x2} y2={w.y2} vectorEffect="non-scaling-stroke" />
            {w.door && onDoor && (
              <circle
                className="door-handle"
                cx={mid.x}
                cy={mid.y}
                r={0.2}
                role="button"
                tabIndex={0}
                aria-label={w.open ? "Close door" : w.secret ? "Open secret door" : w.locked ? "Open locked door" : "Open door"}
                onClick={(e) => (e.stopPropagation(), onDoor(w))}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onDoor(w))}
              >
                <title>{w.open ? "Open door: click to close it" : `${w.secret ? "Secret door (players see a wall)" : w.locked ? "Locked door" : "Closed door"}: click to open it`}</title>
              </circle>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * While the GM draws walls: click to start, click again to end that wall and start the next one from
 * there (a door is one click-to-click line). Double-click, right-click or Esc stops the line. In
 * erase mode, click a wall to remove it. Sits over the whole map.
 */
export function WallDraw({
  map,
  mode,
  snap,
  onAdd,
  onAddMany,
  onRemove,
  onPick,
}: {
  map: MapInfo;
  mode: Exclude<WallMode, null>;
  snap: boolean;
  onAdd: (w: Omit<Wall, "id">) => void;
  /** Room mode: the four walls of a box, as one change. */
  onAddMany?: (walls: Omit<Wall, "id">[]) => void;
  onRemove: (w: Wall) => void;
  /** Pick mode: a wall was clicked (or empty space: undefined). */
  onPick?: (w: Wall | undefined) => void;
}) {
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => setStart(null), [mode]);
  useEffect(() => {
    if (!start) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Esc ends the line first; a second Esc (in the tools) stops drawing.
      e.stopImmediatePropagation();
      setStart(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [start]);
  const at = (e: React.PointerEvent | React.MouseEvent) => {
    const b = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * map.width, y: ((e.clientY - b.top) / b.height) * map.height };
  };
  const picking = mode === "erase" || mode === "pick";
  const target = picking && hover ? wallAt(map.walls, hover, 0.35) : undefined;
  const point = hover && !picking ? wallPoint(hover, snap, map) : null;
  return (
    <div
      className={"wall-draw " + mode}
      role="application"
      aria-label={mode === "erase" ? "Click a wall to remove it" : mode === "pick" ? "Click a wall or door to change it" : mode === "room" ? "Click two corners to wall in a room" : `Click two points to draw a ${mode === "secret" ? "secret door" : mode}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerMove={(e) => setHover(at(e))}
      onPointerLeave={() => setHover(null)}
      onContextMenu={(e) => {
        e.preventDefault();
        setStart(null);
      }}
      onDoubleClick={(e) => (e.stopPropagation(), setStart(null))}
      onClick={(e) => {
        e.stopPropagation();
        const p = at(e);
        if (mode === "erase") {
          const w = wallAt(map.walls, p, 0.35);
          if (w) onRemove(w);
          return;
        }
        if (mode === "pick") return onPick?.(wallAt(map.walls, p, 0.35));
        const q = wallPoint(p, snap, map);
        if (!start) return setStart(q);
        if (q.x === start.x && q.y === start.y) return setStart(null);
        if (mode === "room") {
          // A room: its four sides, then start afresh.
          if (q.x !== start.x && q.y !== start.y) {
            const [a, b] = [start, q];
            onAddMany?.([
              { x1: a.x, y1: a.y, x2: b.x, y2: a.y },
              { x1: b.x, y1: a.y, x2: b.x, y2: b.y },
              { x1: b.x, y1: b.y, x2: a.x, y2: b.y },
              { x1: a.x, y1: b.y, x2: a.x, y2: a.y },
            ]);
          }
          return setStart(null);
        }
        onAdd({ x1: start.x, y1: start.y, x2: q.x, y2: q.y, ...wallFlags(mode) });
        // Walls and windows carry on from here; a door is one line.
        setStart(mode === "door" || mode === "secret" ? null : q);
      }}
    >
      <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
        {start && point && mode === "room" && (
          <rect className="wall-preview wall" x={Math.min(start.x, point.x)} y={Math.min(start.y, point.y)} width={Math.abs(point.x - start.x)} height={Math.abs(point.y - start.y)} fill="none" vectorEffect="non-scaling-stroke" />
        )}
        {start && point && mode !== "room" && <line className={"wall-preview " + mode} x1={start.x} y1={start.y} x2={point.x} y2={point.y} vectorEffect="non-scaling-stroke" />}
        {point && <circle className="wall-cursor" cx={point.x} cy={point.y} r={0.12} />}
        {target && <line className={mode === "pick" ? "wall-pick-target" : "wall-erase-target"} x1={target.x1} y1={target.y1} x2={target.x2} y2={target.y2} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** The GM's wall buttons: pick what to draw, or erase; clear the map's walls. Esc stops drawing. */
export function WallTools({ mode, setMode, count, onClear, onTrace }: { mode: WallMode; setMode: (m: WallMode) => void; count: number; onClear: () => void; onTrace?: (file: File, darkFloor: boolean) => void }) {
  const [darkFloor, setDarkFloor] = useState(false);
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMode(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, setMode]);
  const pick = (m: Exclude<WallMode, null>) => setMode(mode === m ? null : m);
  return (
    <span className="wall-tools" role="group" aria-label="Walls and doors">
      <span className="seg">
        {WALL_KINDS.map((k) => {
          const Icon = KIND_ICON[k.key];
          return (
            <button key={k.key} className={mode === k.key ? "on" : ""} aria-pressed={mode === k.key} onClick={() => pick(k.key)} title={`${k.hint}. Click two points; keep clicking to carry on. Esc to stop.`}>
              <Icon aria-hidden="true" /> {k.label}
            </button>
          );
        })}
        <button className={mode === "room" ? "on" : ""} aria-pressed={mode === "room"} onClick={() => pick("room")} title="Click two corners to wall in a room in one go. Esc to stop.">
          <Square aria-hidden="true" /> Room
        </button>
        <button className={mode === "pick" ? "on" : ""} aria-pressed={mode === "pick"} onClick={() => pick("pick")} title="Click a wall or door to make it secret, locked or breakable">
          <MousePointerClick aria-hidden="true" /> Change
        </button>
        <button className={mode === "erase" ? "on" : ""} aria-pressed={mode === "erase"} onClick={() => pick("erase")} title="Click a wall or door to remove it">
          <Eraser aria-hidden="true" /> Erase
        </button>
      </span>
      <span className="muted small">
        {count} wall{count === 1 ? "" : "s"} on this map. They hide what's behind them with Line of sight on in Game settings.
      </span>
      {onTrace && (
        <span className="row wrap">
          <label className="button-like small" title="Pick this map's picture from your computer: walls go along the edges between its light floor and dark rock">
            <ScanLine aria-hidden="true" className="inline-icon" /> Trace walls from a picture…
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Trace walls from a picture"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) onTrace(f, darkFloor);
              }}
            />
          </label>
          <label className="me-check small">
            <input type="checkbox" checked={darkFloor} onChange={(e) => setDarkFloor(e.target.checked)} /> The floor is the dark part
          </label>
        </span>
      )}
      {count > 0 && (
        <ConfirmButton onConfirm={onClear} confirmLabel="Sure?" confirmHint="Removes every wall and door on this map" title="Remove every wall and door on this map">
          Clear walls
        </ConfirmButton>
      )}
    </span>
  );
}

/** A number field that saves on blur or Enter; empty clears it. */
function NumberField({ label, value, max, onSave, hint }: { label: string; value?: number; max: number; onSave: (n: number | undefined) => void; hint?: string }) {
  const [text, setText] = useState(value ? String(value) : "");
  useEffect(() => setText(value ? String(value) : ""), [value]);
  const save = () => {
    const n = Math.round(Number(text));
    onSave(text.trim() && Number.isFinite(n) && n > 0 ? Math.min(max, n) : undefined);
  };
  return (
    <label className="inline" title={hint}>
      {label}
      <input type="number" min={1} max={max} value={text} placeholder="None" aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
    </label>
  );
}

/**
 * The picked wall or door's settings: secret (doors), locked and its key, the Insight total that
 * notices a secret door, and Health for a breakable wall. Every change saves at once.
 */
export function WallProps({ wall, onChange, onClose }: { wall: Wall; onChange: (patch: WallPatch) => void; onClose: () => void }) {
  const [key, setKey] = useState(wall.key ?? "");
  useEffect(() => setKey(wall.key ?? ""), [wall.id, wall.key]);
  const kind = wall.door ? (wall.secret ? "Secret door" : "Door") : wall.seeThrough ? "Window" : "Wall";
  return (
    <div className="wall-props" role="group" aria-label={`${kind} settings`}>
      <strong>{kind}</strong>
      {wall.door && (
        <>
          <label className="inline">
            <input type="checkbox" checked={!!wall.secret} onChange={(e) => onChange({ secret: e.target.checked, open: false })} /> Secret
          </label>
          {wall.secret && <NumberField label="Noticed on Insight" value={wall.notice} max={MAX_NEED} hint="When a player's character comes within 2 tiles, the GM screen offers to roll Insight against this. Empty: only a search or you reveal it." onSave={(n) => onChange({ notice: n ?? 0 })} />}
          <label className="inline">
            <input type="checkbox" checked={!!wall.locked} onChange={(e) => onChange({ locked: e.target.checked, open: false })} /> Locked
          </label>
          {wall.locked && (
            <label className="inline" title="Anyone holding an item with this name opens it">
              Key
              <input value={key} maxLength={KEY_NAME_MAX} placeholder="Item name, e.g. Iron key" aria-label="Key item" onChange={(e) => setKey(e.target.value)} onBlur={() => key !== (wall.key ?? "") && onChange({ key: key.trim() })} />
            </label>
          )}
        </>
      )}
      <NumberField label="Breakable, Health" value={wall.hp} max={MAX_THING_HP} hint="Damage it from the GM screen's Secrets panel; at 0 it's gone. Empty: it can't be broken." onSave={(n) => onChange({ hp: n ?? 0 })} />
      <button className="icon" aria-label="Done" onClick={onClose}>
        <X aria-hidden="true" />
      </button>
    </div>
  );
}
