import { armorFitsRank, armorLevels, describeLevels, fitArmorToRank } from "../../shared/armorRank.ts";
import { useState } from "react";
import type { Armor, Dice, DiceKind, Equipment, Page, PageType, OffensiveType, Passive, Weapon, WeaponProperty, WeaponStyle } from "../../shared/character.ts";
import { addDiceCost, dieCost, extraWeaponPoints, MAX_ADDED_DICE, MAX_RAISES, newDieBaseRoll, RAISE_MAX_COST, RAISE_MIN_COST, weaponPagePoints } from "../../shared/pagePoints.ts";
import { blankArmor, blankPage, blankPassive, blankWeapon, clonePage, equipmentMaxCost, MAX_WEAPON_RANGE, OFFENSIVE_TYPES, RANKS, WEAPON_PROPERTIES, WEAPON_STYLES, weaponRange, withWeaponProperty } from "../../shared/ruleset.ts";
import { PassiveSlots, useLibrary } from "./effects/library.tsx";
import { VfxPick } from "./vfx/VfxPick.tsx";
import { NumberInput, Stepper, TextField } from "./Fields.tsx";
import { ResistanceGrid } from "./LorIcons.tsx";
import { PageCardEditor, PvCard } from "./player/LorCard.tsx";
import { ConfirmButton } from "./ConfirmButton.tsx";
import { dragSource, dropTarget } from "./dragDrop.ts";

export const PAGE_TYPES: { value: PageType; label: string }[] = [
  { value: "melee", label: "Melee" },
  { value: "ranged", label: "Ranged" },
  { value: "massSummation", label: "Mass Attack (Summation)" },
  { value: "massIndividual", label: "Mass Attack (Individual)" },
  { value: "instant", label: "Instant" },
];

const DICE_KINDS: { value: DiceKind; label: string }[] = [
  { value: "slash", label: "Slash" },
  { value: "pierce", label: "Pierce" },
  { value: "blunt", label: "Blunt" },
  { value: "block", label: "Block" },
  { value: "evade", label: "Evade" },
];

export function diceLabel(d: Dice): string {
  const kind = DICE_KINDS.find((k) => k.value === d.kind)?.label ?? d.kind;
  return `${d.counter ? "Counter " : ""}${kind} 1d${d.sides}${d.basePower >= 0 ? "+" : ""}${d.basePower}`;
}

/** Edit an item in a list by index, returning a new list. */
function replaceAt<T>(list: T[], i: number, item: T): T[] {
  return list.map((x, j) => (j === i ? item : x));
}

/** Passives on an Augment, Weapon or Armor, picked from the game's shared effect library. */
export const PassiveList = PassiveSlots;

/** Edit one Page on its card (see PageCardEditor). */
export function PageEditor(props: React.ComponentProps<typeof PageCardEditor>) {
  return <PageCardEditor {...props} />;
}

/**
 * A weapon or armor on the left of the studio: a name plate (kind, name, its own Rank, which sets the
 * max Passive Cost, and a one-line summary), the weapon's stats as tiles (property, type, hands and
 * ranges) or the armor's resistances, its Passive sockets, and its description.
 */
