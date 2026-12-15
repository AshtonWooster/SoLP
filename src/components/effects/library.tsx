// The game's effect library as character sheets and Page editors use it: Passives, Proficiencies and
// Dice effects are picked from menus of the shared library instead of typed on each sheet.
import { stackPassives } from "../../../shared/passiveStacks.ts";
import { StackCount } from "../StackCount.tsx";
import { X } from "lucide-react";
import { createContext, Fragment, useContext, useEffect, useMemo, useRef, useState } from "react";
import { EffectTip } from "./EffectTip.tsx";
import { collection, doc, setDoc } from "firebase/firestore";
import type { Character, Dice, Page, Passive, Proficiency } from "../../../shared/character.ts";
import { MAX_PAGE_EFFECTS } from "../../../shared/ruleset.ts";
import type { GameDoc } from "../../../shared/types.ts";
import {
  canPick,
  canRankUp,
  emptyStatFilter,
  picksUsed,
  proficiencyPaths,
  rankOf,
  ROMAN,
  matchesStatFilter,
  neededBy,
  pickedIds,
  statLabel,
  unmetRequirements,
  type StatFilter,
} from "../../../shared/proficiencies.ts";
import {
  blankEffect,
  builtInEffectsOn,
  cleanEffect,
  effectLibrary,
  EFFECT_KINDS,
  isLive,
  PASSIVE_SLOTS,
  passiveFits,
  slotPassive,
  slotProficiency,
  type EffectDef,
  type EffectKind,
  type PassiveSlot,
} from "../../../shared/effects.ts";
import { useCollection, useDoc } from "../../api.ts";
import { db, friendlyError } from "../../firebase.ts";
import { Overlay } from "../player/Overlay.tsx";
import { EffectBuilder, effectText } from "./EffectBuilder.tsx";
import { type NodeState, ProficiencyTree, StatFilterBar, TreeLegend } from "./ProficiencyTree.tsx";
import { StableLabel } from "../StableLabel.tsx";
import { ConfirmButton } from "../ConfirmButton.tsx";
import { useLibraryCollection } from "../../hiddenLibrary.ts";
import { effectsByWhen, matchesSearch } from "../../../shared/pageDesigner.ts";
import { BrowseButton } from "./EffectBrowser.tsx";

export interface LibraryValue {
  gameId: string;
  /** Built-in effects plus the game's own, by id. */
  library: Record<string, EffectDef>;
  uid: string;
  isGm: boolean;
  /** The GM, or a player whose GM turned on "Players can create effects": their effects work without approval. */
  autoApprove: boolean;
  /** The Game setting "Approve changes to the Proficiency tree": a player's new Proficiency waits for the GM. */
  approveProficiencies?: boolean;
}

/** The effect library, for editors deep in a character sheet or Page. */
export const EffectLibraryContext = createContext<LibraryValue | null>(null);
export const useLibrary = () => useContext(EffectLibraryContext);

/**
 * A game's effect library: the game's own effects by id, plus the built-in ones in a game from before
 * they were taken out (builtInEffectsOn). The GM's also has the entries hidden from players
 * (shared/hiddenLibrary.ts). The game doc is one every screen here already listens to, so the
 * Firestore SDK shares that listener: no extra reads.
 */
export function useEffectLibrary(gameId: string | null, isGm = false): Record<string, EffectDef> {
  const own = useLibraryCollection<EffectDef>(gameId, "effects", isGm);
  const game = useDoc<GameDoc>(gameId ? `games/${gameId}` : null);
  const builtIns = builtInEffectsOn(game.data);
  return useMemo(() => effectLibrary(own, builtIns), [own, builtIns]);
}

/** The context value for a screen: the library, and who's using it. */
export function useLibraryValue(gameId: string, uid: string | undefined, isGm: boolean, autoApprove = isGm, approveProficiencies = false): LibraryValue {
  const library = useEffectLibrary(gameId || null, isGm);
  return useMemo(
    () => ({ gameId, library, uid: uid ?? "", isGm, autoApprove: isGm || autoApprove, approveProficiencies }),
    [gameId, library, uid, isGm, autoApprove, approveProficiencies],
  );
}

/** Whether a player's change to this entry waits for the GM under "Approve changes to the Proficiency tree". */
export const treeApproval = (lib: Pick<LibraryValue, "isGm" | "approveProficiencies">, kind: EffectKind) => !lib.isGm && !!lib.approveProficiencies && kind === "proficiency";

/**
 * Adds an entry to the game's library (a player's is marked as theirs, and waits for the GM's
 * approval unless the GM turned on "Players can create effects"). Returns its id.
 */
