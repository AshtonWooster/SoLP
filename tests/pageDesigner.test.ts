// The Page designer's rule hints (shared/pageDesigner.ts): Offensive Type on dice, Page Points and
// what each change costs, how far each Page type reaches, and the effect menu's groups and search.
// Also checks the designer keeps the props the Learn lessons and every host rely on.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { EffectDef } from "../shared/effects.ts";
import { breaksOffensiveType, effectsByWhen, matchesSearch, offensiveMismatches, offensiveTypeHint, pagePointsGuide, propertyLabel, reachNote } from "../shared/pageDesigner.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("dice types that break the Weapon's Offensive Type; Block and Evade never do", () => {
  const slash = { offensiveType: "slash" as const, name: "Cinder Blade" };
  assert.equal(breaksOffensiveType("slash", slash), false);
  assert.equal(breaksOffensiveType("pierce", slash), true);
  assert.equal(breaksOffensiveType("blunt", slash), true);
  assert.equal(breaksOffensiveType("block", slash), false);
  assert.equal(breaksOffensiveType("evade", slash), false);
  // No Weapon, or one without an Offensive Type: nothing is flagged.
  assert.equal(breaksOffensiveType("pierce", undefined), false);
  assert.equal(breaksOffensiveType("pierce", {}), false);
  assert.deepEqual(offensiveMismatches([{ kind: "slash" }, { kind: "pierce" }, { kind: "block" }, { kind: "blunt" }], slash), [1, 3]);
  assert.match(offensiveTypeHint("pierce", slash), /Cinder Blade attacks with Slash only/);
  assert.equal(offensiveTypeHint("evade", slash), "");
});

test("Page Points follow Act 6's formula, with Heavy's extra and the price of each change", () => {
  // Rank 7 character, Rank 7 Small Weapon, 3 Light: (10-7)*2 + (10-7)*(3-1) = 12.
  const small = pagePointsGuide({ cost: 3 }, { property: "small", rank: 7 }, 7);
  assert.equal(small.budget, 12);
  assert.equal(small.extra, 0);
  assert.equal(small.total, 12);
  assert.deepEqual(small.addDice, [2, 5, 9]);
  assert.equal(small.perDie, 2);
  assert.deepEqual(small.newDie, { min: 2, max: 6 });
  assert.equal(small.raiseMax, 2);
  assert.equal(small.raiseMin, 4);
  // A Weapon with no Rank of its own uses the character's.
  assert.equal(pagePointsGuide({ cost: 1 }, {}, 9).weaponRank, 9);
  assert.deepEqual(pagePointsGuide({ cost: 1 }, {}, 9).addDice, [3, 7, 12]);
  // Heavy, Weapon Rank 8, 3 Light: ceil((10-8)*(3-1)/2) = 2 extra.
  const heavy = pagePointsGuide({ cost: 3 }, { property: "heavy", rank: 8 }, 8);
  assert.equal(heavy.extra, 2);
  assert.equal(heavy.total, heavy.budget + 2);
  assert.equal(propertyLabel({ property: "small" }), "Small · new die 2 PP");
  assert.equal(propertyLabel({}), "");
});

test("each Page type says how far it reaches, from its Weapon when there is one", () => {
  const blade = { name: "Cinder Blade", meleeRange: 2, rangedRange: undefined, category: "melee" as const };
  assert.equal(reachNote("melee", blade), "Reaches 2 tiles from Cinder Blade.");
  assert.equal(reachNote("massSummation", blade), "Hits everyone within 2 tiles (Cinder Blade's range).");
  assert.match(reachNote("melee"), /Melee range \(1 tile by default\)/);
  assert.match(reachNote("massIndividual"), /3 tiles with no Weapon/);
  // Instant Pages set their own range in the designer.
  assert.equal(reachNote("instant", blade), "");
});

test("the effect menu groups Dice effects by when they fire, and searches names and notes", () => {
  const fx = (name: string, when?: string, note?: string): EffectDef => ({ name, kind: "die", decay: "none", note, rules: when ? [{ id: "r", when, checks: [], actions: [] }] : [] }) as unknown as EffectDef;
  const groups = effectsByWhen([
    ["a", fx("Searing", "hit")],
    ["b", fx("Poise Up", "use")],
    ["c", fx("Bleed", "hit")],
    ["d", fx("Flavour", undefined, "Just words")],
    ["e", fx("Kindling", "clashWin")],
  ]);
  assert.deepEqual(
    groups.map((g) => [g.label, g.items.map(([id]) => id)]),
    [
      ["When its Page is used", ["b"]],
      ["When it hits", ["c", "a"]],
      ["When it wins a Clash", ["e"]],
      ["Written only (not automated)", ["d"]],
    ],
  );
  assert.equal(matchesSearch(fx("Searing Burn"), "burn"), true);
  assert.equal(matchesSearch(fx("Flavour", undefined, "Just words"), "just flav"), true);
  assert.equal(matchesSearch(fx("Searing"), "bleed"), false);
  assert.equal(matchesSearch(fx("Searing"), ""), true);
});

test("the designer keeps the props hosts and the Learn lessons use, and the controls lesson goals need", () => {
  const card = read("src/components/player/LorCard.tsx");
  // Hosts that pass only the Page still work: everything new is optional.
  assert.match(card, /export function PageCardEditor\(\{\s*page,\s*onChange,\s*onRemove,\s*artFolder,/);
  for (const opt of ["context?: PageContext", "ribbon?: PageRibbon", "actions?: React.ReactNode", "status?: string", "onDone?: () => void"]) assert.ok(card.includes(opt), opt);
  // Lessons add dice and turn on Counter: those controls keep their names.
  for (const label of ['aria-label={`Add a ${DIE_NAMES[k]} die`}', 'role="switch"', 'aria-label="Page name"', 'aria-label="Page type"', 'aria-label="Basic or Special"']) assert.ok(card.includes(label), label);
  // The Design a Page lesson passes its Weapon and Rank, so a new die rolls Rank 9's 2-4 as the lesson says.
  assert.match(read("src/components/learn/GearStages.tsx"), /context=\{\{ weapon: w, characterRank: 9/);
});
