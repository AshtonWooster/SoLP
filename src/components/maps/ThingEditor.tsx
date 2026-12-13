// The Map editor's "Use" section for a selected asset or pin: make it searchable, a handout, a trap,
// a lever or a portal (shared/mapThings.ts), whether a hidden one can be noticed, and whether it can
// be broken. Changes are kept in a draft and saved with one click, so typing doesn't send an action
// per key.
import { useEffect, useState } from "react";
import type { ItemTemplate } from "../../../shared/character.ts";
import { cleanThing, THING_KINDS, type MapThing, type ThingKind } from "../../../shared/mapThings.ts";
import { ANY_STAT, POPUP_STATS } from "../../../shared/popups.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "../../../shared/rewards.ts";
import { STORY_SUCCESS_AT_LEAST } from "../../../shared/ruleset.ts";
import type { MapInfo, MapItem, TableAction, TableState } from "../../../shared/types.ts";
import { exitsOf } from "../../../shared/worldMap.ts";
import { allMaps } from "./MapsList.tsx";
import { MapPicture } from "./MapLayers.tsx";
import { KEY_NAME_MAX, MAX_NEED, MAX_THING_HP } from "../../../shared/walls.ts";
import { useLibraryCollection } from "../../hiddenLibrary.ts";

type Draft = { thing?: MapThing; notice?: number; hp?: number };

const num = (v: string, max: number) => {
  const n = Math.round(Number(v));
  return v.trim() && Number.isFinite(n) && n > 0 ? Math.min(max, n) : undefined;
};

function Num({ label, value, max, onChange, hint, placeholder = "None" }: { label: string; value?: number; max: number; onChange: (n: number | undefined) => void; hint?: string; placeholder?: string }) {
  return (
    <label className="field" title={hint}>
      <span>{label}</span>
      <input type="number" min={1} max={max} value={value ?? ""} placeholder={placeholder} aria-label={label} onChange={(e) => onChange(num(e.target.value, max))} />
    </label>
  );
}

/** The reward item picker: reads the item library only while a searchable thing is being edited. */
function RewardItem({ gameId, thing, set }: { gameId: string; thing: MapThing; set: (patch: Partial<MapThing>) => void }) {
  const library = useLibraryCollection<ItemTemplate>(gameId, "items", true);
  const items = Object.entries(library ?? {})
    .filter(([, t]) => t.pending !== true)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  return (
    <div className="row wrap">
      <label className="field">
        <span>Item found</span>
        <select value={thing.itemId ?? ""} onChange={(e) => set({ itemId: e.target.value || undefined, itemName: library?.[e.target.value]?.name, count: thing.count ?? 1 })}>
          <option value="">{library === undefined ? "Loading…" : items.length ? "No item" : "No items in the library yet"}</option>
          {items.map(([id, t]) => (
            <option key={id} value={id}>
              {t.name || "Unnamed item"}
            </option>
          ))}
        </select>
      </label>
      {thing.itemId && <Num label="How many" value={thing.count ?? 1} max={MAX_DEAL_COUNT} onChange={(count) => set({ count: count ?? 1 })} />}
      <Num label="Ahn found" value={thing.ahn} max={MAX_AHN} onChange={(ahn) => set({ ahn })} />
    </div>
  );
}