export async function addToLibrary(lib: LibraryValue, def: EffectDef): Promise<string> {
  const ref = doc(collection(db, "games", lib.gameId, "effects"));
  const pending = treeApproval(lib, def.kind);
  const clean = cleanEffect({ ...def, updatedAt: Date.now(), ...(lib.isGm ? {} : { createdBy: lib.uid, approved: lib.autoApprove && !pending, pending }) });
  if (!lib.isGm) clean.approved = lib.autoApprove && !pending;
  await setDoc(ref, clean);
  return ref.id;
}

const kindInfo = (kind: EffectKind) => EFFECT_KINDS.find((k) => k.value === kind)!;
const automated = (d: EffectDef) => d.rules.length > 0;

/** The library entries of one kind, by name. */
export function entriesOf(library: Record<string, EffectDef>, kind: EffectKind) {
  return Object.entries(library)
    .filter(([, d]) => d.kind === kind)
    .sort((a, b) => a[1].name.localeCompare(b[1].name));
}

const NEW = "__new__";

/** Makes a new library entry in a popup, right where it's being slotted, then slots it. */
export function NewEffectPopup({
  kind,
  slot,
  onCreated,
  onClose,
}: {
  kind: EffectKind;
  /** A new Passive made where it's being slotted is for that gear. */
  slot?: PassiveSlot;
  onCreated: (id: string, library: Record<string, EffectDef>) => void;
  onClose: () => void;
}) {
  const lib = useLibrary()!;
  const [def, setDef] = useState<EffectDef>(() => blankEffect(kind, slot));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const info = kindInfo(kind);
  return (
    <Overlay title={`New ${info.label}`} onClose={onClose}>
      <EffectBuilder
        def={def}
        library={lib.library}
        onChange={(d) => setDef({ ...d, kind, ...(slot ? { slot } : {}) })}
        lockSlot={!!slot}
        footer={
          <>
            {error && <span className="error small">{error}</span>}
            <button type="button" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="chip go"
              disabled={busy || !def.name.trim() || (kind === "passive" && !def.slot)}
              onClick={async () => {
                setBusy(true);
                try {
                  const id = await addToLibrary(lib, def);
                  onCreated(id, { ...lib.library, [id]: def });
                  onClose();
                } catch (err) {
                  setError(friendlyError(err));
                  setBusy(false);
                }
              }}
            >
              <StableLabel labels={[`Add ${info.label}`, "Adding…"]} show={busy ? 1 : 0} />
            </button>
          </>
        }
      />
      <p className="muted small">
        It goes in the game's effect library too, so everyone can use it.
        {treeApproval(lib, kind) ? " Your GM approves it before anyone can pick it." : lib.autoApprove ? "" : " An automated one works at the table once your GM approves it."}
      </p>
    </Overlay>
  );
}

/** A menu of the library's entries of one kind; its last option makes a new one right here. */
function LibrarySelect({
  kind,
  label,
  onPick,
  disabled,
  exclude = [],
  selectRef,
  slot,
}: {
  kind: EffectKind;
  label: string;
  /** Passives: only those made for this gear (or older ones made for nothing in particular). */
  slot?: PassiveSlot;
  selectRef?: React.Ref<HTMLSelectElement>;
  /** With the library as it is now, including an entry just made here. */
  onPick: (id: string, library: Record<string, EffectDef>) => void;
  disabled?: boolean;
  exclude?: string[];
}) {
  const lib = useLibrary()!;
  const [making, setMaking] = useState(false);
  const list = entriesOf(lib.library, kind).filter(([id, d]) => !exclude.includes(id) && !d.pending && (!slot || passiveFits(d, slot)));
  return (
    <div className="library-pick row wrap">
      <select
        ref={selectRef}
        aria-label={label}
        className="piece add"
        value=""
        disabled={disabled}
        onChange={(e) => {
          if (e.target.value === NEW) setMaking(true);
          else if (e.target.value) onPick(e.target.value, lib.library);
        }}
      >
        <option value="">{label}</option>
        {list.map(([id, d]) => (
          <option key={id} value={id}>
            {d.name || "Unnamed"}
            {kind === "passive" ? ` (cost ${d.cost ?? 0}${d.slot ? "" : ", any gear"})` : ""}
            {automated(d) ? (isLive(d) ? " · automated" : " · waiting for approval") : ""}
          </option>
        ))}
        {/* A practice draft in a Learn lesson has no game to save a new entry to. */}
        {lib.gameId && <option value={NEW}>+ New {kindInfo(kind).label}…</option>}
      </select>
      {making && <NewEffectPopup kind={kind} slot={slot} onCreated={onPick} onClose={() => setMaking(false)} />}
    </div>
  );
}

