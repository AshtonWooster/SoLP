// The Page designer's rule hints, kept off the screen so they can be tested: what the Weapon a Page
// is made for brings to it (Page Points, the price of each change, which dice types its Offensive Type
// allows, how far each Page type reaches), and the slot menu's effects grouped by when they fire.
// All of it is a guide, as the rulebook has it: nothing here blocks a change.
import type { Dice, DiceKind, Page, PageType, Weapon } from "./character.ts";
import { addDiceCost, dieCost, extraPagePoints, MAX_ADDED_DICE, MAX_RAISES, newDieBaseRoll, pagePointBudget, RAISE_MAX_COST, RAISE_MIN_COST } from "./pagePoints.ts";
import { OFFENSIVE_TYPES, WEAPON_PROPERTIES, WEAPON_RANGE, weaponRange, weaponReach } from "./ruleset.ts";
import { DIE_WHEN_OPTIONS, type EffectDef } from "./effects.ts";

/** The Weapon fields the designer reads. */
export type DesignerWeapon = Pick<Weapon, "name" | "property" | "rank" | "offensiveType" | "meleeRange" | "rangedRange" | "category">;

const OFFENSIVE: DiceKind[] = ["slash", "pierce", "blunt"];

/**
 * A die type the Weapon's Offensive Type doesn't allow (5 December rulebook: a Weapon's dice can only
 * have its Damage Type; Block and Evade are always fine). False with no Weapon or no Offensive Type.
 */
export function breaksOffensiveType(kind: DiceKind, weapon?: Pick<Weapon, "offensiveType">): boolean {
  const type = weapon?.offensiveType;
  return !!type && OFFENSIVE.includes(kind) && kind !== type;
}

/** The dice on a Page that break its Weapon's Offensive Type, by their place on the Page (0-based). */
export function offensiveMismatches(dice: Pick<Dice, "kind">[], weapon?: Pick<Weapon, "offensiveType">): number[] {
  return dice.flatMap((d, i) => (breaksOffensiveType(d.kind, weapon) ? [i] : []));
}

/** One sentence on why a die type is off for this Weapon, or "" when it's fine. */
export function offensiveTypeHint(kind: DiceKind, weapon?: Pick<Weapon, "offensiveType" | "name">): string {
  if (!breaksOffensiveType(kind, weapon)) return "";
  const name = weapon?.name?.trim() || "This Weapon";
  return `${name} attacks with ${OFFENSIVE_TYPES[weapon!.offensiveType!]} only. Block and Evade are always fine.`;
}

export interface PagePointsGuide {
  /** The Page's Page Points from Act 6's formula. */
  budget: number;
  /** Heavy and High Caliber's extra Page Points for its Light Cost. */
  extra: number;
  /** budget + extra. */
  total: number;
  /** What the next 1, 2 and 3 new dice cost in all (2, 5, 9 on a Small Weapon; 3, 7, 12 otherwise). */
  addDice: number[];
  /** What one new die costs on this Weapon: 2 on Small and Low Caliber, otherwise 3. */
  perDie: number;
  raiseMax: number;
  raiseMin: number;
  maxRaises: number;
  maxAddedDice: number;
  /** A new die's range at the character's Rank. */
  newDie: { min: number; max: number };
  characterRank: number;
  weaponRank: number;
  light: number;
}

/** Page Points for one Page on a Weapon (shared/pagePoints.ts), with the price of each change. */
export function pagePointsGuide(page: Pick<Page, "cost">, weapon: Pick<Weapon, "property" | "rank">, characterRank: number): PagePointsGuide {
  const weaponRank = weapon.rank ?? characterRank;
  const budget = pagePointBudget(characterRank, weaponRank, page.cost);
  const extra = extraPagePoints(weapon.property, weaponRank, page.cost);
  return {
    budget,
    extra,
    total: budget + extra,
    addDice: Array.from({ length: MAX_ADDED_DICE }, (_, i) => addDiceCost(i + 1, weapon.property)),
    perDie: dieCost(weapon.property),
    raiseMax: RAISE_MAX_COST,
    raiseMin: RAISE_MIN_COST,
    maxRaises: MAX_RAISES,
    maxAddedDice: MAX_ADDED_DICE,
    newDie: newDieBaseRoll(characterRank),
    characterRank,
    weaponRank,
    light: Math.max(0, Math.round(page.cost)),
  };
}

/** The Weapon's property in a few words, for the designer's context strip ("Small · new die 2 PP"). */
export function propertyLabel(weapon: Pick<Weapon, "property">): string {
  if (!weapon.property) return "";
  return `${WEAPON_PROPERTIES[weapon.property].label} · new die ${dieCost(weapon.property)} PP`;
}

/**
 * How far a Page of this type reaches, in words, for the line under the type tiles: from its Weapon when
 * there is one (Melee and Ranged Pages use the Weapon's range for their type, Mass Attacks the Weapon's
 * own reach), otherwise the default. Instant Pages set their own range, so this is "" for them.
 */
export function reachNote(type: PageType, weapon?: DesignerWeapon): string {
  if (type === "instant") return "";
  const tiles = (n: number) => `${n} tile${n === 1 ? "" : "s"}`;
  const name = weapon?.name?.trim() || "its Weapon";
  if (type === "melee" || type === "ranged") {
    return weapon ? `Reaches ${tiles(weaponRange(weapon, type))} from ${name}.` : `Reaches its Weapon's ${type === "melee" ? "Melee" : "Ranged"} range (${tiles(WEAPON_RANGE[type])} by default).`;
  }
  return weapon ? `Hits everyone within ${tiles(weaponReach(weapon))} (${name}'s range).` : `Hits everyone within its Weapon's range, or ${tiles(WEAPON_RANGE[type])} with no Weapon.`;
}

/** Dice effects for the slot menu, grouped by the When of their first rule, in the editor's When order. */
export function effectsByWhen(entries: [string, EffectDef][]): { label: string; items: [string, EffectDef][] }[] {
  const order = DIE_WHEN_OPTIONS.map((o) => o.value as string);
  const groups = new Map<string, [string, EffectDef][]>();
  for (const e of entries) {
    const when = e[1].rules[0]?.when as string | undefined;
    const key = when && order.includes(when) ? when : "";
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const label = (k: string) => (k ? DIE_WHEN_OPTIONS.find((o) => o.value === k)!.label.replace(/^When this die('s Page)? /, (_m, p) => (p ? "When its Page " : "When it ")) : "Written only (not automated)");
  return [...groups.entries()]
    .sort((a, b) => (a[0] ? order.indexOf(a[0]) : 99) - (b[0] ? order.indexOf(b[0]) : 99))
    .map(([k, items]) => ({ label: label(k), items: items.sort((x, y) => x[1].name.localeCompare(y[1].name)) }));
}

/** Library entries whose name or note has every word of a search, case ignored. */
export function matchesSearch(def: Pick<EffectDef, "name" | "note">, search: string): boolean {
  const hay = `${def.name} ${def.note ?? ""}`.toLowerCase();
  return search
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((w) => hay.includes(w));
}
