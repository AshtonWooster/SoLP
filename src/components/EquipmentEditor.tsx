import { useState, type ReactNode } from "react";
import { Plus, Shield, Swords } from "lucide-react";
import type { Armor, Dice, DiceKind, Page, PageType, Weapon } from "../../shared/character.ts";
import { blankArmor, blankWeapon, clonePage, WEAPON_PROPERTIES } from "../../shared/ruleset.ts";
import { PassiveSlots } from "./effects/library.tsx";
import { PageCardEditor } from "./player/LorCard.tsx";
import { dropTarget } from "./dragDrop.ts";
import { ItemEditor, PAGE_DRAG, type PageDrag } from "./equipment/ItemEditor.tsx";
import type { MoreItem } from "./shell/MoreMenu.tsx";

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

/** Passives on an Augment, Weapon or Armor, picked from the game's shared effect library. */
export const PassiveList = PassiveSlots;

/** Edit one Page on its card (see PageCardEditor). */
export function PageEditor(props: React.ComponentProps<typeof PageCardEditor>) {
  return <PageCardEditor {...props} />;
}

/** Lets the studio add Pages to the Combat Deck: copies of each, the most allowed, and whether decks are locked (combat). */
export interface DeckHooks {
  copies: (pageId: string) => number;
  max: (page: Page) => number;
  set: (pageId: string, copies: number) => void;
  locked: boolean;
}

