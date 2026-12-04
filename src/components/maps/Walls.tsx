// Walls and doors on a map (shared/walls.ts): drawn over the map for everyone who gets them, and the
// GM's tools to draw, erase and open them.
import { BrickWall, DoorClosed, Eraser, PanelTop } from "lucide-react";
import { useEffect, useState } from "react";
import type { MapInfo } from "../../../shared/types.ts";
import { wallAt, wallFlags, wallPoint, WALL_KINDS, type Wall, type WallKind } from "../../../shared/walls.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";

/** Drawing walls of a kind, erasing them, or not drawing (null). */
export type WallMode = WallKind | "erase" | null;

const KIND_ICON = { wall: BrickWall, door: DoorClosed, window: PanelTop } as const;

/**
 * The walls and doors, as lines over the map. The GM (`gm`) sees every wall, doors marked open or
 * closed, and can click a door to open or close it with `onDoor`. Players see the walls they were
 * sent (the ones beside what they can see).
 */
export function WallLayer({ map, gm, onDoor }: { map: MapInfo; gm?: boolean; onDoor?: (w: Wall) => void }) {
  const walls = map.walls ?? [];
  if (!walls.length) return null;
  return (
    <svg className={"map-layer walls" + (gm ? " walls-gm" : "") + (onDoor ? " doors-live" : "")} viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden={onDoor ? undefined : "true"}>
      {walls.map((w) => {
        const kind = w.door ? (w.open ? "door open" : "door") : w.seeThrough ? "window" : "wall";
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
                aria-label={w.open ? "Close door" : "Open door"}
                onClick={(e) => (e.stopPropagation(), onDoor(w))}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onDoor(w))}
              >
                <title>{w.open ? "Open door: click to close it" : "Closed door: click to open it"}</title>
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
  onRemove,
}: {
  map: MapInfo;
  mode: Exclude<WallMode, null>;
  snap: boolean;
  onAdd: (w: Omit<Wall, "id">) => void;
  onRemove: (w: Wall) => void;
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
  const target = mode === "erase" && hover ? wallAt(map.walls, hover, 0.35) : undefined;
  const point = hover && mode !== "erase" ? wallPoint(hover, snap, map) : null;
  return (
    <div
      className={"wall-draw " + mode}
      role="application"
      aria-label={mode === "erase" ? "Click a wall to remove it" : `Click two points to draw a ${mode}`}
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
        const q = wallPoint(p, snap, map);
        if (!start) return setStart(q);
        if (q.x === start.x && q.y === start.y) return setStart(null);
        onAdd({ x1: start.x, y1: start.y, x2: q.x, y2: q.y, ...wallFlags(mode) });
        // Walls and windows carry on from here; a door is one line.
        setStart(mode === "door" ? null : q);
      }}
    >
      <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
        {start && point && <line className={"wall-preview " + mode} x1={start.x} y1={start.y} x2={point.x} y2={point.y} vectorEffect="non-scaling-stroke" />}
        {point && <circle className="wall-cursor" cx={point.x} cy={point.y} r={0.12} />}
        {target && <line className="wall-erase-target" x1={target.x1} y1={target.y1} x2={target.x2} y2={target.y2} vectorEffect="non-scaling-stroke" />}
      </svg>
    </div>
  );
}

/** The GM's wall buttons: pick what to draw, or erase; clear the map's walls. Esc stops drawing. */
export function WallTools({ mode, setMode, count, onClear }: { mode: WallMode; setMode: (m: WallMode) => void; count: number; onClear: () => void }) {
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
        <button className={mode === "erase" ? "on" : ""} aria-pressed={mode === "erase"} onClick={() => pick("erase")} title="Click a wall or door to remove it">
          <Eraser aria-hidden="true" /> Erase
        </button>
      </span>
      <span className="muted small">
        {count} wall{count === 1 ? "" : "s"} on this map. They hide what's behind them with Line of sight on in Game settings.
      </span>
      {count > 0 && (
        <ConfirmButton onConfirm={onClear} confirmLabel="Sure?" confirmHint="Removes every wall and door on this map" title="Remove every wall and door on this map">
          Clear walls
        </ConfirmButton>
      )}
    </span>
  );
}
