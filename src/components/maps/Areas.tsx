// The ruler, area templates, and a Mass Attack's reach (shared/areas.ts), drawn over the map.
import { Circle, Minus, Ruler, Triangle, X } from "lucide-react";
import { useT } from "../../i18n/index.ts";
import { useEffect, useState } from "react";
import { AREA_COLORS, AREA_SHAPES, areaTiles, MAX_AREA_SIZE, tilesBetween, type AreaShape, type AreaTemplate } from "../../../shared/areas.ts";
import type { MapInfo } from "../../../shared/types.ts";
import { ConfirmButton } from "../ConfirmButton.tsx";

const SHAPE_ICON = { burst: Circle, line: Minus, cone: Triangle } as const;

type Pt = { x: number; y: number };

/** The tile under the pointer, on a box that covers the whole map. */
function tileAt(map: MapInfo, e: React.PointerEvent<HTMLElement>): Pt {
  const b = e.currentTarget.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(map.width - 1, Math.floor(((e.clientX - b.left) / b.width) * map.width))),
    y: Math.max(0, Math.min(map.height - 1, Math.floor(((e.clientY - b.top) / b.height) * map.height))),
  };
}

/** Shaded tiles, one path per shape, so a big area is one element. */
function TilesPath({ tiles, color, className }: { tiles: Set<string>; color?: string; className?: string }) {
  const d = [...tiles].map((k) => {
    const [x, y] = k.split(",").map(Number);
    return `M${x} ${y}h1v1h-1z`;
  });
  return <path className={className} d={d.join("")} style={color ? { fill: color, stroke: color } : undefined} />;
}

/**
 * The GM's templates and, while a Mass Attack is being aimed, the tiles it reaches. Everyone sees
 * them. Sits under the tokens.
 */