function EquipmentCardEditor<T extends Weapon | Armor>({
  item,
  characterRank,
  weaponProperties,
  armorByRank,
  onChange,
  onRemove,
}: {
  item: T;
  characterRank: number;
  /** Game setting "Weapon properties": pick Melee or Ranged property and Offensive or Defensive type. */
  weaponProperties?: boolean;
  /** Game setting "Armor follows its Rank": show the Rank's levels and offer to fit them. */
  armorByRank?: boolean;
  onChange: (item: T) => void;
  onRemove: () => void;
}) {
  const set = (patch: Partial<Equipment>) => onChange({ ...item, ...patch });
  const isWeapon = "hands" in item;
  const label = isWeapon ? "Weapon" : "Armor";
  const rank = item.rank ?? characterRank;
  const max = equipmentMaxCost(item, characterRank);
  const weapon = item as Weapon;
  const setByProperty = isWeapon && weaponProperties && !!weapon.property;
  const melee = isWeapon && weapon.property ? WEAPON_PROPERTIES[weapon.property].category === "melee" : false;
  const rankIndex = RANKS.indexOf(rank);
  const summary = isWeapon
    ? [
        weapon.hands === 2 ? "Two-handed" : "One-handed",
        `Range ${weaponRange(weapon, "melee")} melee, ${weaponRange(weapon, "ranged")} ranged`,
        `${item.pages.length} Page${item.pages.length === 1 ? "" : "s"}`,
      ]
    : [`Resists ${resistSummary(item as Armor)}`, "No Pages"];
  return (
    <div className={`equip-bench ${isWeapon ? "weapon" : "armor"}`}>
      <section className="bench-sec equip-plate" aria-label={`${label} name and Rank`}>
        <div className="equip-plate-top">
          <span className="equip-kind">{label}</span>
          <span className="rank-stepper">
            <span className="bench-label">Rank</span>
            <button type="button" className="icon" aria-label="Lower Rank (stronger)" disabled={rankIndex >= RANKS.length - 1} onClick={() => set({ rank: RANKS[Math.min(RANKS.length - 1, rankIndex + 1)] })}>
              −
            </button>
            <select aria-label={`${label} rank`} value={rank} onChange={(e) => set({ rank: Number(e.target.value) })}>
              {RANKS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <button type="button" className="icon" aria-label="Higher Rank (weaker)" disabled={rankIndex <= 0} onClick={() => set({ rank: RANKS[Math.max(0, rankIndex - 1)] })}>
              +
            </button>
          </span>
        </div>
        <input className="bench-name" aria-label={`${label} name`} placeholder={`${label} name`} value={item.name} onChange={(e) => set({ name: e.target.value })} />
        <div className="equip-summary">
          {summary.map((s) => (
            <span key={s} className="chip static">
              {s}
            </span>
          ))}
          <span className="muted small">
            Rank {rank}: Passives up to {max} Passive Cost, plus Negative Passives up to {max}.
          </span>
        </div>
      </section>

      {isWeapon && (
        <section className="equip-tiles" aria-label="Weapon stats">
          {weaponProperties && <WeaponPropertyFields weapon={weapon} onChange={(w) => onChange(w as T)} />}
          <div className="bench-sec equip-tile">
            <span className="bench-label">Hands</span>
            <span className="seg-tiles flat" role="radiogroup" aria-label="Hands">
              {([1, 2] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  role="radio"
                  aria-checked={weapon.hands === h}
                  className={weapon.hands === h ? "on" : ""}
                  disabled={setByProperty}
                  onClick={() => onChange({ ...item, hands: h })}
                >
                  {h === 1 ? "One" : "Two"}
                </button>
              ))}
            </span>
            {setByProperty && <span className="muted small">Set by its property</span>}
          </div>
          <div className="bench-sec equip-tile" title="How many tiles this weapon's Melee Pages reach">
            <span className="bench-label">Melee range</span>
            <NumberInput
              label="Melee range"
              value={weaponRange(weapon, "melee")}
              min={0}
              max={MAX_WEAPON_RANGE}
              onChange={(v) => onChange({ ...item, meleeRange: Math.max(0, Math.min(MAX_WEAPON_RANGE, Math.round(v))) })}
            />
            <span className="muted small">Tiles</span>
          </div>
          <div className="bench-sec equip-tile" title="How many tiles this weapon's Ranged Pages reach">
            <span className="bench-label">Ranged range</span>
            <NumberInput
              label="Ranged range"
              value={weaponRange(weapon, "ranged")}
              min={0}
              max={MAX_WEAPON_RANGE}
              onChange={(v) => onChange({ ...item, rangedRange: Math.max(0, Math.min(MAX_WEAPON_RANGE, Math.round(v))) })}
            />
            <span className="muted small">{melee ? "Melee weapons can't carry Ranged Pages" : "Each Page uses the range for its type"}</span>
          </div>
        </section>
      )}
      {isWeapon && <WeaponVfx value={weapon.vfxId} onChange={(vfxId) => {
        const { vfxId: _old, ...rest } = item as Equipment;
        onChange((vfxId ? { ...rest, vfxId } : rest) as T);
      }} />}
      {isWeapon && weaponProperties && weapon.property && <WeaponPointsGuide weapon={weapon} characterRank={characterRank} />}

      {"resistances" in item && (
        <section className="bench-sec equip-res" aria-label="Resistances">
          <h4 className="bench-head" title="Damage (red) and Stagger damage (yellow) taken are multiplied by these. Lower is tougher.">
            Resistances <span className="muted small">Lower is tougher</span>
          </h4>
          <ResistanceGrid
            resistances={item.resistances ?? { slash: 1, pierce: 1, blunt: 1 }}
            staggerResistances={item.staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 }}
            labelFor={(field, k) => `${field === "resistances" ? "" : "stagger "}${k} resistance`}
            onChange={(field, r) => onChange({ ...item, [field]: r })}
          />
          {armorByRank && <ArmorRankHint armor={item as Armor} rank={rank} onFit={(a) => onChange(a as T)} />}
        </section>
      )}

      <section className="bench-sec equip-sockets" aria-label="Passives">
        <PassiveList passives={item.passives} max={max} slot={isWeapon ? "weapon" : "armor"} onChange={(passives) => set({ passives })} />
      </section>

      <section className="bench-sec equip-set" aria-label="Set">
        <label className="inline small">
          Set
          <input aria-label={`${label} set`} placeholder="None (e.g. Ashen Vow)" maxLength={40} value={item.set ?? ""} onChange={(e) => set({ set: e.target.value || undefined })} />
        </label>
        <span className="muted small">Passives can ask how many pieces of a set someone wears.</span>
      </section>

      <section className="bench-sec" aria-label="Description">
        <h4 className="bench-head">Description</h4>
        <textarea className="pv-effect-in" aria-label={`${label} description`} placeholder="Description" value={item.description} onChange={(e) => set({ description: e.target.value })} />
      </section>

      <div className="pv-edit-foot">
        <span className="muted small">
          {isWeapon
            ? `${item.pages.length} Page${item.pages.length === 1 ? "" : "s"}: tap one under the weapon to edit it`
            : "Armor slots Passives and resistances only: no Pages."}
        </span>
        <ConfirmButton className="danger" confirmLabel="Remove?" ms={3000} onConfirm={onRemove}>
          Remove {label.toLowerCase()}
        </ConfirmButton>
      </div>
    </div>
  );
}

