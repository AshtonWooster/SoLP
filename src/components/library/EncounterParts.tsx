// Prepared encounters in the Campaign library (shared/encounters.ts): the editor on the library page
// (who's in it, where they stand, starting Effects, reinforcements, loot), the read view, and the GM
// screen's Place / Place and start combat.
import { TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import type { Character, ItemTemplate, NpcTemplate } from "../../../shared/character.ts";
import {
  characterCombatant,
  partyCombatants,
  refHealth,
  type Combatant,
  cleanEncounter,
  DIFFICULTIES,
  encounterDifficulty,
  encounterEnemies,
  encounterMap,
  encounterPlacement,
  encounterSize,
  ENCOUNTER_NOTES_MAX,
  MAX_GROUP_COUNT,
  MAX_GROUPS,
  MAX_ROUND,
  newGroup,
  type Difficulty,
  type Encounter,
  type EncounterGroup,
  type PlaceableTemplate,
} from "../../../shared/encounters.ts";
import type { StatFormulas } from "../../../shared/formulas.ts";
import type { LibraryEntry } from "../../../shared/library.ts";
import { linkInventory, maxResources, normalizeNpc, npcSpawnData } from "../../../shared/ruleset.ts";
import { BEHAVIOR_PRESETS, type Behavior, type BehaviorPreset } from "../../../shared/behavior.ts";
import { DryRunPanel } from "./DryRunPanel.tsx";
import type { TableAction, TableState } from "../../../shared/types.ts";
import { useCollection, useStatFormulas } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { useEffectLibrary } from "../effects/library.tsx";
import { NumberInput } from "../Fields.tsx";
import { type Entries, type PlayerName, updateEntry } from "./LibraryParts.tsx";
import { RewardTargets } from "../rewards/RewardTargets.tsx";
import { libraryLookup } from "./RollTableParts.tsx";
import { useLibraryCollection } from "../../hiddenLibrary.ts";

/** A template's preset, for a group that sets only its Difficulty. */
const normalizeNpcBehaviorPreset = (t: NpcTemplate | undefined): BehaviorPreset => (t ? normalizeNpc(t).behavior?.preset : undefined) ?? "balanced";

/** Colors that tell the groups apart on the map picker. */
const GROUP_COLORS = ["#d9534f", "#e0a34f", "#5bc0de", "#9b59b6", "#5cb85c", "#e67e22", "#1abc9c", "#c0392b"];

/** The GM's characters as placing needs them. */
export function placeable(templates: Record<string, NpcTemplate> | undefined, formulas: StatFormulas): Record<string, PlaceableTemplate> {
  return Object.fromEntries(
    Object.entries(templates ?? {}).map(([id, raw]) => {
      const t = normalizeNpc(raw);
      return [id, { rank: t.rank, spawn: npcSpawnData(t, formulas), passiveCost: characterCombatant(t).passiveCost, ...(t.behavior ? { behavior: t.behavior } : {}) }];
    }),
  );
}

export function DifficultyBadge({ level, guide = true }: { level: Difficulty; guide?: boolean }) {
  const d = DIFFICULTIES[level];
  return (
    <span className={`enc-difficulty enc-${level}`} title={`${d.hint}${guide ? " A guide from Rank, dice, Health and Passive Cost, not a rule." : ""}`}>
      {guide ? "Guide: " : ""}
      {d.label}
    </span>
  );
}

/** The table, read once, for the map picker (the library page doesn't follow the live table). */
function useTableOnce(gameId: string, skip = false): TableState | null | undefined {
  const [table, setTable] = useState<TableState | null>();
  useEffect(() => {
    if (skip) return;
    let live = true;
    getDoc(doc(db, "games", gameId, "table", "state"))
      .then((s) => live && setTable(s.exists() ? (s.data() as TableState) : null))
      .catch(() => live && setTable(null));
    return () => {
      live = false;
    };
  }, [gameId, skip]);
  return table;
}

/** The GM's editor for an encounter. Saves through `onChange` (the entry editor debounces). */
export function EncounterEditor({
  gameId,
  id,
  entry,
  entries,
  onChange,
  liveTable,
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  onChange: (e: Encounter) => void;
  /** The live table, on the GM screen: no need to read the saved one. */
  liveTable?: TableState;
}) {
  const [enc, setEnc] = useState<Encounter>(() => cleanEncounter(entry.encounter));
  useEffect(() => setEnc(cleanEncounter(entry.encounter)), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [active, setActive] = useState<string>();
  const templates = useCollection<NpcTemplate>(`games/${gameId}/enemies`);
  const characters = useCollection<Character>(`games/${gameId}/characters`);
  const items = useLibraryCollection<ItemTemplate>(gameId, "items", true);
  const effects = useEffectLibrary(gameId, true);
  const formulas = useStatFormulas(gameId);
  const savedTable = useTableOnce(gameId, !!liveTable);
  const table = liveTable ?? savedTable;
  const ready = useMemo(() => placeable(templates, formulas), [templates, formulas]);

  const update = (next: Encounter) => {
    setEnc(next);
    onChange(next);
  };
  const setGroup = (gid: string, patch: Partial<EncounterGroup>) => update({ ...enc, groups: enc.groups.map((g) => (g.id === gid ? { ...g, ...patch } : g)) });

  const npcList = Object.entries(templates ?? {}).sort((a, b) => a[1].name.localeCompare(b[1].name));
  const statusEffects = Object.entries(effects)
    .filter(([, d]) => d.kind === "status")
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const itemList = Object.entries(items ?? {})
    .filter(([, it]) => !it.pending)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const tables = Object.entries(entries)
    .filter(([, e]) => e.kind === "table")
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
  const maps = table ? [{ id: table.map.id ?? "", name: `${table.map.name} (on the table now)` }, ...Object.values(table.maps ?? {}).map((m) => ({ id: m.id, name: m.name }))] : [];
  const map = table ? encounterMap(table, enc.mapId) : undefined;
  const party = partyCombatants(characters, formulas);
  const guide = encounterDifficulty(encounterEnemies(enc, ready), party, refHealth(formulas));
  const size = encounterSize(enc);
  const color = (gid: string) => GROUP_COLORS[enc.groups.findIndex((g) => g.id === gid) % GROUP_COLORS.length];
  const reward = enc.reward ?? {};
  const setReward = (patch: Partial<NonNullable<Encounter["reward"]>>) => {
    const next = { ...reward, ...patch };
    for (const k of Object.keys(next) as (keyof typeof next)[]) if (next[k] === undefined || next[k] === 0 || next[k] === "") delete next[k];
    update({ ...enc, reward: Object.keys(next).length ? next : undefined });
  };

  /** Click a tile: the active group's copy goes there (or comes off, if one's there). */
  const pick = (x: number, y: number) => {
    const g = enc.groups.find((x) => x.id === active);
    if (!g) return;
    const at = g.positions.findIndex((p) => p.x === x && p.y === y);
    if (at >= 0) return setGroup(g.id, { positions: g.positions.filter((_, i) => i !== at) });
    const positions = [...g.positions, { x, y }];
    setGroup(g.id, { positions: positions.slice(-g.count) });
  };

  return (
    <div className="enc-editor">
      <div className="row wrap enc-head">
        <span className="muted small">
          {size.now} at the start{size.later ? `, ${size.later} as reinforcements` : ""}
        </span>
        {guide && <DifficultyBadge level={guide.level} />}
        {guide && (
          <span className="muted small enc-reason" title="Both sides weighed the same way: Rank (Rank 9 counts 1, each Rank up counts 1 more), times how big their dice are, their Health for their Rank, and their Passives' Cost. A guide, not a rule; players never see it.">
            {guide.reason}
          </span>
        )}
      </div>

      <ol className="plain enc-groups">
        {enc.groups.map((g) => {
          const t = templates?.[g.templateId];
          return (
            <li key={g.id} className={"enc-group" + (active === g.id ? " active" : "")} style={{ ["--group" as string]: color(g.id) }}>
              <div className="row enc-group-main">
                <span className="enc-swatch" aria-hidden />
                <select
                  aria-label="Character"
                  value={g.templateId}
                  onChange={(e) => {
                    const nt = templates?.[e.target.value];
                    if (nt) setGroup(g.id, { templateId: e.target.value, name: nt.name });
                  }}
                >
                  {!t && <option value={g.templateId}>{g.name} (deleted)</option>}
                  {npcList.map(([tid, nt]) => (
                    <option key={tid} value={tid}>
                      {nt.name}
                    </option>
                  ))}
                </select>
                <label className="inline small">
                  ×
                  <NumberInput label="How many" value={g.count} min={1} max={MAX_GROUP_COUNT} onChange={(n) => { const count = Math.max(1, Math.min(MAX_GROUP_COUNT, Math.round(n))); setGroup(g.id, { count, positions: g.positions.slice(0, count) }); }} />
                </label>
                <button type="button" className="icon danger" aria-label="Remove group" onClick={() => update({ ...enc, groups: enc.groups.filter((x) => x.id !== g.id) })}>
                  <X aria-hidden="true" />
                </button>
              </div>
              <div className="row wrap enc-group-more">
                <label className="inline small" title="Reinforcements: they arrive at the start of this round of combat. 1: with the rest.">
                  Arrives on round
                  <NumberInput label="Round" value={g.round ?? 1} min={1} max={MAX_ROUND} onChange={(n) => setGroup(g.id, { round: Math.round(n) >= 2 ? Math.min(MAX_ROUND, Math.round(n)) : undefined })} />
                </label>
                <label className="inline small" title="How the Enemy autopilot plays this group in this encounter">
                  Plays like
                  <select aria-label="How this group plays" value={g.behavior?.preset ?? ""} onChange={(e) => setGroup(g.id, { behavior: e.target.value ? { ...(g.behavior ?? {}), preset: e.target.value as BehaviorPreset } : undefined })}>
                    <option value="">Its template's way</option>
                    {BEHAVIOR_PRESETS.map((p) => (
                      <option key={p.value} value={p.value}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="inline small" title="How often the autopilot picks a lesser idea on purpose for this group">
                  Difficulty
                  <select aria-label="This group's Difficulty" value={g.behavior?.difficulty ?? ""} onChange={(e) => {
                    const d = e.target.value === "" ? undefined : Number(e.target.value);
                    const base: Behavior = { ...(g.behavior ?? { preset: normalizeNpcBehaviorPreset(t) }) };
                    if (d === undefined) delete base.difficulty;
                    else base.difficulty = d;
                    const empty = !g.behavior?.preset && d === undefined;
                    setGroup(g.id, { behavior: empty ? undefined : base });
                  }}>
                    <option value="">Its template's</option>
                    <option value={10}>Sharp</option>
                    <option value={7}>Fair</option>
                    <option value={4}>Gentle</option>
                  </select>
                </label>
                <label className="inline small" title="The combat team its copies join when placed, by name. A game with no team by that name gets one (fighting every other team). Empty: the Enemies.">
                  Joins team
                  <input
                    type="text"
                    className="enc-team"
                    aria-label="Team this group joins"
                    placeholder="Enemies"
                    maxLength={40}
                    defaultValue={g.team ?? ""}
                    onBlur={(e) => (e.target.value.trim() || undefined) !== g.team && setGroup(g.id, { team: e.target.value.trim() || undefined })}
                  />
                </label>
                <label className="inline small" title="Only you see them until they join combat">
                  <input type="checkbox" checked={!!g.hidden} onChange={(e) => setGroup(g.id, { hidden: e.target.checked || undefined })} />
                  Hidden
                </label>
                <button type="button" className={"small" + (active === g.id ? " on" : "")} aria-pressed={active === g.id} onClick={() => setActive(active === g.id ? undefined : g.id)}>
                  {active === g.id ? "Done placing" : `Place on map (${g.positions.length}/${g.count})`}
                </button>
              </div>
              <div className="row wrap enc-effects">
                {(g.effects ?? []).map((ef) => (
                  <span key={ef.defId} className="chip enc-effect">
                    {ef.name}
                    <NumberInput label={`${ef.name} stacks`} value={ef.count} min={1} max={99} onChange={(n) => setGroup(g.id, { effects: g.effects!.map((x) => (x.defId === ef.defId ? { ...x, count: Math.max(1, Math.min(99, Math.round(n))) } : x)) })} />
                    <button type="button" className="link" aria-label={`Remove ${ef.name}`} onClick={() => setGroup(g.id, { effects: g.effects!.filter((x) => x.defId !== ef.defId) })}>
                      <X aria-hidden="true" />
                    </button>
                  </span>
                ))}
                <select
                  aria-label="Add a starting Effect"
                  value=""
                  onChange={(e) => {
                    const d = effects[e.target.value];
                    if (d && !(g.effects ?? []).some((x) => x.defId === e.target.value)) setGroup(g.id, { effects: [...(g.effects ?? []), { defId: e.target.value, name: d.name, count: 1 }] });
                  }}
                >
                  <option value="">+ Starting Effect</option>
                  {statusEffects.map(([did, d]) => (
                    <option key={did} value={did}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </li>
          );
        })}
      </ol>
      {enc.groups.length < MAX_GROUPS && (
        <select
          aria-label="Add a character"
          value=""
          onChange={(e) => {
            const t = templates?.[e.target.value];
            if (!t) return;
            const g = newGroup(e.target.value, t.name);
            update({ ...enc, groups: [...enc.groups, g] });
          }}
        >
          <option value="">{npcList.length ? "+ Add a character" : "Make characters under Manage first"}</option>
          {npcList.map(([tid, t]) => (
            <option key={tid} value={tid}>
              {t.name}
            </option>
          ))}
        </select>
      )}

      <section className="enc-map">
        <label className="inline small">
          Map
          <select value={enc.mapId ?? ""} onChange={(e) => update({ ...enc, mapId: e.target.value || undefined })}>
            <option value="">Whichever map is on the table</option>
            {maps
              .filter((m) => m.id)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </label>
        {map ? (
          <>
            <p className="muted small">
              {active ? "Click tiles to place the highlighted group; click one again to clear it." : "Copies without a spot go on free tiles on the right. Pick Place on map on a group to choose."}
            </p>
            <MapPicker width={map.width} height={map.height} groups={enc.groups} color={color} active={active} onPick={pick} taken={map.taken} />
          </>
        ) : (
          <p className="muted small">{table === undefined ? "Loading your maps…" : "Make a map first to choose where they stand."}</p>
        )}
      </section>

      <section className="enc-reward">
        <h4>When combat ends</h4>
        <div className="row wrap">
          <label className="inline small">
            Item
            <select
              value={reward.itemId ?? ""}
              onChange={(e) => {
                const it = items?.[e.target.value];
                setReward(it ? { itemId: e.target.value, itemName: it.name, count: reward.count ?? 1 } : { itemId: undefined, itemName: undefined, count: undefined });
              }}
            >
              <option value="">None</option>
              {reward.itemId && !items?.[reward.itemId] && <option value={reward.itemId}>{reward.itemName} (deleted)</option>}
              {itemList.map(([iid, it]) => (
                <option key={iid} value={iid}>
                  {it.name}
                </option>
              ))}
            </select>
            {reward.itemId && (
              <>
                ×<NumberInput label="Count" value={reward.count ?? 1} min={1} max={99} onChange={(n) => setReward({ count: Math.max(1, Math.min(99, Math.round(n))) })} />
              </>
            )}
          </label>
          <label className="inline small">
            Ahn
            <NumberInput label="Ahn" value={reward.ahn ?? 0} min={0} onChange={(n) => setReward({ ahn: Math.max(0, Math.round(n)) || undefined })} />
          </label>
          <label className="inline small">
            Roll on
            <select value={reward.tableId ?? ""} onChange={(e) => setReward({ tableId: e.target.value || undefined })}>
              <option value="">No table</option>
              {tables.map(([tid, t]) => (
                <option key={tid} value={tid}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="inline small">
          <input type="checkbox" checked={!!reward.pile} onChange={(e) => setReward({ pile: e.target.checked || undefined })} />
          One loot pile the party splits
        </label>
        <p className="muted small">
          {reward.pile
            ? "When you end the combat that follows placing it, the players get one pile to pick from, once. Ahn is split evenly."
            : "Each player gets it in a popup, once, when you end the combat that follows placing it."}{" "}
          You can change who gets it, and how, when you place it from the GM screen.
        </p>
      </section>

      <DryRunPanel
        gameId={gameId}
        enc={enc}
        ready={ready}
        party={Object.entries(characters ?? {}).map(([uid, c]) => ({ uid, c: linkInventory(c, items) }))}
        effects={effects}
        profile={(c) => ({ name: c.name || "Player", max: maxResources(c, formulas), justice: c.primary.justice, resistances: c.armor?.resistances, staggerResistances: c.armor?.staggerResistances })}
        table={table ?? undefined}
      />

      <label className="enc-notes">
        <span className="small muted">Notes for you: tactics, what they want</span>
        <textarea value={enc.notes ?? ""} maxLength={ENCOUNTER_NOTES_MAX} rows={3} onChange={(e) => update({ ...enc, notes: e.target.value || undefined })} />
      </label>
    </div>
  );
}

function MapPicker({
  width,
  height,
  groups,
  color,
  active,
  onPick,
  taken,
}: {
  width: number;
  height: number;
  groups: EncounterGroup[];
  color: (gid: string) => string;
  active?: string;
  onPick: (x: number, y: number) => void;
  taken: { x: number; y: number; side?: string }[];
}) {
  const at = new Map<string, { gid: string; n: number }>();
  for (const g of groups) g.positions.forEach((p, i) => at.set(`${p.x},${p.y}`, { gid: g.id, n: i + 1 }));
  const others = new Set(taken.filter((t) => t.side === "player").map((t) => `${t.x},${t.y}`));
  const cell = Math.max(10, Math.min(26, Math.floor(420 / Math.max(width, height))));
  return (
    <div className="enc-picker" style={{ gridTemplateColumns: `repeat(${width}, ${cell}px)`, gridAutoRows: `${cell}px` }} role="grid" aria-label="Where they stand">
      {Array.from({ length: width * height }, (_, i) => {
        const x = i % width;
        const y = Math.floor(i / width);
        const here = at.get(`${x},${y}`);
        return (
          <button
            key={i}
            type="button"
            className={"enc-tile" + (here ? " set" : "") + (here && here.gid === active ? " active" : "") + (others.has(`${x},${y}`) ? " party" : "")}
            style={here ? { background: color(here.gid) } : undefined}
            disabled={!active}
            aria-label={`Tile ${x + 1}, ${y + 1}`}
            onClick={() => onPick(x, y)}
          >
            {here ? here.n : ""}
          </button>
        );
      })}
    </div>
  );
}

/** The read view of an encounter. */
export function EncounterView({ entry, entries }: { entry: LibraryEntry; entries?: Entries }) {
  const enc = cleanEncounter(entry.encounter);
  const r = enc.reward;
  return (
    <div className="enc-view">
      {enc.groups.length ? (
        <ul className="plain">
          {enc.groups.map((g) => (
            <li key={g.id}>
              <strong>
                {g.count} × {g.name}
              </strong>
              {g.round ? <span className="muted small"> · arrives on round {g.round}</span> : null}
              {g.hidden ? <span className="muted small"> · hidden</span> : null}
              {g.effects?.length ? <span className="muted small"> · {g.effects.map((e) => `${e.count} ${e.name}`).join(", ")}</span> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No one in it yet.</p>
      )}
      {r && (
        <p className="small">
          Spoils:{" "}
          {[r.itemId && `${r.count ?? 1} ${r.itemName}`, r.ahn && `${r.ahn} Ahn`, r.tableId && `a roll on ${entries?.[r.tableId]?.name ?? "a deleted table"}`].filter(Boolean).join(", ")}
        </p>
      )}
      {enc.notes && <p className="enc-notes-view">{enc.notes}</p>}
    </div>
  );
}

/**
 * The encounter editor inside the GM screen's library menu, so the GM can change a fight while the
 * game runs. Saves a moment after the last change, like the library page.
 */
export function GmEncounterEdit({ gameId, id, entry, entries, table }: { gameId: string; id: string; entry: LibraryEntry; entries: Entries; table: TableState }) {
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pending = useRef<Encounter | undefined>(undefined);
  const flush = async () => {
    clearTimeout(timer.current);
    const next = pending.current;
    pending.current = undefined;
    if (!next) return;
    try {
      await updateEntry(gameId, id, { encounter: next });
      setStatus("Saved");
    } catch (err) {
      setStatus(friendlyError(err));
    }
  };
  // Save what's left when the menu closes or another entry opens.
  useEffect(() => () => void flush(), [id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="enc-gm-edit">
      <span className={"save-state" + (status === "Saved" ? " saved" : "")} role="status">
        {status}
      </span>
      <EncounterEditor
        gameId={gameId}
        id={id}
        entry={entry}
        entries={entries}
        liveTable={table}
        onChange={(e) => {
          pending.current = e;
          setStatus("Saving…");
          clearTimeout(timer.current);
          timer.current = setTimeout(() => void flush(), 600);
        }}
      />
    </div>
  );
}

/** The GM screen's library menu, on an encounter: place it, or place it and start combat. */
export function GmEncounterPlacer({
  gameId,
  id,
  entry,
  entries,
  table,
  templates,
  party,
  act,
  players = [],
}: {
  gameId: string;
  id: string;
  entry: LibraryEntry;
  entries: Entries;
  table: TableState;
  templates: Record<string, NpcTemplate> | undefined;
  party: Combatant[];
  act: (a: TableAction) => boolean;
  /** For picking who gets the spoils. */
  players?: PlayerName[];
}) {
  const formulas = useStatFormulas(gameId);
  const ready = useMemo(() => placeable(templates, formulas), [templates, formulas]);
  const [done, setDone] = useState("");
  const enc = cleanEncounter(entry.encounter);
  const [rewardTo, setRewardTo] = useState<string[]>([]);
  const [pileChoice, setPile] = useState<boolean>();
  const pile = pileChoice ?? !!enc.reward?.pile;
  const plan = encounterPlacement(enc, { entryId: id, name: entry.name, table, templates: ready, lookup: libraryLookup(entries), party, refHp: refHealth(formulas) });
  const size = encounterSize(enc);
  const placed = table.encounter;
  const onThisMap = plan.map.current;
  const place = (startCombat: boolean) => {
    const { action } = encounterPlacement(enc, { entryId: id, name: entry.name, table, templates: ready, lookup: libraryLookup(entries), party, refHp: refHealth(formulas), startCombat, rewardTo, pile });
    if (act(action)) setDone(startCombat ? "Placed. Combat has started." : onThisMap ? "Placed on the map." : `Placed on ${plan.map.name}. It's there when you switch to it.`);
  };
  if (!templates) return <p className="muted small">Loading your characters…</p>;
  return (
    <div className="enc-place">
      <p className="small">
        {size.now} on {plan.map.name}
        {size.later ? `, ${size.later} more as reinforcements` : ""}. {plan.difficulty && <DifficultyBadge level={plan.difficulty} />}
      </p>
      {enc.reward && players.length > 0 && (
        <details className="enc-spoils">
          <summary className="small">
            Spoils: {pile ? "one loot pile" : "the whole reward each"}, to {rewardTo.length ? rewardTo.map((u) => players.find((p) => p.uid === u)?.name ?? "a player").join(", ") : "everyone"}
          </summary>
          <RewardTargets players={players} to={rewardTo} setTo={setRewardTo} pile={pile} setPile={setPile} />
        </details>
      )}
      {plan.missing.length > 0 && <p className="small enc-warn"><TriangleAlert aria-hidden="true" /> Left out (character deleted): {plan.missing.join(", ")}.</p>}
      <div className="row wrap">
        <button type="button" className="big-button" disabled={!plan.action.spawns.length} onClick={() => place(false)}>
          Place
        </button>
        <button
          type="button"
          className="big-button"
          disabled={!plan.action.spawns.length || !!table.combat || !onThisMap}
          title={table.combat ? "Combat is already running: Place adds them to it." : !onThisMap ? "Switch to the encounter's map to start combat there." : "Places them, then starts combat with them and the players' characters"}
          onClick={() => place(true)}
        >
          Place and start combat
        </button>
      </div>
      {done && (
        <p className="muted small" role="status">
          {done}
        </p>
      )}
      {placed && (
        <p className="muted small">
          {placed.name}
          {placed.waiting.length ? `: ${placed.waiting.length} reinforcement${placed.waiting.length === 1 ? "" : "s"} waiting` : ""}
          {placed.reward || placed.rewardTables ? `${placed.waiting.length ? "; " : ": "}spoils pay when combat ends` : ""}.{" "}
          <button type="button" className="link small" onClick={() => act({ type: "clearEncounter" }) && setDone("Dropped the waiting reinforcements and spoils.")}>
            Drop the plan
          </button>
        </p>
      )}
    </div>
  );
}
