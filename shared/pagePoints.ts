// Page Points and Weapon Points (Act 4, "Creating a Weapon"). The rulebook gives only the parts the
// Weapon properties change: what a new die costs, Heavy and High Caliber's extra Page Points, and
// Medium's extra Weapon Points. How many points a Page or Weapon starts with, and what else they buy,
// is in "Creating Pages", which is empty so far: the app shows these as a guide and checks nothing.
import type { Page, Weapon, WeaponProperty } from "./character.ts";

/** What adding a new die to a Page costs, in Page Points: 3, or 2 on a Small or Low Caliber Weapon. */
export function dieCost(property: WeaponProperty | undefined): number {
  return property === "small" || property === "lowCaliber" ? 2 : 3;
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
  }));
}
