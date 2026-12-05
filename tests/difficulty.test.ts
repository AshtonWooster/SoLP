// The encounter difficulty estimate (shared/encounters.ts): Rank, dice, Health and Passive Cost on
// both sides. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { characterCombatant, encounterDifficulty, partyCombatants, refHealth, STANDARD_HEALTH, threat, threatParts } from "../shared/encounters.ts";
import { DEFAULT_STAT_FORMULAS, LEGACY_STAT_FORMULAS } from "../shared/formulas.ts";
import type { Character } from "../shared/character.ts";

test("usual Health by Rank follows the game's Health formula", () => {
  assert.equal(STANDARD_HEALTH(9), 80);
  assert.equal(refHealth(DEFAULT_STAT_FORMULAS)(9), 80);
  assert.equal(refHealth(DEFAULT_STAT_FORMULAS)(5), 144);
  assert.equal(refHealth(LEGACY_STAT_FORMULAS)(9), 30);
});

test("Health and Passive Cost weigh in; missing ones count as average", () => {
  assert.deepEqual(threatParts({ rank: 9 }), { base: 1, dice: 1, health: 1, passives: 1 });
  // Usual Health: 1×. Four times the usual: 2× (Health lasts, so it counts by its square root).
  assert.equal(threatParts({ rank: 9, hp: 80 }).health, 1);
  assert.equal(threatParts({ rank: 9, hp: 320 }).health, 2);
  assert.equal(threatParts({ rank: 9, hp: 20 }).health, 0.5);
  assert.equal(threatParts({ rank: 9, passiveCost: 5 }).passives, 1.4);
  assert.equal(threatParts({ rank: 9, passiveCost: -5 }).passives, 0.6);
  assert.equal(threatParts({ rank: 9, passiveCost: 99 }).passives, 2);
  assert.equal(threat({ rank: 7, hp: 4 * STANDARD_HEALTH(7), passiveCost: 5 }), 3 * 2 * 1.4);
});

test("the party is weighed the same way as the enemies", () => {
  const party = [{ rank: 8 }, { rank: 8 }];
  const even = [{ rank: 8 }, { rank: 8 }];
  assert.equal(encounterDifficulty(even, party)!.level, "fair");
  // The same enemies with much more Health for their Rank tip it to Deadly.
  const tough = even.map((e) => ({ ...e, hp: 4 * STANDARD_HEALTH(8) }));
  assert.equal(encounterDifficulty(tough, party)!.level, "deadly");
  // A party with big dice and costly Passives makes it Easy.
  const strong = party.map((p) => ({ ...p, dice: [{ sides: 20, basePower: 10 }], passiveCost: 20 }));
  assert.equal(encounterDifficulty(even, strong)!.level, "easy");
});

test("the reason names both sides and the biggest difference", () => {
  const party = [{ rank: 8 }, { rank: 8 }, { rank: 7 }];
  const g = encounterDifficulty([{ rank: 5, hp: 4 * STANDARD_HEALTH(5) }, { rank: 5, hp: 4 * STANDARD_HEALTH(5) }], party)!;
  assert.equal(g.level, "deadly");
  assert.equal(g.reason, "Likely deadly: 2 Rank 5 enemies against 1 Rank 7 and 2 Rank 8 characters; they have more Health for their Rank.");
  const h = encounterDifficulty([{ rank: 9 }], [{ rank: 9, dice: [{ sides: 12, basePower: 3 }] }])!;
  assert.equal(h.reason, "Likely fair: 1 Rank 9 enemy against 1 Rank 9 character; the party's dice are bigger.");
  // Small differences aren't mentioned.
  assert.equal(encounterDifficulty([{ rank: 8 }], [{ rank: 8, hp: 1.1 * STANDARD_HEALTH(8) }])!.reason, "Likely fair: 1 Rank 8 enemy against 1 Rank 8 character.");
  // Many Ranks are summed up.
  const many = encounterDifficulty([{ rank: 9 }, { rank: 8 }, { rank: 7 }, { rank: 6 }], party)!;
  assert.match(many.reason, /^Likely \w+: 1 Rank 6, 1 Rank 7 and 2 more enemies against/);
});

test("a character sheet becomes a combatant: Weapon and E.G.O. dice, max Health, Passive Cost", () => {
  const c = {
    rank: 8,
    primary: { fortitude: 2, prudence: 0, justice: 0, temperance: 0 },
    weapons: [{ pages: [{ dice: [{ sides: 6, basePower: 1 }] }], passives: [{ cost: 2 }] }],
    armor: { pages: [{ dice: [{ sides: 4, basePower: 0 }] }], passives: [{ cost: -1 }] },
    augment: { passives: [{ cost: 3 }] },
    ego: [{ dice: [{ sides: 10, basePower: 2 }] }],
  } as unknown as Character;
  const got = characterCombatant(c, 116);
  // Armor has no Pages: dice saved on old Armor Pages don't count.
  assert.deepEqual(got, { rank: 8, dice: [{ sides: 6, basePower: 1 }, { sides: 10, basePower: 2 }], hp: 116, passiveCost: 4 });
  assert.deepEqual(characterCombatant({ rank: 9 }), { rank: 9 });
  // With the standard formula: 64 + 2×16 + 2×10.
  assert.equal(partyCombatants({ a: c }, DEFAULT_STAT_FORMULAS)[0].hp, 116);
});
