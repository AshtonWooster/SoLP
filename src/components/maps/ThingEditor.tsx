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
import type { MapInfo, MapItem } from "../../../shared/types.ts";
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

export function ThingEditor({ gameId, map, item, onChange }: { gameId: string; map: MapInfo; item: MapItem; onChange: (patch: Partial<MapItem>) => void }) {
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
      {thing?.kind === "portal" && (
        <div className="row wrap" title="The tile it leads to, counted from the map's top-left corner (0, 0), like an asset's X and Y">
          {(["x", "y"] as const).map((k) => (
            <label key={k} className="field">
              <span>Leads to {k.toUpperCase()}</span>
              <input
                type="number"
                min={0}
                max={(k === "x" ? map.width : map.height) - 1}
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
      )}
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