/** One summary line for a loadout card: "Small · 1H · 2 Pages", "Endures Slash · 1 Passive". */
function loadoutSummary(item: Weapon | Armor): string {
  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? "" : "s"}`;
  if ("hands" in item) return [item.property ? WEAPON_PROPERTIES[item.property].label : "", item.hands === 2 ? "2H" : "1H", n(item.pages.length, "Page")].filter(Boolean).join(" · ");
  return [`Slash ${item.resistances?.slash ?? 1} · Pierce ${item.resistances?.pierce ?? 1} · Blunt ${item.resistances?.blunt ?? 1}`, n(item.passives.length, "Passive")].join(" · ");
}

/** A card in the loadout row: tap it to open that item below; drop a Page on a weapon to copy it there. */
function LoadoutCard({ item, characterRank, selected, deckCount, showBroken, onPick, onDropPage }: { item: Weapon | Armor; characterRank: number; selected: boolean; deckCount?: number; showBroken?: boolean; onPick: () => void; onDropPage: (fromEquipId: string, pageId: string) => void }) {
  const isWeapon = "hands" in item;
  const label = isWeapon ? "Weapon" : "Armor";
  const drop = isWeapon ? dropTarget<PageDrag>(PAGE_DRAG, ({ from, pageId }) => onDropPage(from, pageId), ({ from }) => from !== item.id) : {};
  return (
    <div className={`item-loadout-card equip-box ${isWeapon ? "weapon" : "armor"}${selected ? " selected" : ""}`} {...drop}>
      <button type="button" className="equip-head" aria-pressed={selected} aria-label={`Edit ${item.name || `this ${label.toLowerCase()}`}`} onClick={onPick}>
        <span className="item-loadout-top">
          {isWeapon ? <Swords aria-hidden="true" /> : <Shield aria-hidden="true" />}
          <span className="item-loadout-rank" title={`Rank ${item.rank ?? characterRank}`}>
            <b>{item.rank ?? characterRank}</b>
          </span>
        </span>
        <strong className="equip-name">{item.name || "Unnamed"}</strong>
        <span className="muted small">{loadoutSummary(item)}</span>
        {deckCount !== undefined && isWeapon && <span className={"small" + (deckCount ? " item-loadout-deck" : " muted")}>{deckCount} in your deck</span>}
        {showBroken && item.broken && <span className="chip static warn equip-broken">Broken</span>}
      </button>
    </div>
  );
}

/**
 * Weapons and Armor (design/item-editors): one item at a time in the item editor. With more than one
 * piece (a character's loadout), a row of cards above picks which one is open, with tiles to add a
 * weapon or armor; Pages dragged onto a weapon's card are copied there.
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
  where,
  status,
  headActions,
  menu,
}: {
  /** No loadout row or tiles to add more equipment (the Equipment library edits one piece at a time). */
  hideAdd?: boolean;
  /** "gm" shows a Broken switch on each piece (the GM's), "view" only a Broken badge (the player's own sheet). */
  breakable?: "gm" | "view";
  /** With these, Pages can be added to the Combat Deck right from the studio. */
  deck?: DeckHooks;
  weaponProperties?: boolean;
  armorByRank?: boolean;
  weapons: Weapon[];
  armor: Armor | null;
  /** Equipment without its own Rank uses this. */
  characterRank: number;
  artFolder?: string;
  canAddWeapon: boolean;
  onWeapons: (w: Weapon[]) => void;
  onArmor: (a: Armor | null) => void;
  /** Whose it is, for the item's nameplate ("in the library", "Wren's"). */
  where?: string;
  /** "Saving…", "Saved" or an error, on the nameplate. */
  status?: string;
  /** The host's actions beside ⋯ (Give a copy…). */
  headActions?: ReactNode;
  /** The host's ⋯ items (Duplicate, Export…); Remove is always last. */
  menu?: MoreItem[];
}) {
  const all: (Weapon | Armor)[] = [...weapons, ...(armor ? [armor] : [])];
  // What's open: a piece of equipment, and maybe one of its Pages (a tab).
  const [picked, setPicked] = useState<{ equipId: string; pageId?: string } | null>(null);
  const valid = (sel: { equipId: string; pageId?: string } | null) => {
    const e = sel && all.find((x) => x.id === sel.equipId);
    return !!e && (!sel!.pageId || e.pages.some((p) => p.id === sel!.pageId));
  };
  // Default to the first piece of equipment; drop a selection that was removed.
  const current = valid(picked) ? picked : all[0] ? { equipId: all[0].id } : null;
  const owner = current ? all.find((e) => e.id === current.equipId) : undefined;

  const change = (item: Weapon | Armor) => {
    if (armor && item.id === armor.id) onArmor(item as Armor);
    else onWeapons(weapons.map((w) => (w.id === item.id ? (item as Weapon) : w)));
  };
  /** Copies a Page onto another Weapon and opens the copy. */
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
  const deckCount = (item: Weapon | Armor) => (deck ? item.pages.reduce((a, p) => a + deck.copies(p.id), 0) : undefined);
  const loadout = !hideAdd || all.length > 1;

  return (
    <div className="item-studio">
      {loadout && (
        <div className="item-loadout" role="group" aria-label="Loadout">
          {all.map((item) => (
            <LoadoutCard
              key={item.id}
              item={item}
              characterRank={characterRank}
              selected={current?.equipId === item.id}
              deckCount={deckCount(item)}
              showBroken={!!breakable}
              onPick={() => setPicked({ equipId: item.id })}
              onDropPage={(from, pageId) => copyPage(from, pageId, item.id)}
            />
          ))}
          {!hideAdd && (
            <>
              <button
                type="button"
                className="item-loadout-add"
                disabled={!canAddWeapon}
                onClick={() => {
                  const w = blankWeapon();
                  onWeapons([...weapons, w]);
                  setPicked({ equipId: w.id });
                }}
              >
                <span>
                  <Plus aria-hidden="true" /> Add weapon
                </span>
                {!canAddWeapon && <small className="muted">Both hands are full</small>}
              </button>
              <button
                type="button"
                className="item-loadout-add"
                disabled={!!armor}
                onClick={() => {
                  const a = blankArmor();
                  onArmor(a);
                  setPicked({ equipId: a.id });
                }}
              >
                <span>
                  <Plus aria-hidden="true" /> Add armor
                </span>
                {armor && <small className="muted">One armor at a time</small>}
              </button>
            </>
          )}
        </div>
      )}
      {owner ? (
        <ItemEditor
          key={owner.id}
          item={owner}
          characterRank={characterRank}
          artFolder={artFolder}
          where={where}
          status={status}
          headActions={headActions}
          menu={menu}
          breakable={breakable}
          deck={deck}
          weaponProperties={weaponProperties}
          armorByRank={armorByRank}
          pageId={current?.pageId}
          onPage={(pageId) => setPicked({ equipId: owner.id, pageId })}
          otherWeapons={weapons.filter((w) => w.id !== owner.id)}
          onCopyPage={(pageId, to) => copyPage(owner.id, pageId, to)}
          onChange={change}
          onRemove={() => remove(owner)}
        />
      ) : (
        <p className="muted equip-empty">{hideAdd ? "Nothing to edit." : "No equipment yet: add a weapon or armor above."}</p>
      )}
    </div>
  );
}
