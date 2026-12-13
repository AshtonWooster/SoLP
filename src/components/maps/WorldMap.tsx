// The GM's world map (shared/worldMap.ts): every map as a card, folders as regions, and the exits,
// dungeon floors and scene order that link them. Opened from the Maps menu in Edit Mode (to plan and
// edit) and in Game Mode (to see where the party can go next and take them there). It's drawn from
// the table the GM already has: opening it reads and saves nothing.
import { Eye, Minus, Pencil, Plus, Play, X } from "lucide-react";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { CARD_H, CARD_W, exitName, neighbours, stepsFrom, worldGraph, worldLayout, type WorldLink, type WorldLinkKind } from "../../../shared/worldMap.ts";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { MapPicture } from "./MapLayers.tsx";
import { editedMap } from "./MapEditor.tsx";
import { useBackdropClose } from "../player/Overlay.tsx";

type Act = (a: TableAction) => boolean;

const KINDS: { key: WorldLinkKind; label: string }[] = [
  { key: "exit", label: "Exits" },
  { key: "floor", label: "Floors" },
  { key: "scene", label: "Scene order" },
];

/** How far, in steps, "Near here" reaches in Game Mode. */
export const NEAR_STEPS = 2;

/** Where a line from the centre of one card towards another leaves the first card. */
function edgePoint(a: { x: number; y: number }, b: { x: number; y: number }) {
  const ax = a.x + CARD_W / 2;
  const ay = a.y + CARD_H / 2;
  const dx = b.x + CARD_W / 2 - ax;
  const dy = b.y + CARD_H / 2 - ay;
  const t = Math.min(dx ? (CARD_W / 2 + 6) / Math.abs(dx) : Infinity, dy ? (CARD_H / 2 + 6) / Math.abs(dy) : Infinity);
  return { x: ax + dx * t, y: ay + dy * t };
}