/** "Slash 0.5 · Pierce 1 · Blunt 2": an armor's Health resistances in one line. */
function resistSummary(a: Armor): string {
  const r = a.resistances ?? { slash: 1, pierce: 1, blunt: 1 };
  return `Slash ${r.slash} · Pierce ${r.pierce} · Blunt ${r.blunt}`;
}

/** Act 4, "Creating a Weapon": Melee or Ranged property (which sets hands and range) and Offensive or Defensive type, as tiles. */
function WeaponPropertyFields({ weapon, onChange }: { weapon: Weapon; onChange: (w: Weapon) => void }) {
  const prop = weapon.property ? WEAPON_PROPERTIES[weapon.property] : undefined;
  const group = (category: "melee" | "ranged") =>
    (Object.keys(WEAPON_PROPERTIES) as WeaponProperty[])
      .filter((k) => WEAPON_PROPERTIES[k].category === category)
      .map((k) => (
        <button key={k} type="button" role="radio" aria-checked={weapon.property === k} className={weapon.property === k ? "on" : ""} onClick={() => onChange(withWeaponProperty(weapon, k))}>
          {WEAPON_PROPERTIES[k].label}
        </button>
      ));
  return (
    <>
      <div className="bench-sec equip-tile wide" role="group" aria-label="Weapon property">
        <span className="bench-label">Property</span>
        <span className="row wrap">
          <span className="seg-tiles flat" role="radiogroup" aria-label="Melee properties">
            {group("melee")}
          </span>
          <span className="seg-tiles flat" role="radiogroup" aria-label="Ranged properties">
            {group("ranged")}
          </span>
        </span>
        <span className="muted small">{prop ? `${prop.note}${prop.category === "melee" ? " Can't carry Ranged Pages." : ""}` : "Pick one: it sets hands and range."}</span>
      </div>
      <div className="bench-sec equip-tile">
        <span className="bench-label">Type</span>
        <span className="seg-tiles flat" role="radiogroup" aria-label="Weapon type">
          {(Object.keys(WEAPON_STYLES) as WeaponStyle[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={weapon.style === k} className={weapon.style === k ? "on" : ""} onClick={() => onChange({ ...weapon, style: k })}>
              {WEAPON_STYLES[k].label}
            </button>
          ))}
        </span>
        <span className="muted small">{weapon.style ? WEAPON_STYLES[weapon.style].note : "Offensive or Defensive."}</span>
      </div>
      <div className="bench-sec equip-tile">
        <span className="bench-label">Offensive Type</span>
        <span className="seg-tiles flat" role="radiogroup" aria-label="Offensive Type">
          {(Object.keys(OFFENSIVE_TYPES) as OffensiveType[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={weapon.offensiveType === k} className={weapon.offensiveType === k ? "on" : ""} onClick={() => onChange({ ...weapon, offensiveType: k })}>
              {OFFENSIVE_TYPES[k]}
            </button>
          ))}
        </span>
        <span className="muted small">{weapon.offensiveType ? `Its attack dice are all ${OFFENSIVE_TYPES[weapon.offensiveType]}. Block and Evade are always fine.` : "The one Damage Type its attack dice deal."}</span>
      </div>
    </>
  );
}

