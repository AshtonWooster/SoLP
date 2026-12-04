import { Eye, EyeOff, Mountain, SquareDashed, Trash2, TriangleAlert } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { fogAreas, type FogRect } from "../../../shared/fog.ts";
import { MAX_MAP_AREAS, MAX_ZONE_DAMAGE, MAX_ZONES, type MapArea, type MapZone } from "../../../shared/mapZones.ts";
import { newId } from "../../../shared/engine.ts";
import type { MapInfo, TableAction, Token } from "../../../shared/types.ts";
import { lightsOn } from "../../../shared/lighting.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";

/**
 * What a box dragged across the map does: hide or reveal it, name it as an area, or mark it as
 * difficult terrain or a hazard (shared/mapZones.ts). null when not drawing.
 */
export type FogMode = "hide" | "reveal" | "area" | "difficult" | "hazard" | null;

const DRAW_HINT: Record<Exclude<FogMode, null>, string> = {
  hide: "Drag across the map to hide that area",
  reveal: "Drag across the map to reveal that area",
  area: "Drag across the map to name that part of it as an area",
  difficult: "Drag across the map to mark difficult terrain",
  hazard: "Drag across the map to mark a hazard",
};
/** The screens' hint line while drawing. */
export const drawHint = (mode: Exclude<FogMode, null>) => `${DRAW_HINT[mode]}. Esc to stop.`;

/** What a drawn box does, as one table action. */
export function boxAction(map: MapInfo & { id?: string }, mode: Exclude<FogMode, null>, r: FogRect): TableAction {
  const mapId = map.id!;
  const box = { x: r.x, y: r.y, w: r.w, h: r.h };
  if (mode === "area") return { type: "setAreas", mapId, areas: [...(map.areas ?? []), { id: newId(), name: `Area ${(map.areas?.length ?? 0) + 1}`, ...box }].slice(0, MAX_MAP_AREAS) };
  if (mode === "difficult" || mode === "hazard")
    return { type: "setZones", mapId, zones: [...(map.zones ?? []), { id: newId(), kind: mode, ...box, ...(mode === "hazard" ? { name: "Hazard", damage: 3 } : {}) }].slice(0, MAX_ZONES) };
  return { type: "drawFog", mapId, ...r };
}

/**
 * The fog over a map. Players (and the board) get a solid cover over hidden tiles; the GM sees a
 * tint so they can still see what's under it. What's under the fog isn't sent to players at all
 * (shared/maps.ts `playerView`), so the cover only has the map's own picture left to hide.
 */
export function FogLayer({ map, gm }: { map: MapInfo; gm?: boolean }) {
  const areas = fogAreas(map);
  const hatch = useId();
  if (!areas.length && !map.dim?.length) return null;
  return (
    <svg className={"map-layer fog " + (gm ? "fog-gm" : "fog-players")} viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
      {gm && (
        <defs>
          <pattern id={hatch} width="0.5" height="0.5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="0.5" />
          </pattern>
        </defs>
      )}
      {areas.map((r) => (
        // A hair wider, so no seam shows between boxes.
        <rect key={`${r.x},${r.y}`} x={r.x - 0.01} y={r.y - 0.01} width={r.w + 0.02} height={r.h + 0.02} fill={gm ? undefined : "#0b0908"} />
      ))}
      {gm && areas.map((r) => <rect key={`h${r.x},${r.y}`} className="fog-hatch" x={r.x} y={r.y} width={r.w} height={r.h} fill={`url(#${hatch})`} />)}
      {/* Tiles the party remembers but can't see now (shared/lighting.ts). */}
      {map.dim?.map((r) => <rect key={`d${r.x},${r.y}`} className="fog-dim" x={r.x - 0.01} y={r.y - 0.01} width={r.w + 0.02} height={r.h + 0.02} />)}
    </svg>
  );
}

/** While the GM is drawing fog: drag across tiles to hide or reveal them. Sits over the whole map. */
export function FogDraw({ map, mode, onDraw }: { map: MapInfo; mode: Exclude<FogMode, null>; onDraw: (r: FogRect) => void }) {
  const [drag, setDrag] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null);
  const tileAt = (e: React.PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(map.width - 1, Math.floor(((e.clientX - b.left) / b.width) * map.width))),
      y: Math.max(0, Math.min(map.height - 1, Math.floor(((e.clientY - b.top) / b.height) * map.height))),
    };
  };
  const box = drag && {
    x: Math.min(drag.from.x, drag.to.x),
    y: Math.min(drag.from.y, drag.to.y),
    w: Math.abs(drag.from.x - drag.to.x) + 1,
    h: Math.abs(drag.from.y - drag.to.y) + 1,
  };
  return (
    <div
      className={"fog-draw " + mode}
      role="application"
      aria-label={DRAW_HINT[mode]}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const at = tileAt(e);
        setDrag({ from: at, to: at });
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, to: tileAt(e) })}
      onPointerUp={() => {
        if (box) onDraw({ ...box, ...(mode === "reveal" ? { reveal: true } : {}) });
        setDrag(null);
      }}
      onPointerCancel={() => setDrag(null)}
      onClick={(e) => e.stopPropagation()}
    >
      {box && (
        <span
          className="fog-draw-box"
          style={{
            left: `${(box.x / map.width) * 100}%`,
            top: `${(box.y / map.height) * 100}%`,
            width: `${(box.w / map.width) * 100}%`,
            height: `${(box.h / map.height) * 100}%`,
          }}
        >
          {box.w}×{box.h}
        </span>
      )}
    </div>
  );
}