/** Tick the hidden things and doors a search reveals or a lever works. */
function Links({ map, self, thing, set }: { map: MapInfo; self: string; thing: MapThing; set: (patch: Partial<MapThing>) => void }) {
  const doors = (map.walls ?? []).filter((w) => w.door && (thing.kind === "lever" || w.secret));
  const hidden = (map.items ?? []).filter((i) => i.hidden && i.id !== self);
  const links = new Set(thing.links ?? []);
  const flip = (id: string, on: boolean) => set({ links: on ? [...links, id] : [...links].filter((x) => x !== id) });
  if (!doors.length && !hidden.length) return <p className="muted small">{thing.kind === "lever" ? "Draw a door (or hide an asset or pin) to link it to this lever." : "Draw a secret door or hide an asset or pin to have this search reveal it."}</p>;
  return (
    <fieldset className="thing-links">
      <legend>{thing.kind === "lever" ? "Opens and shows" : "Also reveals"}</legend>
      {doors.map((w) => (
        <label key={w.id} className="me-check">
          <input type="checkbox" checked={links.has(w.id)} onChange={(e) => flip(w.id, e.target.checked)} /> {w.secret ? "Secret door" : "Door"} at {Math.round(Math.min(w.x1, w.x2))}, {Math.round(Math.min(w.y1, w.y2))}
        </label>
      ))}
      {hidden.map((i) => (
        <label key={i.id} className="me-check">
          <input type="checkbox" checked={links.has(i.id)} onChange={(e) => flip(i.id, e.target.checked)} /> {i.name || (i.kind === "pin" ? "Hidden pin" : "Hidden asset")}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * Where a portal leads: another spot on this map, or (an exit) a tile on another of the GM's maps.
 * The arrival tile is picked by clicking a small picture of the map, or typed.
 */
function PortalFields({
  map,
  item,
  thing,
  set,
  table,
  act,
  saved,
}: {
  map: MapInfo;
  item: MapItem;
  thing: MapThing;
  set: (patch: Partial<MapThing>) => void;
  table?: TableState;
  act?: (a: TableAction) => boolean;
  /** The draft matches what's saved (so an exit back can be added). */
  saved: boolean;
}) {
  const others = table ? allMaps(table).filter((m) => m.id !== map.id) : [];
  const target = thing.map ? others.find((m) => m.id === thing.map) : undefined;
  const dest: MapInfo = target ?? map;
  const pick = (e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.min(dest.width - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * dest.width)));
    const y = Math.min(dest.height - 1, Math.max(0, Math.floor(((e.clientY - r.top) / r.height) * dest.height)));
    set({ to: { x, y } });
  };
  // An exit back: on the other map, at the arrival tile, leading to this thing.
  const hasWayBack = !!target && exitsOf(target).some((i) => i.thing!.map === map.id);
  const addWayBack = () => {
    if (!target || !thing.to || !act) return;
    act({
      type: "addMapItem",
      mapId: target.id,
      item: {
        kind: "pin",
        x: thing.to.x + 0.5,
        y: thing.to.y + 0.5,
        name: `To ${map.name}`.slice(0, 60),
        thing: { kind: "portal", map: map.id, to: { x: Math.floor(item.x), y: Math.floor(item.y) } },
      },
    });
  };
  return (
    <>
      {others.length > 0 && (
        <label className="field">
          <span>Leads to</span>
          <select value={thing.map && target ? thing.map : ""} aria-label="Leads to" onChange={(e) => set({ map: e.target.value || undefined, to: undefined })}>
            <option value="">Another spot on this map</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name} (another map)
              </option>
            ))}
          </select>
        </label>
      )}
      {thing.map && !target && <p className="muted small">The map it led to was deleted. Pick another.</p>}
      {target && <p className="muted small">An exit: using it takes the whole party to {target.name}, where they arrive together. Players see only that it's a way through, not where it goes.</p>}
      <span className="muted small">{target ? `Arrive on ${target.name} at (click a tile)` : "Leads to (click a tile)"}</span>
      <div className="exit-arrive" onClick={pick} role="button" aria-label="Pick the tile it leads to" tabIndex={0}>
        <MapPicture map={dest} tokens={[]} />
        {thing.to && (
          <span
            className="exit-arrive-mark"
            style={{ left: `${(thing.to.x / dest.width) * 100}%`, top: `${(thing.to.y / dest.height) * 100}%`, width: `${100 / dest.width}%`, height: `${100 / dest.height}%` }}
          />
        )}
      </div>
      <div className="row wrap" title="The tile it leads to, counted from the map's top-left corner (0, 0), like an asset's X and Y">
        {(["x", "y"] as const).map((k) => (
          <label key={k} className="field">
            <span>Leads to {k.toUpperCase()}</span>
            <input
              type="number"
              min={0}
              max={(k === "x" ? dest.width : dest.height) - 1}
              value={thing.to?.[k] ?? ""}
              aria-label={`Leads to ${k.toUpperCase()}`}
              onChange={(e) => {
                const n = Math.round(Number(e.target.value));
                set({ to: { x: thing.to?.x ?? 0, y: thing.to?.y ?? 0, [k]: Number.isFinite(n) ? Math.max(0, n) : 0 } });
              }}
            />
          </label>
        ))}
      </div>
      {target && act && thing.to && !hasWayBack && (
        <button type="button" disabled={!saved} title={saved ? undefined : "Save first"} onClick={addWayBack}>
          Add an exit back from {target.name}
        </button>
      )}
      {target && hasWayBack && <p className="muted small">{target.name} has an exit back here.</p>}
    </>
  );
}