function Lines({ links, spots }: { links: WorldLink[]; spots: Record<string, { x: number; y: number }> }) {
  return (
    <svg className="world-lines" aria-hidden="true">
      <defs>
        {KINDS.map((k) => (
          <marker key={k.key} id={`world-arrow-${k.key}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" className={`world-arrow ${k.key}`} />
          </marker>
        ))}
      </defs>
      {links.map((l, n) => {
        const a = spots[l.from];
        const b = spots[l.to];
        if (!a || !b) return null;
        const p = edgePoint(a, b);
        const q = edgePoint(b, a);
        return (
          <line
            key={n}
            x1={p.x}
            y1={p.y}
            x2={q.x}
            y2={q.y}
            className={`world-line ${l.kind}` + (l.hidden ? " hidden-exit" : "")}
            markerEnd={`url(#world-arrow-${l.kind})`}
            markerStart={l.twoWay ? `url(#world-arrow-${l.kind})` : undefined}
          />
        );
      })}
    </svg>
  );
}

export function WorldMap({
  table,
  mode,
  act,
  onClose,
  onPreview,
  onEdit,
}: {
  table: TableState;
  /** "edit": plan and open maps to edit. "play": Game Mode, to move the party. */
  mode: "edit" | "play";
  act: Act;
  onClose: () => void;
  /** Open a map's preview (where the GM can move the players there). */
  onPreview: (mapId: string) => void;
  /** Open a map in the map editor. */
  onEdit: (mapId: string) => void;
}) {
  const backdrop = useBackdropClose(onClose);
  const here = table.map.id ?? "";
  const [selected, setSelected] = useState(here);
  const [shown, setShown] = useState<Set<WorldLinkKind>>(() => new Set(mode === "play" ? ["exit", "floor"] : ["exit", "floor", "scene"]));
  const [nearOnly, setNearOnly] = useState(mode === "play");
  const [zoom, setZoom] = useState(1);

  const graph = useMemo(() => worldGraph(table), [table]);
  const steps = useMemo(() => stepsFrom(graph, here), [graph, here]);
  const view = useMemo(() => {
    const keep = nearOnly ? new Set([...steps].filter(([, n]) => n <= NEAR_STEPS).map(([id]) => id)) : undefined;
    const nodes = keep ? graph.nodes.filter((n) => keep.has(n.id)) : graph.nodes;
    const ids = new Set(nodes.map((n) => n.id));
    const links = graph.links.filter((l) => shown.has(l.kind) && ids.has(l.from) && ids.has(l.to));
    // Laid out from the links shown, so hiding scene order doesn't leave gaps.
    return { links, layout: worldLayout({ nodes, links }, table.mapFolders) };
  }, [graph, steps, shown, nearOnly, table.mapFolders]);

  const toggle = (k: WorldLinkKind) => setShown((s) => (s.has(k) ? new Set([...s].filter((x) => x !== k)) : new Set([...s, k])));
  const node = graph.nodes.find((n) => n.id === selected) ?? graph.nodes[0];
  const near = neighbours(table, node.id);
  const scenes = (table.scenes ?? []).map((s, k) => ({ s, k })).filter(({ s }) => s.mapId === node.id);
  const nameOf = (id: string) => graph.nodes.find((n) => n.id === id)?.name ?? "";
  const away = steps.get(node.id);
  const { spots, regions, loose } = view.layout;

  const card = (id: string) => {
    const scope = editedMap(table, id);
    if (!scope) return null;
    const spot = spots[id];
    const waiting = scope.tokens.filter((t) => !t.ghost && t.side !== "player").length;
    const far = mode === "play" && !nearOnly && (steps.get(id) ?? Infinity) > NEAR_STEPS;
    return (
      <button
        key={id}
        type="button"
        className={"world-card" + (id === node.id ? " picked" : "") + (scope.current ? " here" : "") + (far ? " far" : "")}
        style={{ left: spot.x, top: spot.y, width: CARD_W, height: CARD_H }}
        onClick={() => setSelected(id)}
        onDoubleClick={() => onPreview(id)}
        aria-pressed={id === node.id}
        aria-label={scope.map.name}
      >
        <MapPicture map={scope.map} tokens={scope.tokens.filter((t) => !t.ghost)} className="world-thumb" />
        <span className="world-card-name">{scope.map.name}</span>
        <span className="world-card-meta muted">
          {scope.current ? <span className="badge-soft players-here">Players here</span> : `${scope.map.width}×${scope.map.height}`}
          {waiting > 0 && ` · ${waiting} waiting`}
        </span>
      </button>
    );
  };

  // On the body, so a menu or editor it's opened from can't clip or shift it.
  return createPortal(
    <div className="overlay" role="dialog" aria-modal="true" aria-label="World map" {...backdrop}>
      <div className="overlay-box world-map">
        <div className="overlay-head">
          <h2>World</h2>
          <span className="muted small world-sub">{mode === "play" ? "Where the party can go next." : "How your maps link: exits, dungeon floors, folders and scenes."}</span>
          <button className="icon" aria-label="Close" onClick={onClose}>
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="world-body">
          <div className="world-stage">
            <div className="world-tools row wrap">
              {KINDS.map((k) => (
                <button key={k.key} type="button" className={"world-toggle " + k.key + (shown.has(k.key) ? " on" : "")} aria-pressed={shown.has(k.key)} onClick={() => toggle(k.key)}>
                  <span className="world-swatch" aria-hidden="true" /> {k.label}
                </button>
              ))}
              {mode === "play" && (
                <button type="button" className={"world-toggle" + (nearOnly ? " on" : "")} aria-pressed={nearOnly} onClick={() => setNearOnly(!nearOnly)}>
                  Near here only
                </button>
              )}
              <span className="world-zoom row">
                <button className="icon" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.2).toFixed(1)))}>
                  <Minus aria-hidden="true" />
                </button>
                <span className="muted small">{Math.round(zoom * 100)}%</span>
                <button className="icon" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.6, +(z + 0.2).toFixed(1)))}>
                  <Plus aria-hidden="true" />
                </button>
              </span>
            </div>
            <div className="world-scroll">
              <div className="world-sizer" style={{ width: view.layout.width * zoom, height: view.layout.height * zoom }}>
                <div className="world-canvas" style={{ width: view.layout.width, height: view.layout.height, transform: `scale(${zoom})` }}>
                  {regions.map((r) => (
                    <div key={r.id || "top"} className={"world-region" + (r.dungeon ? " dungeon" : "") + (r.id ? "" : " top-level")} style={{ left: r.x, top: r.y, width: r.w, height: r.h }}>
                      <span className="world-region-name">{r.name}</span>
                    </div>
                  ))}
                  <Lines links={view.links} spots={spots} />
                  {view.links
                    .filter((l) => l.label && l.kind !== "scene" && spots[l.from] && spots[l.to])
                    .map((l, n) => {
                      const p = edgePoint(spots[l.from], spots[l.to]);
                      const q = edgePoint(spots[l.to], spots[l.from]);
                      return (
                        <span key={n} className={"world-label " + l.kind} style={{ left: (p.x + q.x) / 2, top: (p.y + q.y) / 2 }}>
                          {l.label}
                        </span>
                      );
                    })}
                  {Object.keys(spots).map(card)}
                </div>
              </div>
              {!Object.keys(spots).length && <p className="muted world-empty">No maps are linked yet. Give a map an exit: pick an asset or pin in the Map editor and choose "Portal or exit" under Use.</p>}
            </div>
            {loose.length > 0 && (
              <div className="world-loose">
                <span className="lbl">Not linked yet · {loose.length}</span>
                <span className="muted small">No exit, floor, scene or folder ties these in.</span>
                <div className="row wrap">
                  {loose.map((id) => (
                    <button key={id} type="button" className={"chip" + (id === node.id ? " active" : "")} onClick={() => setSelected(id)}>
                      {nameOf(id)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="world-legend muted small" aria-hidden="true">
              <span><i className="exit" /> Exit</span>
              <span><i className="exit hidden-exit" /> Hidden exit</span>
              <span><i className="floor" /> Dungeon floors</span>
              <span><i className="scene" /> Scene order</span>
            </div>
          </div>

          <aside className="world-side" aria-label={`About ${node.name}`}>
            <div className="world-side-head">
              <span className="lbl">Selected</span>
              <h3>{node.name}</h3>
              <span className="muted small">
                {node.folder ? `${table.mapFolders?.[node.folder]?.name} · ` : ""}
                {node.width}×{node.height}
                {node.current ? " · Players here" : away !== undefined ? ` · ${away} step${away === 1 ? "" : "s"} from the party` : " · no way there from the party yet"}
              </span>
            </div>
            <div className="row wrap">
              {mode === "play" && !node.current && (
                <button
                  className="big-button"
                  disabled={!!table.combat}
                  title={table.combat ? "End combat before changing maps" : "Moves the players there, where they last stood"}
                  onClick={() => act({ type: "switchMap", mapId: node.id }) && onClose()}
                >
                  Take the party
                </button>
              )}
              <button onClick={() => onPreview(node.id)}>
                <Eye aria-hidden="true" /> Preview
              </button>
              <button onClick={() => onEdit(node.id)}>
                <Pencil aria-hidden="true" /> Edit
              </button>
            </div>
            {mode === "play" && table.combat && !node.current && <p className="muted small">End combat before moving the party.</p>}

            <h4 className="lbl">Exits from here · {near.out.length}</h4>
            {near.out.length ? (
              <ul className="plain world-list">
                {near.out.map(({ item, to }) => (
                  <li key={item.id}>
                    <button type="button" className="world-row" onClick={() => setSelected(to.id)}>
                      <span>→ {to.name}</span>
                      <span className="muted small">
                        {exitName(item, to.name)}
                        {item.hidden ? " · hidden" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted small">None yet. In the Map editor, pick an asset or pin, choose "Portal or exit" under Use, and pick this map's neighbour.</p>
            )}
            {near.in.length > 0 && (
              <>
                <h4 className="lbl">Leads here · {near.in.length}</h4>
                <ul className="plain world-list">
                  {near.in.map((m) => (
                    <li key={m.id}>
                      <button type="button" className="world-row" onClick={() => setSelected(m.id)}>
                        <span>← {m.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {scenes.length > 0 && (
              <>
                <h4 className="lbl">Scenes on this map</h4>
                <ul className="plain world-list">
                  {scenes.map(({ s, k }) => (
                    <li key={s.id} className="world-row">
                      <span>
                        {k + 1} · {s.name} {s.group && <span className="muted small">{s.group}</span>}
                      </span>
                      {mode === "play" && (
                        <button className="icon" aria-label={`Play ${s.name}`} title="Play the scene: switches the map and does the rest of the scene too" onClick={() => act({ type: "playScene", sceneId: s.id }) && onClose()}>
                          <Play aria-hidden="true" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>,
    document.body,
  );
}
