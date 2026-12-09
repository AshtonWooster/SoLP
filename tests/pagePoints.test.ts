// Page Points and Weapon Points (Act 4, "Creating a Weapon"), as far as the rulebook defines them.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page, Weapon } from "../shared/character.ts";
import {
  dieCost,
  extraPagePoints,
  extraWeaponPoints,
  weaponPagePoints,
} from "../shared/pagePoints.ts";

test("a new die costs 3 Page Points, or 2 on Small and Low Caliber Weapons", () => {
  assert.equal(dieCost(undefined), 3);
  assert.equal(dieCost("medium"), 3);
  assert.equal(dieCost("heavy"), 3);
  assert.equal(dieCost("highCaliber"), 3);
  assert.equal(dieCost("small"), 2);
  assert.equal(dieCost("lowCaliber"), 2);
});

test("Heavy and High Caliber: (10 − Weapon Rank) × (Light − 1) ÷ 2, rounded up", () => {
  assert.equal(extraPagePoints("heavy", 9, 1), 0);
  assert.equal(extraPagePoints("heavy", 9, 2), 1); // 1 × 1 ÷ 2 = 0.5 → 1
  assert.equal(extraPagePoints("heavy", 7, 3), 3); // 3 × 2 ÷ 2
  assert.equal(extraPagePoints("highCaliber", 4, 4), 9); // 6 × 3 ÷ 2
  assert.equal(extraPagePoints("heavy", 5, 0), 0); // never negative
  assert.equal(extraPagePoints("small", 1, 5), 0);
  assert.equal(extraPagePoints("medium", 1, 5), 0);
});

test("Medium: 1 extra Weapon Point per Rank from 9, plus one (the rulebook's examples)", () => {
  assert.equal(extraWeaponPoints("medium", 9), 1);
  assert.equal(extraWeaponPoints("medium", 8), 2);
  assert.equal(extraWeaponPoints("medium", 1), 9);
  assert.equal(extraWeaponPoints("heavy", 8), 0);
});

test("a Weapon's Pages, each with its dice at the Weapon's rate; the Weapon's Rank defaults to the character's", () => {
  const page = (id: string, dice: number, cost: number) =>
    ({
      id,
      name: id,
      cost,
      dice: Array.from({ length: dice }, () => ({})),
    }) as unknown as Page;
  const w = {
    property: "heavy",
    pages: [page("Slam", 2, 3), page("Jab", 1, 1)],
  } as unknown as Weapon;
  assert.deepEqual(weaponPagePoints(w, 7), [
    { pageId: "Slam", name: "Slam", dice: 2, diceCost: 6, extra: 3, budget: 12 },
    { pageId: "Jab", name: "Jab", dice: 1, diceCost: 3, extra: 0, budget: 6 },
  ]);
  assert.equal(weaponPagePoints({ ...w, rank: 9 }, 1)[0].extra, 1);
  assert.equal(weaponPagePoints({ ...w, property: "small" }, 7)[0].diceCost, 4);
});
