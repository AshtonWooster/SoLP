// Page Points and Weapon Points (Act 4, "Creating a Weapon", and Act 6, "Creating Special Pages",
// 5 December rulebook): each Page's budget, what dice modifications cost, a new die's base roll by
// Rank, Heavy and High Caliber's extra Page Points, and Medium's extra Weapon Points. What Weapon
// Points buy isn't in the rulebook yet. The app shows all of this as a guide and checks nothing.
import type { Page, Weapon, WeaponProperty } from "./character.ts";

/** What adding a new die to a Page costs, in Page Points: 3, or 2 on a Small or Low Caliber Weapon. */
export function dieCost(property: WeaponProperty | undefined): number {
  return property === "small" || property === "lowCaliber" ? 2 : 3;
}

/**
 * Act 6, "Creating Special Pages": a Page's Page Points,
 * `(10 − Character Rank) × 2 + (10 − Weapon Rank) × (Light − 1)`. Never below 0 here (the formula
 * gives a 0-Light Page less than nothing).
 */
export function pagePointBudget(characterRank: number, weaponRank: number, lightCost: number): number {
  const cr = Math.max(1, Math.min(9, Math.round(Number(characterRank) || 9)));
  const wr = Math.max(1, Math.min(9, Math.round(Number(weaponRank) || cr)));
  const light = Math.max(0, Math.round(Number(lightCost) || 0));
  return Math.max(0, (10 - cr) * 2 + (10 - wr) * (light - 1));
}

/** The most dice a Special Page can add, and the most times a die's Max or Min can be raised. */
export const MAX_ADDED_DICE = 3;
export const MAX_RAISES = 5;
/** Raising a die's Max costs 2 Page Points; raising its Min (which raises its Max too) costs 4. */
export const RAISE_MAX_COST = 2;
export const RAISE_MIN_COST = 4;

/**
 * Adding N dice to a Page: `N(N+5)/2` Page Points (3, 7, 12). On a Small or Low Caliber Weapon each
 * die costs 1 less (2, 5, 9), as their "2 instead of 3" says for the first.
 */
export function addDiceCost(n: number, property?: WeaponProperty): number {
  const k = Math.max(0, Math.round(n));
  return (k * (k + 5)) / 2 - (property === "small" || property === "lowCaliber" ? k : 0);
}

/** Act 6, "New Dice Base Rolls": a new die's range by the character's Rank (Rank 9: 2-4 … Rank 1: 5-9). */
export const NEW_DIE_BASE_ROLL: Record<number, { min: number; max: number }> = {
  9: { min: 2, max: 4 },
  8: { min: 2, max: 5 },
  7: { min: 2, max: 6 },
  6: { min: 3, max: 6 },
  5: { min: 3, max: 7 },
  4: { min: 3, max: 8 },
  3: { min: 4, max: 8 },
  2: { min: 4, max: 9 },
  1: { min: 5, max: 9 },
};

export function newDieBaseRoll(rank: number): { min: number; max: number } {
  return NEW_DIE_BASE_ROLL[Math.max(1, Math.min(9, Math.round(Number(rank) || 9)))];
}

/**
 * Heavy and High Caliber: (10 − Weapon Rank) × (Light Cost − 1) ÷ 2, rounded up, extra Page Points
 * (the rulebook says "per Light Cost"). 0 for other properties and for Pages that cost 0 or 1 Light.
 */
export function extraPagePoints(
  property: WeaponProperty | undefined,
  weaponRank: number,
  lightCost: number,
): number {
  if (property !== "heavy" && property !== "highCaliber") return 0;
  const light = Math.max(0, Math.round(Number(lightCost) || 0));
  const rank = Math.max(1, Math.min(9, Math.round(Number(weaponRank) || 9)));
  return Math.max(0, Math.ceil(((10 - rank) * (light - 1)) / 2));
}

/** Medium: 1 extra Weapon Point per Weapon Rank from 9, plus one (Rank 9: 1, Rank 8: 2, … Rank 1: 9). */
export function extraWeaponPoints(
  property: WeaponProperty | undefined,
  weaponRank: number,
): number {
  if (property !== "medium") return 0;
  const rank = Math.max(1, Math.min(9, Math.round(Number(weaponRank) || 9)));
  return 10 - rank;
}

export interface PagePointsLine {
  pageId: string;
  name: string;
  dice: number;
  /** Page Points the dice cost at this Weapon's rate (every die counted). */
  diceCost: number;
  /** Heavy and High Caliber's extra Page Points for this Page's Light Cost. */
  extra: number;
  /** The Page's Page Points from Act 6's formula, before the extra. */
  budget: number;
}

/** Each of a Weapon's Pages: its dice at the Weapon's rate, and any extra Page Points it gets. */
export function weaponPagePoints(
  weapon: Pick<Weapon, "property" | "rank" | "pages">,
  characterRank: number,
): PagePointsLine[] {
  const rank = weapon.rank ?? characterRank;
  return weapon.pages.map((p: Page) => ({
    pageId: p.id,
    name: p.name,
    dice: p.dice.length,
    diceCost: p.dice.length * dieCost(weapon.property),
    extra: extraPagePoints(weapon.property, rank, p.cost),
    budget: pagePointBudget(characterRank, rank, p.cost),
  }));
}
