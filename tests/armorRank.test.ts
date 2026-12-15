import { test } from "node:test";
import assert from "node:assert/strict";
import {
  armorFitsRank,
  armorLevels,
  ARMOR_BY_RANK,
  describeLevels,
  fitArmorToRank,
  RESISTANCE_STEPS,
  stepResistance,
} from "../shared/armorRank.ts";
import { blankArmor, blankCharacter, characterChecks } from "../shared/ruleset.ts";
import {
  armorByRankOn,
  sheetCheckOptions,
  type GameDoc,
} from "../shared/types.ts";
import { SWITCHES } from "../shared/gameSettings.ts";

const res = (slash: number, pierce: number, blunt: number) => ({
  slash,
  pierce,
  blunt,
});

test("armor by Rank: Act 4's table, three levels each, most damage first", () => {
  assert.deepEqual(
    Object.keys(ARMOR_BY_RANK).map(Number).sort(),
    [1, 2, 3, 4, 5, 6, 7, 8, 9],
  );
  assert.deepEqual(armorLevels(9, "hp"), [2, 1.5, 1]);
  assert.deepEqual(armorLevels(9, "stagger"), [2, 2, 1]);
  assert.deepEqual(armorLevels(5, "hp"), [1, 1, 1]);
  assert.deepEqual(armorLevels(4, "stagger"), [1, 1, 1]);
  assert.deepEqual(
    armorLevels(1, "hp"),
    [1 * 0.5, 0.5, 0.25].sort((a, b) => b - a),
  );
  assert.equal(describeLevels(armorLevels(9, "hp")), "1 Fatal, 1 Weak");
  assert.equal(
    describeLevels(armorLevels(1, "stagger")),
    "2 Endured, 1 Ineffective",
  );
  assert.equal(describeLevels(armorLevels(5, "hp")), "All Normal");
  // Out-of-range Ranks clamp.
  assert.deepEqual(armorLevels(12, "hp"), armorLevels(9, "hp"));
});

test("armor by Rank: any Damage Type can take the levels; fitting keeps which ones are weak", () => {
  const armor = {
    resistances: res(1, 2, 1.5),
    staggerResistances: res(2, 1, 2),
  };
  assert.deepEqual(armorFitsRank(armor, 9), { hp: true, stagger: true });
  assert.deepEqual(armorFitsRank(armor, 8), { hp: false, stagger: false });
  const fit = fitArmorToRank(armor, 8);
  assert.deepEqual(
    fit.resistances,
    res(1, 1.5, 1),
    "pierce was the weakest, so it keeps the one Weak",
  );
  assert.deepEqual(
    fit.staggerResistances,
    res(2, 1, 1.5),
    "slash and blunt were the weakest: Fatal and Weak in that order",
  );
  assert.deepEqual(armorFitsRank(fit, 8), { hp: true, stagger: true });
  // All Normal armor fitted to Rank 1 gets its levels in Damage Type order.
  assert.deepEqual(
    fitArmorToRank(
      { resistances: res(1, 1, 1), staggerResistances: res(1, 1, 1) },
      1,
    ).resistances,
    res(0.5, 0.5, 0.25),
  );
});

test("armor by Rank: every game since the 5 December rulebook; Still to do checks the armor at its own Rank", () => {
  assert.ok(!SWITCHES.some((s) => s.key === "armorByRank"), "no Game setting");
  const game = (settings: object) => ({ settings }) as unknown as GameDoc;
  assert.equal(armorByRankOn(game({})), true);
  assert.equal(armorByRankOn(game({ armorByRank: false })), true, "an old saved false doesn't turn it off");
  assert.deepEqual(sheetCheckOptions(game({})), {
    weaponProperties: true,
    armorByRank: true,
    proficiencyRanks: true,
  });
  const c = blankCharacter("u", "Roland");
  c.armor = {
    id: "a",
    name: "Coat",
    description: "",
    passives: [],
    pages: [],
    resistances: res(1, 1, 1),
    staggerResistances: res(1, 1, 1),
  };
  const armorChecks = (opts: object) =>
    characterChecks(c, opts).filter((ch) =>
      ch.text.includes("resistances are"),
    );
  assert.equal(armorChecks({}).length, 0, "off: no armor checks");
  assert.deepEqual(
    armorChecks({ armorByRank: true }).map((ch) => ch.ok),
    [false, false],
    "Rank 9 armor can't be all Normal",
  );
  c.armor.rank = 5;
  assert.deepEqual(
    armorChecks({ armorByRank: true }).map((ch) => ch.ok),
    [true, true],
    "Rank 5 armor is all Normal",
  );
});

// Regression: loading a game crashed with "Cannot read properties of undefined (reading 'slash')"
// when "Armor follows its Rank" was on and a character's armor was saved without Stagger (or Health)
// resistances. The game page runs these checks for every character on load.
test("armor saved without resistances reads as Normal and doesn't crash the checks", () => {
  const c = blankCharacter("uid", "Old save");
  const armor = { ...blankArmor(), name: "Old coat" } as Record<string, unknown>;
  delete armor.staggerResistances;
  c.armor = armor as unknown as typeof c.armor;
  assert.doesNotThrow(() => characterChecks(c, { armorByRank: true }));
  delete armor.resistances;
  assert.doesNotThrow(() => characterChecks(c, { armorByRank: true }));
  const fits = armorFitsRank(c.armor!, 5);
  assert.deepEqual(fits, { hp: true, stagger: true }, "missing sets count as all Normal");
  const fitted = fitArmorToRank(c.armor!, 9);
  assert.deepEqual(armorFitsRank(fitted, 9), { hp: true, stagger: true }, "fitting fills the missing sets");
});

test("equipmentSummary handles armor without resistances", async () => {
  const { equipmentSummary } = await import("../shared/equipmentLibrary.ts");
  const c = blankCharacter("uid", "Old save");
  const armor = { ...blankArmor(), name: "Old coat" } as Record<string, unknown>;
  delete armor.resistances;
  assert.match(equipmentSummary(armor as never), /^Resist S1 P1 B1/);
});

test("resistance arrows step between the official multipliers only", () => {
  assert.deepEqual(RESISTANCE_STEPS, [0, 0.25, 0.5, 1, 1.5, 2]);
  // Up from Immune walks every official value to Fatal, and stops there.
  const ups = [0];
  for (let i = 0; i < 6; i++) ups.push(stepResistance(ups[ups.length - 1], 1));
  assert.deepEqual(ups, [0, 0.25, 0.5, 1, 1.5, 2, 2]);
  assert.equal(stepResistance(0, -1), 0);
  assert.equal(stepResistance(1, -1), 0.5);
  // A typed custom value snaps to the nearest official one in that direction.
  assert.equal(stepResistance(0.8, 1), 1);
  assert.equal(stepResistance(0.8, -1), 0.5);
  assert.equal(stepResistance(1.2, 1), 1.5);
  assert.equal(stepResistance(3, -1), 2);
  assert.equal(stepResistance(3, 1), 3);
  assert.equal(stepResistance(0.1, -1), 0);
});