export function AreaLayer({ map, areas, mass }: { map: MapInfo; areas?: AreaTemplate[]; mass?: Set<string> }) {
  if (!areas?.length && !mass?.size) return null;
  return (
    <svg className="map-layer areas" viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
      {mass && <TilesPath tiles={mass} className="area-mass" />}
      {(areas ?? []).map((a) => (
        <g key={a.id} className={"area " + a.shape}>
          <TilesPath tiles={areaTiles(map, a)} color={a.color ?? AREA_COLORS[0]} />
          {a.label && (
            <text x={a.x + 0.5} y={a.y - 0.15} textAnchor="middle" style={{ fill: a.color ?? AREA_COLORS[0] }}>
              {a.label}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

/**
 * The ruler: press on a tile and drag to another to see how many tiles apart they are, counted the
 * way movement and range count them. Only this screen sees it. Esc clears it.
 */
export function RulerDraw({ map }: { map: MapInfo }) {
  const [line, setLine] = useState<{ from: Pt; to: Pt; held: boolean } | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setLine(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const n = line ? tilesBetween(line.from, line.to) : 0;
  const t = useT();
  return (
    <div
      className="ruler-draw"
      role="application"
      aria-label={t("ruler.label")}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture?.(e.pointerId);
        const at = tileAt(map, e);
        setLine({ from: at, to: at, held: true });
      }}
      onPointerMove={(e) => line?.held && setLine({ ...line, to: tileAt(map, e) })}
      onPointerUp={() => line && setLine({ ...line, held: false })}
      onClick={(e) => e.stopPropagation()}
    >
      {line && (
        <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
          <rect className="ruler-end" x={line.from.x} y={line.from.y} width={1} height={1} />
          <rect className="ruler-end" x={line.to.x} y={line.to.y} width={1} height={1} />
          <line className="ruler-line" x1={line.from.x + 0.5} y1={line.from.y + 0.5} x2={line.to.x + 0.5} y2={line.to.y + 0.5} vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      {line && (
        <span className="ruler-label" role="status" style={{ left: `${((line.to.x + 1) / map.width) * 100}%`, top: `${(line.to.y / map.height) * 100}%` }}>
          {t("ruler.tiles", { n })}
        </span>
      )}
    </div>
  );
}

/** A button that turns the ruler on and off. */
export function RulerButton({ on, onChange, className = "" }: { on: boolean; onChange: (on: boolean) => void; className?: string }) {
  const t = useT();
  return (
    <button type="button" className={className + (on ? " on" : "")} aria-pressed={on} onClick={() => onChange(!on)} title={on ? t("ruler.on") : t("ruler.off")}>
      <Ruler aria-hidden="true" /> {t("ruler.button")}
    </button>
  );
}

export interface AreaDraft {
  shape: AreaShape;
  size: number;
  color: string;
}

/**
 * While the GM puts a template down: a burst goes where they click; a line or cone starts where they
 * click and faces where they click next. A preview follows the pointer.
 */
export function AreaDraw({ map, draft, onPlace }: { map: MapInfo; draft: AreaDraft; onPlace: (a: Omit<AreaTemplate, "id">) => void }) {
  const [origin, setOrigin] = useState<Pt | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  useEffect(() => setOrigin(null), [draft.shape]);
  const preview: AreaTemplate | undefined = hover
    ? draft.shape === "burst"
      ? { id: "p", shape: "burst", size: draft.size, ...hover }
      : origin && (hover.x !== origin.x || hover.y !== origin.y)
        ? { id: "p", shape: draft.shape, size: draft.size, ...origin, tx: hover.x, ty: hover.y }
        : undefined
    : undefined;
  return (
    <div
      className="area-draw"
      role="application"
      aria-label={draft.shape === "burst" ? "Click the middle of the burst" : origin ? "Click which way it faces" : "Click where it starts"}
      onPointerDown={(e) => (e.preventDefault(), e.stopPropagation())}
      onPointerMove={(e) => setHover(tileAt(map, e))}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        e.stopPropagation();
        const at = tileAt(map, e as unknown as React.PointerEvent<HTMLElement>);
        if (draft.shape === "burst") return onPlace({ shape: "burst", size: draft.size, color: draft.color, ...at });
        if (!origin) return setOrigin(at);
        if (at.x === origin.x && at.y === origin.y) return;
        onPlace({ shape: draft.shape, size: draft.size, color: draft.color, ...origin, tx: at.x, ty: at.y });
        setOrigin(null);
      }}
    >
      <svg viewBox={`0 0 ${map.width} ${map.height}`} preserveAspectRatio="none" aria-hidden="true">
        {preview && <TilesPath tiles={areaTiles(map, preview)} color={draft.color} className="area-preview" />}
        {origin && <rect className="ruler-end" x={origin.x} y={origin.y} width={1} height={1} />}
      </svg>
    </div>
  );
}

/** The GM's template menu: pick a shape, size and colour, then click the map; the list of shapes on the table. */
export function AreaTools({
  drawing,
  draft,
  setDraft,
  setDrawing,
  areas,
  onRemove,
}: {
  drawing: boolean;
  draft: AreaDraft;
  setDraft: (d: AreaDraft) => void;
  setDrawing: (on: boolean) => void;
  areas: AreaTemplate[];
  onRemove: (id?: string) => void;
}) {
  useEffect(() => {
    if (!drawing) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawing(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawing, setDrawing]);
  return (
    <div className="area-tools">
      <span className="seg" role="radiogroup" aria-label="Shape">
        {AREA_SHAPES.map((s) => {
          const Icon = SHAPE_ICON[s.key];
          const on = drawing && draft.shape === s.key;
          return (
            <button
              key={s.key}
              type="button"
              role="radio"
              aria-checked={on}
              className={on ? "on" : ""}
              title={s.hint}
              onClick={() => {
                setDraft({ ...draft, shape: s.key });
                setDrawing(!on);
              }}
            >
              <Icon aria-hidden="true" /> {s.label}
            </button>
          );
        })}
      </span>
      <label className="row small">
        Size
        <input type="number" min={1} max={MAX_AREA_SIZE} value={draft.size} onChange={(e) => setDraft({ ...draft, size: Math.max(1, Math.min(MAX_AREA_SIZE, Number(e.target.value) || 1)) })} style={{ width: 64 }} />
        tiles
      </label>
      <span className="row area-colors" role="radiogroup" aria-label="Colour">
        {AREA_COLORS.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={draft.color === c} aria-label={`Colour ${c}`} className={"swatch" + (draft.color === c ? " on" : "")} style={{ background: c }} onClick={() => setDraft({ ...draft, color: c })} />
        ))}
      </span>
      <p className="muted small">{drawing ? (draft.shape === "burst" ? "Click the map where the burst goes." : "Click where it starts, then which way it goes.") : "Pick a shape, then click the map. Everyone sees it."}</p>
      {areas.length > 0 && (
        <ul className="area-list">
          {areas.map((a) => (
            <li key={a.id} className="row">
              <span className="swatch static" style={{ background: a.color ?? AREA_COLORS[0] }} aria-hidden="true" />
              <span>
                {AREA_SHAPES.find((s) => s.key === a.shape)?.label} · {a.size} tile{a.size === 1 ? "" : "s"}
              </span>
              <button type="button" className="icon" aria-label="Remove this shape" title="Remove this shape" onClick={() => onRemove(a.id)}>
                <X aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {areas.length > 1 && (
        <ConfirmButton onConfirm={() => onRemove()} confirmLabel="Sure?" confirmHint="Takes every shape off the table" title="Take every shape off the table">
          Clear all
        </ConfirmButton>
      )}
    </div>
  );
}