/** The GM's fog buttons: draw a box that hides or reveals, or hide or reveal the whole map. Esc stops drawing. */
export function FogTools({ mode, setMode, onAll, map, act }: { mode: FogMode; setMode: (m: FogMode) => void; onAll: (hidden: boolean) => void; map?: MapInfo; act?: (a: TableAction) => boolean }) {
  useEffect(() => {
    if (!mode) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMode(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, setMode]);
  const pick = (m: Exclude<FogMode, null>) => setMode(mode === m ? null : m);
  return (
    <span className="fog-tools" role="group" aria-label="Fog of war">
      <span className="muted small">Fog</span>
      <span className="seg">
        <button className={mode === "hide" ? "on" : ""} aria-pressed={mode === "hide"} onClick={() => pick("hide")} title="Drag across the map to hide an area from players (Esc to stop)">
          <EyeOff aria-hidden="true" /> Hide area
        </button>
        <button className={mode === "reveal" ? "on" : ""} aria-pressed={mode === "reveal"} onClick={() => pick("reveal")} title="Drag across the map to show an area to players (Esc to stop)">
          <Eye aria-hidden="true" /> Reveal area
        </button>
      </span>
      <button onClick={() => onAll(true)} title="Cover the whole map; then reveal areas as the party explores">
        Hide all
      </button>
      <ConfirmButton onConfirm={() => onAll(false)} confirmLabel="Sure?" confirmHint="Shows the whole map to players" title="Show the whole map to players">
        Reveal all
      </ConfirmButton>
      {map && act && <AreaList map={map} act={act} mode={mode} pick={pick} />}
      {map && act && <ZoneList map={map} act={act} mode={mode} pick={pick} />}
    </span>
  );
}

/** Named areas: reveal or hide each in one click. */
function AreaList({ map, act, mode, pick }: { map: MapInfo; act: (a: TableAction) => boolean; mode: FogMode; pick: (m: Exclude<FogMode, null>) => void }) {
  const areas = map.areas ?? [];
  const save = (next: MapArea[]) => act({ type: "setAreas", mapId: map.id!, areas: next });
  return (
    <div className="fog-list" role="group" aria-label="Areas">
      <div className="row">
        <span className="muted small">Areas</span>
        <button className={mode === "area" ? "on" : ""} aria-pressed={mode === "area"} onClick={() => pick("area")} disabled={areas.length >= MAX_MAP_AREAS} title="Drag a box over a room to name it, then reveal it in one click">
          <SquareDashed aria-hidden="true" /> New area
        </button>
      </div>
      {areas.length === 0 && <p className="muted small">Name rooms as areas to reveal them in one click. Generated dungeons have one per room.</p>}
      <ul className="plain">
        {areas.map((a) => (
          <li key={a.id} className="row">
            <input aria-label="Area name" value={a.name} maxLength={60} onChange={(e) => save(areas.map((x) => (x.id === a.id ? { ...x, name: e.target.value } : x)))} />
            <button className="icon" title={`Reveal ${a.name} to players`} aria-label={`Reveal ${a.name}`} onClick={() => act({ type: "drawFog", mapId: map.id!, x: a.x, y: a.y, w: a.w, h: a.h, reveal: true })}>
              <Eye aria-hidden="true" />
            </button>
            <button className="icon" title={`Hide ${a.name} from players`} aria-label={`Hide ${a.name}`} onClick={() => act({ type: "drawFog", mapId: map.id!, x: a.x, y: a.y, w: a.w, h: a.h })}>
              <EyeOff aria-hidden="true" />
            </button>
            <button className="icon" title={`Forget ${a.name} (the fog stays as it is)`} aria-label={`Remove ${a.name}`} onClick={() => save(areas.filter((x) => x.id !== a.id))}>
              <Trash2 aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Difficult terrain and hazards: draw them, name a hazard and set its damage. */
function ZoneList({ map, act, mode, pick }: { map: MapInfo; act: (a: TableAction) => boolean; mode: FogMode; pick: (m: Exclude<FogMode, null>) => void }) {
  const zones = map.zones ?? [];
  const save = (next: MapZone[]) => act({ type: "setZones", mapId: map.id!, zones: next });
  const patch = (id: string, p: Partial<MapZone>) => save(zones.map((z) => (z.id === id ? { ...z, ...p } : z)));
  return (
    <div className="fog-list" role="group" aria-label="Terrain">
      <div className="row wrap">
        <span className="muted small">Terrain</span>
        <button className={mode === "difficult" ? "on" : ""} aria-pressed={mode === "difficult"} onClick={() => pick("difficult")} disabled={zones.length >= MAX_ZONES} title="Rubble, mud or snow: each tile entered costs 2 Movement in combat">
          <Mountain aria-hidden="true" /> Difficult
        </button>
        <button className={mode === "hazard" ? "on" : ""} aria-pressed={mode === "hazard"} onClick={() => pick("hazard")} disabled={zones.length >= MAX_ZONES} title="Lava, spikes or acid: a player's character that ends a move in it takes its damage">
          <TriangleAlert aria-hidden="true" /> Hazard
        </button>
      </div>
      <ul className="plain">
        {zones.map((z) => (
          <li key={z.id} className="row">
            {z.kind === "hazard" ? (
              <>
                <input aria-label="Hazard name" value={z.name ?? ""} placeholder="Hazard" maxLength={40} onChange={(e) => patch(z.id, { name: e.target.value })} />
                <label className="inline small" title="Damage to a player's character that ends a move in it">
                  Damage
                  <input type="number" min={0} max={MAX_ZONE_DAMAGE} aria-label={`${z.name || "Hazard"} damage`} value={z.damage ?? 0} onChange={(e) => patch(z.id, { damage: Math.max(0, Math.min(MAX_ZONE_DAMAGE, Math.round(Number(e.target.value) || 0))) })} />
                </label>
              </>
            ) : (
              <input aria-label="Terrain name" value={z.name ?? ""} placeholder="Difficult terrain" maxLength={40} onChange={(e) => patch(z.id, { name: e.target.value })} />
            )}
            <span className="muted small">
              {z.w}×{z.h}
            </span>
            <button className="icon" aria-label={`Remove ${z.name || (z.kind === "hazard" ? "hazard" : "difficult terrain")}`} onClick={() => save(zones.filter((x) => x.id !== z.id))}>
              <Trash2 aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Difficult terrain and hazards as everyone sees them: hatched, or tinted red with the hazard's name. */
export function ZoneLayer({ map }: { map: MapInfo }) {
  const hatch = useId();
  if (!map.zones?.length) return null;
  return (
    <svg className="map-layer zones" viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id={hatch} width="0.35" height="0.35" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
          <line x1="0" y1="0" x2="0" y2="0.35" />
        </pattern>
      </defs>
      {map.zones.map((z) =>
        z.kind === "hazard" ? (
          <rect key={z.id} className="zone-hazard" x={z.x} y={z.y} width={z.w} height={z.h} />
        ) : (
          <rect key={z.id} className="zone-difficult" x={z.x} y={z.y} width={z.w} height={z.h} fill={`url(#${hatch})`} />
        ),
      )}
    </svg>
  );
}

/**
 * Lights on a dark map (shared/lighting.ts): a warm glow around each, and for the GM a shade over
 * what no light reaches, so they see what players will (players get the unlit tiles as fog).
 */
export function LightLayer({ map, tokens, gm }: { map: MapInfo; tokens: Token[]; gm?: boolean }) {
  const id = useId();
  if (!map.dark) return null;
  const lights = lightsOn(map, tokens);
  return (
    <svg className="map-layer lights" viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
      <defs>
        {lights.map((l, i) => (
          <radialGradient key={i} id={`${id}g${i}`}>
            <stop offset="0" stopColor={l.color ?? "#ffb347"} stopOpacity="0.35" />
            <stop offset="1" stopColor={l.color ?? "#ffb347"} stopOpacity="0" />
          </radialGradient>
        ))}
        {gm && (
          <mask id={`${id}m`}>
            <rect x="0" y="0" width={map.width} height={map.height} fill="white" />
            {lights.map((l, i) => (
              <circle key={i} cx={l.x} cy={l.y} r={l.radius + 0.5} fill="black" />
            ))}
          </mask>
        )}
      </defs>
      {gm && <rect className="light-shade" x="0" y="0" width={map.width} height={map.height} mask={`url(#${id}m)`} />}
      {lights.map((l, i) => (
        <circle key={i} cx={l.x} cy={l.y} r={l.radius + 0.5} fill={`url(#${id}g${i})`} />
      ))}
    </svg>
  );
}

/** The GM's areas, outlined with their names (Edit Mode and the GM's view only). */
export function AreaLayer({ map }: { map: MapInfo }) {
  if (!map.areas?.length) return null;
  return (
    <div className="map-layer area-names" aria-hidden="true">
      {map.areas.map((a) => (
        <span key={a.id} className="area-outline" style={{ left: `${(a.x / map.width) * 100}%`, top: `${(a.y / map.height) * 100}%`, width: `${(a.w / map.width) * 100}%`, height: `${(a.h / map.height) * 100}%` }}>
          <span className="area-name">{a.name}</span>
        </span>
      ))}
    </div>
  );
}