/**
 * Page Points and Weapon Points, as far as the rulebook defines them (shared/pagePoints.ts): each
 * Page's Page Points from Act 6's formula (plus Heavy and High Caliber's extra), what modifications
 * cost, a new die's base roll at the character's Rank, and Medium's extra Weapon Points. A guide:
 * nothing is checked.
 */
function WeaponPointsGuide({ weapon, characterRank }: { weapon: Weapon; characterRank: number }) {
  const rank = weapon.rank ?? characterRank;
  const per = dieCost(weapon.property);
  const lines = weaponPagePoints(weapon, characterRank);
  const weaponPoints = extraWeaponPoints(weapon.property, rank);
  const label = weapon.property ? WEAPON_PROPERTIES[weapon.property].label : "";
  const base = newDieBaseRoll(characterRank);
  const adds = Array.from({ length: MAX_ADDED_DICE }, (_, i) => addDiceCost(i + 1, weapon.property));
  return (
    <details className="weapon-points">
      <summary className="small">
        Page Points: a new die costs {per}
        {weaponPoints ? ` · +${weaponPoints} Weapon Point${weaponPoints === 1 ? "" : "s"} (${label}, Rank ${rank})` : ""}
      </summary>
      {lines.length > 0 ? (
        <ul className="plain small">
          {lines.map((l) => (
            <li key={l.pageId}>
              <strong>{l.name || "Unnamed Page"}</strong>: {l.budget + l.extra} Page Points to make it a Special Page
              {l.extra ? ` (${l.budget}, +${l.extra} for its Light Cost, ${label})` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="small muted">No Pages on this Weapon yet.</p>
      )}
      <p className="small muted">
        Page Points = (10 − your Rank) × 2 + (10 − Weapon Rank {rank}) × (Light − 1). Adding 1, 2 or 3 dice costs {adds.join(", ")}; a new die rolls {base.min}-{base.max} at Rank {characterRank}. Raising a die&apos;s Max costs {RAISE_MAX_COST} and its Min (and Max) {RAISE_MIN_COST}, up to {MAX_RAISES} times. The app shows these as a guide and doesn&apos;t check totals.
      </p>
    </details>
  );
}

/** The drag kind for a Page dragged onto another weapon, which copies it there. */
const PAGE_DRAG = "equipment-page";
type PageDrag = { from: string; pageId: string };

/** Lets the studio add Pages to the Combat Deck: copies of each, the most allowed, and whether decks are locked (combat). */
export interface DeckHooks {
  copies: (pageId: string) => number;
  max: (page: Page) => number;
  set: (pageId: string, copies: number) => void;
  locked: boolean;
}

/** One weapon or armor on the right of the studio: tap it to edit it; its Pages as cards (tap to edit, + to add). */
function EquipmentBox<T extends Weapon | Armor>({
  item,
  characterRank,
  selected,
  selectedPageId,
  onSelect,
  onSelectPage,
  onChange,
  onDropPage,
  deck,
  showBroken,
}: {
  item: T;
  characterRank: number;
  /** Game setting "Equipment can break": show a Broken badge. */
  showBroken?: boolean;
  deck?: DeckHooks;
  /** A Page from another piece of equipment was dropped here: copy it in. */
  onDropPage: (fromEquipId: string, pageId: string) => void;
  /** The equipment itself is open in the editor. */
  selected: boolean;
  selectedPageId?: string;
  onSelect: () => void;
  onSelectPage: (pageId: string) => void;
  onChange: (item: T) => void;
}) {
  const isWeapon = "hands" in item;
  const label = isWeapon ? "Weapon" : "Armor";
  const max = equipmentMaxCost(item, characterRank);
  const passiveCost = item.passives.reduce((a, p) => a + p.cost, 0);
  // Armor has no Pages, so nothing can be dropped on it, and a Page dropped back where it came from does nothing.
  const drop = isWeapon ? dropTarget<PageDrag>(PAGE_DRAG, ({ from, pageId }) => onDropPage(from, pageId), ({ from }) => from !== item.id) : {};
  return (
    <section className={`equip-box ${isWeapon ? "weapon" : "armor"}${selected ? " selected" : ""}`} {...drop}>
      <button type="button" className="equip-head" aria-pressed={selected} aria-label={`Edit ${item.name || `this ${label.toLowerCase()}`}`} onClick={onSelect}>
        <span className="equip-kind">{label}</span>
        <strong className="equip-name">{item.name || "Unnamed"}</strong>
        {showBroken && item.broken && <span className="chip static warn equip-broken">Broken</span>}
        <span className="muted small">Rank {item.rank ?? characterRank}</span>
      </button>
      <button type="button" className="equip-passives" onClick={onSelect}>
        <strong>Passives</strong>{" "}
        <span className="muted small">
          {item.passives.length ? item.passives.map((p) => p.name || "Unnamed").join(", ") : "none"} · cost {passiveCost}/{max}
          {isWeapon && (item as Weapon).property ? ` · ${WEAPON_PROPERTIES[(item as Weapon).property!].label}` : ""}
          {isWeapon && (item as Weapon).style ? ` · ${WEAPON_STYLES[(item as Weapon).style!].label}` : ""}
          {isWeapon ? ` · ${(item as Weapon).hands === 2 ? "two" : "one"}-handed · range ${weaponRange(item as Weapon, "melee")} melee, ${weaponRange(item as Weapon, "ranged")} ranged` : ""}
        </span>
      </button>
      {!isWeapon ? (
        <OldArmorPages armor={item as Armor} onClear={() => onChange({ ...item, pages: [] })} />
      ) : (
      <div className="equip-pages">
        {item.pages.map((p) => (
          <div
            key={p.id}
            className={"thumb-wrap" + (deck?.copies(p.id) ? " in-deck" : "")}
            title="Drag onto another weapon to copy it there (press and hold on a touchscreen)"
            {...dragSource<PageDrag>(PAGE_DRAG, { from: item.id, pageId: p.id })}
          >
            <PvCard page={p} size="thumb" selected={p.id === selectedPageId} onClick={() => onSelectPage(p.id)} />
            {deck && (
              <fieldset className="thumb-deck" data-no-drag disabled={deck.locked} title="Copies in the Combat Deck">
                <Stepper label={`copies of ${p.name || "page"}`} value={deck.copies(p.id)} max={deck.max(p)} onChange={(n) => deck.set(p.id, n)} />
              </fieldset>
            )}
          </div>
        ))}
        <button
          type="button"
          className="equip-add-page"
          aria-label={`Add a Page to ${item.name || `this ${label.toLowerCase()}`}`}
          onClick={() => {
            const page = blankPage("basic");
            onChange({ ...item, pages: [...item.pages, page] });
            onSelectPage(page.id);
          }}
        >
          +
        </button>
      </div>
      )}
    </section>
  );
}

/**
 * Armor slots Passives and resistances only. Pages saved on Armor before that rule stay in the data
 * but aren't in the Combat Deck or combat; this says so and clears them.
 */
function OldArmorPages({ armor, onClear }: { armor: Armor; onClear: () => void }) {
  const n = armor.pages.length;
  if (!n) return <p className="muted small equip-no-pages">Armor has no Pages: it slots Passives and resistances.</p>;
  return (
    <p className="warn-text small equip-no-pages" role="status">
      {n} old Page{n === 1 ? "" : "s"} on this armor {n === 1 ? "isn't" : "aren't"} used: armor has no Pages now.{" "}
      <ConfirmButton className="link" confirmLabel="Clear them?" ms={3000} onConfirm={onClear}>
        Clear {n === 1 ? "it" : "them"}
      </ConfirmButton>
    </p>
  );
}

/**
 * Weapons and Armor, laid out like the design sketch: the selected Page on the left as an
 * editable card, and on the right each piece of equipment with its Pages (tap one to edit it, + to
 * add one). The big + adds a weapon or armor.
 */
export function EquipmentStudio({
  weapons,
  armor,
  characterRank,
  artFolder,
  canAddWeapon,
  onWeapons,
  onArmor,
  deck,
  weaponProperties,
  armorByRank,
  hideAdd,
  breakable,
}: {
  /** No + to add more equipment (the Equipment library edits one piece at a time). */
  hideAdd?: boolean;
  /**
   * Game setting "Equipment can break" (shared/crafting.ts): "gm" shows a Broken switch on each
   * piece (the GM's), "view" only a Broken badge (the player's own sheet).
   */
  breakable?: "gm" | "view";
  /** With these, Pages can be added to the Combat Deck right from the studio. */
  deck?: DeckHooks;
  /** Game setting "Weapon properties". */
  weaponProperties?: boolean;
  /** Game setting "Armor follows its Rank". */
  armorByRank?: boolean;
  weapons: Weapon[];
  armor: Armor | null;
  /** Equipment without its own Rank uses this. */
  characterRank: number;
  artFolder?: string;
  canAddWeapon: boolean;
  onWeapons: (w: Weapon[]) => void;
  onArmor: (a: Armor | null) => void;
}) {
  const all: (Weapon | Armor)[] = [...weapons, ...(armor ? [armor] : [])];
  // What's open on the left: a piece of equipment itself, or one of its Pages.
  const [picked, setPicked] = useState<{ equipId: string; pageId?: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const valid = (sel: { equipId: string; pageId?: string } | null) => {
    const e = sel && all.find((x) => x.id === sel.equipId);
    return !!e && (!sel!.pageId || e.pages.some((p) => p.id === sel!.pageId));
  };
  // Default to the first piece of equipment; drop a selection that was removed.
  const current = valid(picked) ? picked : all[0] ? { equipId: all[0].id } : null;
  const owner = current ? all.find((e) => e.id === current.equipId) : undefined;
  const page = current?.pageId ? owner?.pages.find((p) => p.id === current.pageId) : undefined;

  const change = (item: Weapon | Armor) => {
    if (armor && item.id === armor.id) onArmor(item as Armor);
    else onWeapons(weapons.map((w) => (w.id === item.id ? (item as Weapon) : w)));
  };
  /** Copies a Page onto another piece of equipment and opens the copy. */
  const copyPage = (fromEquipId: string, pageId: string, toEquipId: string) => {
    const src = all.find((e) => e.id === fromEquipId)?.pages.find((p) => p.id === pageId);
    // Only Weapons take Pages: Armor slots Passives and resistances.
    const target = weapons.find((e) => e.id === toEquipId);
    if (!src || !target || fromEquipId === toEquipId) return;
    const copy = clonePage(src);
    change({ ...target, pages: [...target.pages, copy] });
    setPicked({ equipId: target.id, pageId: copy.id });
  };
  const remove = (item: Weapon | Armor) => {
    if (armor && item.id === armor.id) onArmor(null);
    else onWeapons(weapons.filter((w) => w.id !== item.id));
  };

  // A Page that's open takes the whole studio: the Page designer, with its Weapon's other Pages in a
  // ribbon and a way back to the Weapon.
  if (page && owner) {
    const weapon = "hands" in owner ? (owner as Weapon) : undefined;
    const others = weapons.filter((e) => e.id !== owner.id);
    return (
      <div className="equip-studio page-open designer-open">
        <PageCardEditor
          key={page.id}
          page={page}
          artFolder={artFolder}
          context={{ weapon, characterRank }}
          ribbon={{
            pages: owner.pages,
            onSelect: (pageId) => setPicked({ equipId: owner.id, pageId }),
            onAdd: () => {
              const fresh = blankPage("basic");
              change({ ...owner, pages: [...owner.pages, fresh] });
              setPicked({ equipId: owner.id, pageId: fresh.id });
            },
          }}
          onChange={(np) => change({ ...owner, pages: owner.pages.map((p) => (p.id === np.id ? np : p)) })}
          onRemove={() => {
            change({ ...owner, pages: owner.pages.filter((p) => p.id !== page.id) });
            setPicked({ equipId: owner.id });
          }}
          onDone={() => setPicked({ equipId: owner.id })}
          doneLabel={`Back to ${owner.name.trim() || "the Weapon"}`}
          actions={
            <>
              {deck && (
                <fieldset className="editor-deck" disabled={deck.locked}>
                  <span>Copies in the Combat Deck</span>
                  <Stepper label={`deck copies of ${page.name || "page"}`} value={deck.copies(page.id)} max={deck.max(page)} onChange={(n) => deck.set(page.id, n)} />
                </fieldset>
              )}
              {others.length > 0 && (
                <label className="editor-copy">
                  <span>Copy this Page to</span>
                  <select aria-label="Copy this Page to" value="" onChange={(e) => copyPage(owner.id, page.id, e.target.value)}>
                    <option value="">Pick a weapon…</option>
                    {others.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name || "Unnamed weapon"}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </>
          }
        />
      </div>
    );
  }

  return (
    <div className="equip-studio">
      <div className="equip-editor">
        {owner && breakable === "gm" && (
          <label className="inline check equip-broken-switch" title="Its Passives do nothing until it's repaired">
            <input type="checkbox" checked={!!owner.broken} onChange={(e) => change({ ...owner, broken: e.target.checked || undefined })} />
            Broken: its Passives do nothing until it's repaired
          </label>
        )}
        {owner && breakable === "view" && owner.broken && <p className="warn-text small">Broken: its Passives do nothing until it's repaired.</p>}
        {owner ? (
          <EquipmentCardEditor key={owner.id} item={owner} characterRank={characterRank} weaponProperties={weaponProperties} armorByRank={armorByRank} onChange={change} onRemove={() => remove(owner)} />
        ) : (
          <p className="muted equip-empty">Tap the + below to add a weapon or armor.</p>
        )}
      </div>
      <div className="equip-list">
        <div className="equip-scroll">
          {all.map((item) => (
            <EquipmentBox
              key={item.id}
              item={item}
              characterRank={characterRank}
              selected={current?.equipId === item.id && !current.pageId}
              selectedPageId={current?.equipId === item.id ? current.pageId : undefined}
              onSelect={() => setPicked({ equipId: item.id })}
              onSelectPage={(pageId) => setPicked({ equipId: item.id, pageId })}
              onChange={change}
              onDropPage={(from, pageId) => copyPage(from, pageId, item.id)}
              deck={deck}
              showBroken={!!breakable}
            />
          ))}
          {all.length === 0 && <p className="muted">No equipment yet.</p>}
        </div>
        {!hideAdd && <div className="equip-add">
          {adding ? (
            <div className="row">
              <button
                type="button"
                disabled={!canAddWeapon}
                title={canAddWeapon ? undefined : "Both hands are full"}
                onClick={() => {
                  const w = blankWeapon();
                  onWeapons([...weapons, w]);
                  setPicked({ equipId: w.id });
                  setAdding(false);
                }}
              >
                + Add weapon
              </button>
              <button
                type="button"
                disabled={!!armor}
                title={armor ? "One armor at a time" : undefined}
                onClick={() => {
                  const a = blankArmor();
                  onArmor(a);
                  setPicked({ equipId: a.id });
                  setAdding(false);
                }}
              >
                + Add armor
              </button>
              <button type="button" className="link" onClick={() => setAdding(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="equip-add-big" aria-label="Add equipment" onClick={() => setAdding(true)}>
              +
            </button>
          )}
        </div>}
      </div>
    </div>
  );
}

/** Act 4's resistance levels for the armor's Rank, whether it fits, and a button to fit it (shared/armorRank.ts). */
function ArmorRankHint({ armor, rank, onFit }: { armor: Armor; rank: number; onFit: (a: Armor) => void }) {
  const r = { resistances: armor.resistances ?? { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: armor.staggerResistances ?? { slash: 1, pierce: 1, blunt: 1 } };
  const fits = armorFitsRank(r, rank);
  const ok = fits.hp && fits.stagger;
  return (
    <div className={"armor-rank-hint small" + (ok ? " ok" : "")} role="status">
      <span>
        Rank {rank}: Health {describeLevels(armorLevels(rank, "hp"))}; Stagger {describeLevels(armorLevels(rank, "stagger"))}. {ok ? "This armor fits." : "This armor doesn't match yet."}
      </span>
      {!ok && (
        <button type="button" className="link" onClick={() => onFit(fitArmorToRank({ ...armor, ...r }, rank))}>
          Fit to Rank {rank}
        </button>
      )}
    </div>
  );
}

/** A Weapon's VFX (the VFX Studio): plays for its Pages that have no VFX of their own. Only in a game, for the GM. */
function WeaponVfx({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const lib = useLibrary();
  if (!lib?.gameId || !lib.isGm) return null;
  return (
    <section className="bench-sec equip-vfx" aria-label="Weapon VFX">
      <VfxPick gameId={lib.gameId} label="VFX" value={value} onChange={onChange} want={["attack"]} hint="Plays when its Pages are used, unless a Page has its own. An Attack set plays on each hit." />
    </section>
  );
}