export function ThingEditor({
  gameId,
  map,
  item,
  onChange,
  table,
  act,
}: {
  gameId: string;
  map: MapInfo;
  item: MapItem;
  onChange: (patch: Partial<MapItem>) => void;
  /** The whole table, so a portal can lead to another map (an exit). */
  table?: TableState;
  act?: (a: TableAction) => boolean;
}) {
  const fromItem = (): Draft => ({ thing: item.thing, notice: item.notice, hp: item.hp });
  const [d, setD] = useState<Draft>(fromItem);
  // Follow undo, redo and changes from the table.
  useEffect(() => setD(fromItem()), [JSON.stringify([item.thing, item.notice, item.hp])]); // eslint-disable-line react-hooks/exhaustive-deps
  const thing = d.thing;
  const set = (patch: Partial<MapThing>) => setD({ ...d, thing: { ...(thing ?? { kind: "search" }), ...patch } });
  const kind = (k: ThingKind | "") => setD({ ...d, thing: k ? { kind: k, ...(k === "search" || k === "trap" ? { stat: "insight", need: STORY_SUCCESS_AT_LEAST } : {}) } : undefined });
  const dirty = JSON.stringify(fromItem()) !== JSON.stringify(d);
  const save = () =>
    onChange({
      // Sent as values that survive the trip: a missing thing is cleared with an empty one.
      thing: (thing ? cleanThing(thing) : { kind: "" }) as MapThing,
      notice: d.notice ?? 0,
      hp: d.hp ?? 0,
    });
  const textLabel = thing?.kind === "read" ? "What it says" : thing?.kind === "trap" ? "What happens" : "What they find";
  return (
    <section className="me-section thing-editor">
      <h4>Use</h4>
      <label className="field">
        <span>Players can</span>
        <select value={thing?.kind ?? ""} onChange={(e) => kind(e.target.value as ThingKind | "")} aria-label="What players can do with it">
          <option value="">Nothing (just a picture)</option>
          {THING_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}: {k.verb.toLowerCase()}
            </option>
          ))}
        </select>
      </label>
      {thing && <p className="muted small">{THING_KINDS.find((k) => k.key === thing.kind)?.hint}</p>}
      {thing && thing.kind !== "lever" && thing.kind !== "portal" && (
        <textarea aria-label={textLabel} placeholder={textLabel} value={thing.text ?? ""} maxLength={2000} onChange={(e) => set({ text: e.target.value })} />
      )}
      {thing?.kind === "read" && item.kind === "image" && (
        <label className="me-check">
          <input type="checkbox" checked={!!thing.image} onChange={(e) => set({ image: e.target.checked ? item.url : undefined })} /> Show its picture too
        </label>
      )}
      {(thing?.kind === "search" || thing?.kind === "trap") && (
        <div className="row wrap">
          <label className="field">
            <span>{thing.kind === "trap" ? "Save with" : "Story Roll"}</span>
            <select value={thing.need ? (thing.stat ?? "insight") : ""} onChange={(e) => set(e.target.value ? { stat: e.target.value, need: thing.need ?? STORY_SUCCESS_AT_LEAST } : { stat: undefined, need: undefined })}>
              <option value="">{thing.kind === "trap" ? "No save" : "No roll: found at once"}</option>
              {POPUP_STATS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
              <option value={ANY_STAT}>Any Stat (they pick)</option>
            </select>
          </label>
          {thing.need !== undefined && <Num label="Total needed" value={thing.need} max={MAX_NEED} onChange={(need) => set({ need: need ?? STORY_SUCCESS_AT_LEAST })} />}
        </div>
      )}
      {thing?.kind === "trap" && <Num label="Damage on a fail" value={thing.damage} max={MAX_THING_HP} onChange={(damage) => set({ damage })} />}
      {thing?.kind === "search" && (
        <>
          <RewardItem gameId={gameId} thing={thing} set={set} />
          <label className="me-check">
            <input type="checkbox" checked={!!thing.locked} onChange={(e) => set({ locked: e.target.checked ? true : undefined })} /> Locked
          </label>
          {thing.locked && (
            <label className="field" title="Anyone holding an item with this name opens it">
              <span>Key</span>
              <input value={thing.key ?? ""} maxLength={KEY_NAME_MAX} placeholder="Item name, e.g. Iron key" onChange={(e) => set({ key: e.target.value })} />
            </label>
          )}
        </>
      )}
      {(thing?.kind === "search" || thing?.kind === "lever") && <Links map={map} self={item.id} thing={thing} set={set} />}
      {thing?.kind === "portal" && <PortalFields map={map} item={item} thing={thing} set={set} table={table} act={act} saved={!dirty} />}
      {thing?.done && (
        <p className="muted small">
          {thing.kind === "search" ? "Searched already." : thing.kind === "trap" ? "Already set off." : thing.kind === "lever" ? "Pulled (its doors are open)." : ""}{" "}
          {thing.kind !== "lever" && (
            <button className="link" onClick={() => set({ done: undefined })}>
              {thing.kind === "trap" ? "Re-arm" : "Fill it again"}
            </button>
          )}
        </p>
      )}
      {item.hidden && <Num label="Noticed on Insight" value={d.notice} max={MAX_NEED} hint="When a player's character comes within 2 tiles, the GM screen offers to roll Insight against this. Empty: only you reveal it." onChange={(notice) => setD({ ...d, notice })} />}
      <Num label="Breakable, Health" value={d.hp} max={MAX_THING_HP} hint="Damage it from the GM screen's Secrets panel; at 0 it breaks (spilling what a search would find). Empty: it can't be broken." onChange={(hp) => setD({ ...d, hp })} />
      <div className="row">
        <button className="primary" disabled={!dirty} onClick={save}>
          Save
        </button>
        {dirty && <button onClick={() => setD(fromItem())}>Undo changes</button>}
      </div>
    </section>
  );
}