/**
 * "+ Effect": a searchable menu of the library's Dice effects, grouped by when they fire, with "Make a
 * new one" at the bottom (it opens the effect editor right here, then slots what it makes). Used on a
 * Page's dice and On Use, where the list is long enough that a plain menu is hard to read.
 */
export function EffectPicker({ label, exclude = [], onPick }: { label: string; exclude?: string[]; onPick: (id: string, library: Record<string, EffectDef>) => void }) {
  const lib = useLibrary()!;
  const [open, setOpen] = useState(false);
  const [making, setMaking] = useState(false);
  const [search, setSearch] = useState("");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const list = entriesOf(lib.library, "die").filter(([id, d]) => !exclude.includes(id) && !d.pending && matchesSearch(d, search));
  const groups = effectsByWhen(list);
  const pick = (id: string) => {
    onPick(id, lib.library);
    setOpen(false);
    setSearch("");
  };
  return (
    <div className="effect-picker" ref={box} onKeyDown={(e) => e.key === "Escape" && open && (e.stopPropagation(), setOpen(false))}>
      <button type="button" className="chip add" aria-label={label} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
        + Effect
      </button>
      {open && (
        <div className="effect-picker-pop" role="dialog" aria-label={label}>
          <input type="search" autoFocus aria-label="Search Dice effects" placeholder="Search Dice effects…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="effect-picker-list">
            {groups.map((g) => (
              <div key={g.label} role="group" aria-label={g.label}>
                <div className="effect-picker-group">{g.label}</div>
                {g.items.map(([id, d]) => (
                  <button key={id} type="button" className="effect-picker-opt" onClick={() => pick(id)} title={effectText(d, lib.library) || d.note || undefined}>
                    <span>{d.name || "Unnamed"}</span>
                    <small className="muted">{automated(d) ? (isLive(d) ? effectText(d, lib.library) : "Waiting for approval") : d.note || "Written only"}</small>
                  </button>
                ))}
              </div>
            ))}
            {groups.length === 0 && <p className="muted small">{search ? "Nothing matches." : "No Dice effects in the library yet."}</p>}
          </div>
          {/* A practice draft in a Learn lesson has no game to save a new entry to. */}
          {lib.gameId && (
            <div className="effect-picker-foot">
              <button type="button" className="small" onClick={() => setMaking(true)}>
                Make a new one
              </button>
              <span className="muted small">It's slotted here once it's saved.</span>
            </div>
          )}
        </div>
      )}
      {making && (
        <NewEffectPopup
          kind="die"
          onCreated={(id, library) => {
            onPick(id, library);
            setOpen(false);
          }}
          onClose={() => setMaking(false)}
        />
      )}
    </div>
  );
}

/** One slotted entry: name, cost, what it does, and whether it's automated. */
function SlotRow({
  name,
  count = 1,
  cost,
  rank,
  text,
  def,
  unmet,
  onRemove,
  removeHint,
  onSave,
  disabled,
}: {
  name: string;
  /** Copies of this Passive slotted here: more than one shows a stack count. */
  count?: number;
  cost?: number;
  /** Proficiency ranks: its rank, shown as II or III. */
  rank?: number;
  text: string;
  def?: EffectDef;
  /** Proficiencies: requirements this character doesn't meet. Passives: it's made for other gear. */
  unmet?: string[];
  onRemove: () => void;
  /** Removing it breaks something (e.g. a Proficiency others need): it asks first, with this note. */
  removeHint?: string;
  onSave?: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="slot-row">
      <div className="row-between">
        <strong>
          {name || "Unnamed"}
          {rank && rank > 1 ? <span className="chip static prof-rank"> {ROMAN[rank - 1]}</span> : null}
          <StackCount count={count} />
        </strong>
        <span className="row">
          {def && automated(def) && <span className={"chip static" + (isLive(def) ? " ok" : " warn")}>{isLive(def) ? "Automated" : "Waiting for approval"}</span>}
          {cost != null && <span className="chip static">{count > 1 ? `Cost ${cost} each` : `Cost ${cost}`}</span>}
          {removeHint ? (
            <ConfirmButton className="icon" confirmLabel="Remove?" confirmHint={removeHint} ms={4000} aria-label={`Remove ${count > 1 ? "one " : ""}${name || "it"}`} disabled={disabled} onConfirm={onRemove}>
              <X aria-hidden="true" />
            </ConfirmButton>
          ) : (
            <button type="button" className="icon" aria-label={`Remove ${count > 1 ? "one " : ""}${name || "it"}`} title={count > 1 ? "Remove one stack" : undefined} disabled={disabled} onClick={onRemove}>
              <X aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
      {text && <p className="muted small slot-text">{text}</p>}
      {unmet && unmet.length > 0 && <p className="warn-text small">{unmet.join(" · ")}</p>}
      {onSave && (
        <p className="small slot-legacy">
          <span className="muted">Not in the effect library yet. </span>
          <button type="button" className="link" disabled={disabled} onClick={onSave}>
            Add it to the library
          </button>
        </p>
      )}
    </div>
  );
}

/** A Passive made for other gear than where it sits: why it does nothing there. */
/** Stacks of a Passive past the most copies of it that work: the extra ones do nothing. */
function extraCopy(p: Passive, count: number, library: Record<string, EffectDef> | undefined): string[] | undefined {
  const max = p.effectId ? library?.[p.effectId]?.maxCopies : undefined;
  if (!max || count <= max) return undefined;
  const extra = count - max;
  return [`Only ${max} ${max === 1 ? "copy" : "copies"} of this work at once: ${extra === 1 ? "1 stack does" : `${extra} stacks do`} nothing. Remove ${extra === 1 ? "it" : "them"}.`];
}

function wrongSlot(def: EffectDef | undefined, slot: PassiveSlot): string[] | undefined {
  if (!def || passiveFits(def, slot)) return undefined;
  return [`Made for ${PASSIVE_SLOTS.find((s) => s.value === def.slot)!.plural}: it does nothing on ${slot === "augment" ? "an Augment" : slot === "armor" ? "Armor" : "a Weapon"}. Remove it.`];
}

/** A budget as a row of diamonds: filled for what's used, red past the limit (or for Negative Passives). */
export function Pips({ used, max, negative, label }: { used: number; max: number; negative?: boolean; label: string }) {
  const n = Math.max(max, used, 0);
  if (n > 12) return null;
  return (
    <span className={"pips" + (negative ? " neg" : "")} role="img" aria-label={label}>
      {Array.from({ length: n }, (_, i) => (
        <i key={i} className={i < used ? (i >= max ? "on over" : "on") : ""} />
      ))}
    </span>
  );
}

/** Passives on an Augment, Weapon or Armor: picked from the shared library, up to the max Passive Cost. */
export function PassiveSlots({
  passives,
  max,
  onChange,
  disabled,
  slot,
}: {
  passives: Passive[];
  max: number;
  onChange: (p: Passive[]) => void;
  disabled?: boolean;
  /** What these Passives sit on: only Passives made for it can be slotted, and others do nothing here. */
  slot: PassiveSlot;
}) {
  const lib = useLibrary();
  const net = passives.reduce((a, p) => a + p.cost, 0);
  const negative = -passives.filter((p) => p.cost < 0).reduce((a, p) => a + p.cost, 0);
  return (
    <div className="passives">
      <div className="row-between passive-budget">
        <h4>Passives</h4>
        <span className={"budget " + (net > max || negative > max ? "error" : "muted")}>
          <Pips used={net} max={max} label={`Passive Cost ${net} of ${max}`} />
          Cost {net} / {max}
          {negative > 0 && (
            <>
              <Pips used={negative} max={max} negative label={`Negative Passive Cost ${negative} of ${max}`} />
              negative {negative} / {max}
            </>
          )}
        </span>
      </div>
      <div className="passive-sockets">
      {/* Copies of one Passive show as one row with a stack count; its remove button takes off one copy. */}
      {stackPassives(passives).map(({ passive: p, count, indices }) => (
        <SlotRow
          key={p.id}
          name={p.name}
          count={count}
          cost={p.cost}
          text={p.description}
          def={p.effectId ? lib?.library[p.effectId] : undefined}
          unmet={wrongSlot(p.effectId ? lib?.library[p.effectId] : undefined, slot) ?? extraCopy(p, count, lib?.library)}
          disabled={disabled}
          onRemove={() => onChange(passives.filter((_, j) => j !== indices[indices.length - 1]))}
          onSave={
            lib && (!p.effectId || !lib.library[p.effectId])
              ? async () => {
                  const id = await addToLibrary(lib, { name: p.name, kind: "passive", slot, cost: p.cost, note: p.description, decay: "none", rules: [] });
                  onChange(passives.map((x, j) => (indices.includes(j) ? { ...x, effectId: id } : x)));
                }
              : undefined
          }
        />
      ))}
      </div>
      {lib ? (
        // A large popup with filters (EffectBrowser.tsx): the library's Passives can run to hundreds.
        <BrowseButton
          kind="passive"
          slot={slot}
          label={`+ Slot ${slot === "armor" ? "an Armor" : slot === "augment" ? "an Augment" : "a Weapon"} Passive…`}
          disabled={disabled}
          costLeft={Math.max(0, max - net)}
          onPick={(id, library) => onChange([...passives, slotPassive(id, library)])}
        />
      ) : null}
      <p className="muted small">Passives are shared by everyone in the game. Only Passives made for {PASSIVE_SLOTS.find((s) => s.value === slot)!.plural} can go here. A negative cost makes a Negative Passive.</p>
    </div>
  );
}

/** The Stats and Proficiencies a player's picks are checked against. */
export type ProficiencySheet = Pick<Character, "primary" | "secondary" | "rank">;

/**
 * What still needs this Proficiency, as a note for the remove button ("" when nothing does). Taking
 * away a prerequisite is allowed (the sheet's checks flag what it breaks), but the button asks first.
 */
function neededNote(proficiencies: Proficiency[], i: number, library: Record<string, EffectDef> | undefined): string {
  const p = proficiencies[i];
  if (!p) return "";
  const needs = library && p.effectId ? neededBy({ proficiencies }, p.effectId, library) : [];
  return needs.length ? `${needs.join(", ")} need${needs.length === 1 ? "s" : ""} ${p.name || "this"}` : "";
}

/**
 * A character's Proficiencies, picked from the shared library. A player's (with `sheet` and `max`)
 * are picked on the Proficiency tree next to this list (ProficiencyPicker), which checks each one's
 * prerequisites and Stats; `onOpenTree` takes them there. A GM's character picks any from a menu.
 */
export function ProficiencySlots({
  proficiencies,
  max,
  onChange,
  disabled,
  sheet,
  onOpenTree,
  ranks = false,
}: {
  proficiencies: Proficiency[];
  max?: number;
  onChange: (p: Proficiency[]) => void;
  disabled?: boolean;
  sheet?: ProficiencySheet;
  onOpenTree?: () => void;
  /** ranks II and III show, and use picks. */
  ranks?: boolean;
}) {
  const lib = useLibrary();
  const pick = useRef<HTMLSelectElement>(null);
  const used = picksUsed({ proficiencies }, ranks);
  const full = max != null && used >= max;
  const onTree = !!lib && !!sheet && max != null;
  const remove = (i: number) => onChange(proficiencies.filter((_, j) => j !== i));
  return (
    <div className="proficiency-slots">
      {proficiencies.map((p, i) => (
        <SlotRow
          key={p.id}
          name={p.name}
          rank={p.effectId ? rankOf(p, lib?.library[p.effectId], ranks) : 1}
          text={p.description}
          def={p.effectId ? lib?.library[p.effectId] : undefined}
          unmet={onTree && p.effectId && lib.library[p.effectId] ? unmetRequirements(sheet, lib.library[p.effectId], pickedIds({ proficiencies }), lib.library) : undefined}
          disabled={disabled}
          onRemove={() => remove(i)}
          removeHint={neededNote(proficiencies, i, lib?.library) || undefined}
          onSave={
            lib && (!p.effectId || !lib.library[p.effectId]) && p.name.trim()
              ? async () => {
                  const id = await addToLibrary(lib, { name: p.name, kind: "proficiency", note: p.description, decay: "none", rules: [] });
                  onChange(proficiencies.map((x, j) => (j === i ? { ...x, effectId: id } : x)));
                }
              : undefined
          }
        />
      ))}
      {max != null &&
        Array.from({ length: Math.max(0, max - used) }, (_, i) => (
          <button
            type="button"
            className="inv-row empty open-slot"
            key={`empty-${i}`}
            disabled={disabled}
            onClick={() => {
              if (onTree) return onOpenTree?.();
              const el = pick.current;
              if (!el) return;
              el.focus();
              try {
                el.showPicker();
              } catch {
                // Older browsers: focusing the menu is the best we can do.
              }
            }}
          >
            Open Proficiency: tap to pick one
          </button>
        ))}
      {!onTree &&
        lib && (
          <LibrarySelect
            kind="proficiency"
            selectRef={pick}
            label="+ Pick a Proficiency…"
            disabled={disabled || full}
            exclude={proficiencies.map((p) => p.effectId ?? "")}
            onPick={(id, library) => onChange([...proficiencies, slotProficiency(id, library)])}
          />
        )}
    </div>
  );
}

/**
 * The Proficiency tree on its own page of the character sheet: filter it by the Stats each
 * Proficiency needs, tap a node to see what it does and needs, then pick it if the character meets
 * every requirement.
 */
export function ProficiencyPicker({
  proficiencies,
  sheet,
  max,
  disabled,
  onChange,
  ranks = false,
}: {
  proficiencies: Proficiency[];
  sheet: ProficiencySheet;
  max: number;
  disabled?: boolean;
  onChange: (p: Proficiency[]) => void;
  /** Proficiency ranks. */
  ranks?: boolean;
}) {
  const lib = useLibrary()!;
  const [selected, setSelected] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const [filter, setFilter] = useState<StatFilter>(emptyStatFilter);
  const [path, setPath] = useState<string | null>(null);
  const paths = proficiencyPaths(lib.library);
  // A path picked: the tree shows only that path's Proficiencies (and the links between them).
  const shownLibrary = path && paths.includes(path) ? Object.fromEntries(Object.entries(lib.library).filter(([, d]) => d.kind !== "proficiency" || d.path === path)) : lib.library;
  const c = { ...sheet, proficiencies };
  const have = pickedIds(c);
  const stateOf = (id: string, d: EffectDef): NodeState =>
    have.includes(id) ? "picked" : d.pending ? "pending" : unmetRequirements(sheet, d, have, lib.library).length ? "locked" : "open";
  const def = selected ? lib.library[selected] : undefined;
  const check = selected ? canPick(c, selected, lib.library, max, ranks) : undefined;
  const all = Object.values(lib.library).filter((d) => d.kind === "proficiency");
  return (
    <div className="tree-picker">
      <StatFilterBar filter={filter} onChange={setFilter} matches={all.filter((d) => matchesStatFilter(d, filter)).length} total={all.length} />
      {paths.length > 0 && (
        <div className="row wrap prof-paths" role="group" aria-label="Path">
          <button type="button" className={"chip" + (!path ? " active" : "")} aria-pressed={!path} onClick={() => setPath(null)}>
            Every path
          </button>
          {paths.map((p) => (
            <button key={p} type="button" className={"chip" + (path === p ? " active" : "")} aria-pressed={path === p} onClick={() => setPath(p)}>
              {p}
            </button>
          ))}
        </div>
      )}
      <ProficiencyTree library={shownLibrary} stateOf={stateOf} selected={selected} onSelect={setSelected} filter={filter} />
      <TreeLegend picking />
      {def && selected && (
        <div className="effect-card prof-detail" aria-label="Proficiency">
          <strong>{def.name || "Unnamed"}</strong>
          {(def.path || (ranks && def.maxRank)) && (
            <p className="muted small prof-meta">
              {[def.path && `${def.path} path`, ranks && def.maxRank && `Up to Rank ${ROMAN[def.maxRank - 1]}: each rank is a pick, and its rules count the rank as stacks`].filter(Boolean).join(" · ")}
            </p>
          )}
          <p>{effectText(def, lib.library) || "No description yet."}</p>
          {def.page && <p className="small">Adds the Page <strong>{def.page.name || "Unnamed"}</strong> to your Auxiliary Deck.</p>}
          <RequirementList def={def} sheet={c} library={lib.library} />
          <div className="row wrap">
            {have.includes(selected) ? (
              (() => {
                const i = proficiencies.findIndex((p) => p.effectId === selected);
                const remove = () => onChange(proficiencies.filter((_, j) => j !== i));
                const note = neededNote(proficiencies, i, lib.library);
                const p = proficiencies[i];
                const r = rankOf(p, def, ranks);
                const up = ranks ? canRankUp(c, selected, lib.library, max) : undefined;
                const setRank = (n: number) => onChange(proficiencies.map((x, j) => (j === i ? (n > 1 ? { ...x, rank: n } : (({ rank: _r, ...rest }) => rest)(x)) : x)));
                const rankRow =
                  ranks && def.maxRank ? (
                    <span className="row prof-rank-row">
                      <span className="chip static prof-rank">Rank {ROMAN[r - 1]}</span>
                      <button type="button" className="small" disabled={disabled || !up?.ok} onClick={() => setRank(r + 1)}>
                        Raise to Rank {ROMAN[Math.min(r, 2)]}
                      </button>
                      {r > 1 && (
                        <button type="button" className="link small" disabled={disabled} onClick={() => setRank(r - 1)}>
                          Lower a rank
                        </button>
                      )}
                      {up && !up.ok && up.why && <span className="muted small">{up.why}</span>}
                    </span>
                  ) : null;
                return (
                  <>
                    {rankRow}
                    {note ? (
                      <ConfirmButton confirmLabel="Remove anyway?" confirmHint={note} ms={4000} disabled={disabled} onConfirm={remove}>
                        Remove it
                      </ConfirmButton>
                    ) : (
                      <button type="button" disabled={disabled} onClick={remove}>
                        Remove it
                      </button>
                    )}
                  </>
                );
              })()
            ) : (
              <button type="button" className="chip go" disabled={disabled || !check?.ok} onClick={() => onChange([...proficiencies, slotProficiency(selected, lib.library)])}>
                Pick {def.name || "it"}
              </button>
            )}
            {check && !check.ok && !have.includes(selected) && <span className="muted small">{check.why[0]}</span>}
          </div>
        </div>
      )}
      {lib.gameId && (
        <button type="button" className="link tree-add" onClick={() => setMaking(true)}>
          + Add a Proficiency to the tree
        </button>
      )}
      {making && <NewEffectPopup kind="proficiency" onCreated={(id) => setSelected(id)} onClose={() => setMaking(false)} />}
    </div>
  );
}

/** What a Proficiency needs, each marked met or not for this character. */
export function RequirementList({ def, sheet, library }: { def: EffectDef; sheet?: Pick<Character, "primary" | "secondary" | "proficiencies"> & { rank?: number }; library: Record<string, EffectDef> }) {
  const reqs = (def.requires ?? []).filter((r) => library[r]);
  const stats = Object.entries(def.minStats ?? {});
  if (!reqs.length && !stats.length && !def.minRank) return <p className="muted small">Needs nothing first.</p>;
  const have = sheet ? pickedIds(sheet) : [];
  const unmet = sheet ? unmetRequirements(sheet, def, have, library) : [];
  const mark = (text: string) => (sheet ? (unmet.includes(text) ? "✗ " : "✓ ") : "");
  return (
    <ul className="prof-reqs small">
      {reqs.map((r) => {
        const text = `Needs ${library[r].name || "an unnamed Proficiency"}`;
        return (
          <li key={r} className={sheet ? (unmet.includes(text) ? "warn-text" : "ok-text") : ""}>
            {mark(text)}
            {text}
          </li>
        );
      })}
      {def.minRank && (
        <li className={sheet ? (unmet.includes(`Opens at Rank ${def.minRank}`) ? "warn-text" : "ok-text") : ""}>
          {mark(`Opens at Rank ${def.minRank}`)}Opens at Rank {def.minRank}
        </li>
      )}
      {stats.map(([k, v]) => {
        const text = `Needs ${statLabel(k)} ${v}`;
        return (
          <li key={k} className={sheet ? (unmet.includes(text) ? "warn-text" : "ok-text") : ""}>
            {mark(text)}
            {text}
          </li>
        );
      })}
    </ul>
  );
}

/** Dice effects slotted on one die of a Page being edited. */
export function DieEffectSlots({ dice, onChange }: { dice: Dice; onChange: (d: Dice) => void }) {
  const lib = useLibrary();
  if (!lib) return null;
  const ids = dice.effectIds ?? [];
  const set = (next: string[]) => {
    const { effectIds: _old, ...rest } = dice;
    onChange(next.length ? { ...rest, effectIds: next } : rest);
  };
  return (
    <div className="die-effects">
      {ids.map((id) => (
        <span key={id} className="chip static die-effect-chip" title={lib.library[id] ? undefined : "Deleted from the effect library"}>
          {lib.library[id]?.name ?? "(deleted)"}
          <button type="button" className="link" aria-label={`Remove ${lib.library[id]?.name ?? "effect"} from this die`} onClick={() => set(ids.filter((x) => x !== id))}>
            <X aria-hidden="true" />
          </button>
        </span>
      ))}
      {ids.length < 3 && <EffectPicker label="Slot a Dice effect on this die" exclude={ids} onPick={(id) => set([...ids, id])} />}
    </div>
  );
}

/**
 * On Use effects slotted on the Page itself: Dice effects that run when the Page is used, with no die
 * needed. Only their "When this die's Page is used" rules run here, so one without any says so.
 */
export function PageEffectSlots({ page, onChange }: { page: Page; onChange: (p: Page) => void }) {
  const lib = useLibrary();
  if (!lib) return null;
  const ids = page.effectIds ?? [];
  const set = (next: string[]) => {
    const { effectIds: _old, ...rest } = page;
    onChange(next.length ? { ...rest, effectIds: next } : rest);
  };
  return (
    <div className="die-effects page-effects" aria-label="On Use effects">
      <span className="muted small page-effects-label">On Use</span>
      {ids.map((id) => {
        const def = lib.library[id];
        const idle = def && !def.rules.some((r) => r.when === "use");
        return (
          <span
            key={id}
            className={"chip static die-effect-chip" + (idle ? " warn" : "")}
            title={!def ? "Deleted from the effect library" : idle ? "It has no \"When this die's Page is used\" rule, so it does nothing here. Slot it on a die instead." : effectText(def, lib.library) || undefined}
          >
            {def?.name ?? "(deleted)"}
            <button type="button" className="link" aria-label={`Remove ${def?.name ?? "effect"} from this Page`} onClick={() => set(ids.filter((x) => x !== id))}>
              <X aria-hidden="true" />
            </button>
          </span>
        );
      })}
      {ids.length < MAX_PAGE_EFFECTS && <EffectPicker label="Slot an On Use effect" exclude={ids} onPick={(id) => set([...ids, id])} />}
    </div>
  );
}

/** The names of a Page's On Use effects, for showing on its card. */
export function PageEffectNames({ page }: { page: Page }) {
  const lib = useLibrary();
  const defs = effectDefs(page.effectIds, lib?.library);
  return defs.length ? (
    <p className="pv-page-effect page-effect-names">
      <span className="label">On Use:</span> <EffectTips defs={defs} library={lib!.library} />.
    </p>
  ) : null;
}

/** The automated effects with these ids that are still in the library, in order. */
function effectDefs(ids: string[] | undefined, library: Record<string, EffectDef> | undefined): EffectDef[] {
  return (ids ?? []).map((id) => library?.[id]).filter((d): d is EffectDef => !!d?.name);
}

/** Effect names, comma separated; hover or tap one for what it does. */
export function EffectTips({ defs, library }: { defs: EffectDef[]; library: Record<string, EffectDef> }) {
  return (
    <>
      {defs.map((d, i) => (
        <Fragment key={i}>
          {i > 0 && ", "}
          <EffectTip def={d} library={library} />
        </Fragment>
      ))}
    </>
  );
}

/**
 * Automated effects slotted on an item, with no dice needed: Passives on a Trinket (on while it's in
 * the Trinket Slot), Dice effects on an Item (run when it's used, or carried by the shot it's Ammo for).
 */
export function ItemEffectSlots({ ids, onChange, max, kind = "passive", hint }: { ids: string[]; onChange: (ids: string[]) => void; max: number; kind?: "passive" | "die"; hint: string }) {
  const lib = useLibrary();
  if (!lib) return null;
  return (
    <div className="trinket-effects">
      <div className="row-between">
        <h4>Automated effects</h4>
        <span className="muted small">
          {ids.length} / {max}
        </span>
      </div>
      {ids.map((id) => {
        const def = lib.library[id];
        return (
          <SlotRow
            key={id}
            name={def ? def.name : "(deleted)"}
            text={def ? effectText(def, lib.library) || def.note || "" : "Deleted from the effect library"}
            def={def}
            onRemove={() => onChange(ids.filter((x) => x !== id))}
          />
        );
      })}
      {ids.length < max &&
        (kind === "passive" ? (
          <BrowseButton kind="passive" label="+ Add a Passive…" exclude={ids} onPick={(id) => onChange([...ids, id])} />
        ) : (
          <LibrarySelect kind={kind} label="+ Add an automated effect…" exclude={ids} onPick={(id) => onChange([...ids, id])} />
        ))}
      <p className="muted small">{hint}</p>
    </div>
  );
}

/** The names of the automated effects on an item, for showing on its card ("While equipped:", "When used:"…). */
export function ItemEffectNames({ ids, label = "While equipped:" }: { ids?: string[]; label?: string }) {
  const lib = useLibrary();
  const names = (ids ?? []).map((id) => lib?.library[id]?.name).filter((n): n is string => !!n);
  if (!names.length) return null;
  return (
    <ul className="trinket-effect-names small" aria-label="Automated effects">
      <li className="label">{label}</li>
      {names.map((n) => (
        <li key={n} className="effect">
          {n}
        </li>
      ))}
    </ul>
  );
}

/** The names of the Dice effects on a die, for showing on its card. */
export function useDieEffectNames(dice: Dice): string[] {
  const lib = useLibrary();
  return (dice.effectIds ?? []).map((id) => lib?.library[id]?.name).filter((n): n is string => !!n);
}

/** The Dice effects on a die, as text on its card. */
export function DieEffectNames({ dice }: { dice: Dice }) {
  const lib = useLibrary();
  const defs = effectDefs(dice.effectIds, lib?.library);
  return defs.length ? (
    <span className="die-effect-names">
      {" "}
      <EffectTips defs={defs} library={lib!.library} />.
    </span>
  ) : null;
}
