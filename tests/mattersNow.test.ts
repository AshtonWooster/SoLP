// A character's Passives at the table and which matter now (shared/mattersNow.ts), shown with the
// preference "Advanced clash details" (shared/prefs.ts clashDetails). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { EffectDef, Rule } from "../shared/effects.ts";
import { libraryFacets } from "../shared/facets.ts";
import { heldEffectIds, heldPassives, mattersNow, momentOf } from "../shared/mattersNow.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";
import type { CombatState, Token } from "../shared/types.ts";

const rule = (r: Partial<Rule>): Rule => ({ id: "r", when: "hit", checks: [], actions: [], ...r });
const library: Record<string, EffectDef> = {
  burn: { name: "Burn", kind: "status", decay: "none", rules: [] },
  onHit: { name: "Kindling Edge", kind: "passive", decay: "none", cost: 1, rules: [rule({ actions: [{ kind: "give", effectId: "burn", target: { who: "them" }, amount: { kind: "number", n: 1 } }] })] },
  stoke: { name: "Stoke", kind: "passive", decay: "none", cost: 2, rules: [rule({ when: "turnEnd", actions: [{ kind: "heal", amount: { kind: "effectStacks", effectId: "burn", whose: "them", n: 1, per: 3 } }] })] },
  hide: { name: "Thick Hide", kind: "passive", decay: "none", cost: 1, rules: [rule({ when: "wasHit", actions: [{ kind: "reduceDamage", amount: { kind: "number", n: 1 } }] })] },
  start: { name: "Early Riser", kind: "proficiency", decay: "none", rules: [rule({ when: "turnStart", actions: [{ kind: "gainLight", amount: { kind: "number", n: 1 } }] })] },
};
const facets = libraryFacets(library);

const sheet = {
  augment: { name: "", description: "", passives: [{ id: "a1", name: "Thick Hide", description: "", cost: 1, effectId: "hide" }] },
  weapons: [
    { id: "w", name: "Ashen Sabre", description: "", passives: [{ id: "p1", name: "Kindling Edge", description: "", cost: 1, effectId: "onHit" }], pages: [{ id: "pg", dice: [{ effectIds: ["die1"] }], effectIds: ["use1"] }] },
    { id: "b", name: "Broken Axe", description: "", broken: true, passives: [{ id: "p2", name: "Stoke", description: "", cost: 2, effectId: "stoke" }], pages: [] },
  ],
  armor: null,
  proficiencies: [{ id: "f1", name: "Early Riser", description: "", effectId: "start" }],
  inventory: { items: [], trinket: null },
} as never;

const token = (id: string, name: string, effects: Token["effects"] = []): Token => ({ id, name, effects }) as unknown as Token;
const combat = (over: Partial<CombatState>): CombatState =>
  ({ round: 1, order: [{ tokenId: "me" }, { tokenId: "hound" }], turn: 1, phase: "actions", slots: [], pages: {}, decks: {}, counters: {}, movementLeft: 0, ...over }) as unknown as CombatState;

test("the preference is off by default and saved like the others", () => {
  assert.equal(DEFAULT_PREFS.clashDetails, false);
  assert.equal(prefsOf({ clashDetails: true }).clashDetails, true);
  assert.equal(prefsOf({ clashDetails: "yes" }).clashDetails, false);
});

test("a character's Passives and Proficiencies, broken gear left out", () => {
  assert.deepEqual(
    heldPassives(sheet).map((p) => [p.name, p.source]),
    [["Thick Hide", "Augment"], ["Kindling Edge", "Ashen Sabre"], ["Early Riser", "Proficiency"]],
  );
  assert.deepEqual([...heldEffectIds(sheet)].sort(), ["die1", "hide", "onHit", "start", "use1"]);
});

test("outside combat nothing is lit", () => {
  assert.equal(momentOf(undefined, {}, "me"), null);
  assert.equal(momentOf(combat({}), {}, "someone-else"), null);
  assert.equal(mattersNow(facets.onHit, null, library), undefined);
});

test("slotted Pages light Clash and hit Passives; being targeted lights being-hit ones; the turn lights turn ones", () => {
  const tokens = { me: token("me", "Vesna"), hound: token("hound", "Ash Hound", [{ id: "e", name: "Burn", count: 7, description: "", defId: "burn" }]) };
  const mine = momentOf(combat({ slots: [{ id: "s", ownerId: "me", die: 0, pageId: "pg", targets: [{ tokenId: "hound", die: 0 }] }] as never }), tokens, "me")!;
  assert.equal(mattersNow(facets.onHit, mine, library), "1 Page slotted");
  assert.equal(mattersNow(facets.stoke, mine, library), "Ash Hound has 7 Burn", "a status on the target makes its payoff matter");
  assert.equal(mattersNow(facets.hide, mine, library), undefined);
  assert.equal(mattersNow(facets.start, mine, library), undefined, "not my turn");

  const targeted = momentOf(combat({ turn: 0, slots: [{ id: "s", ownerId: "hound", die: 0, pageId: "x", targets: [{ tokenId: "me", die: 0 }] }] as never }), tokens, "me")!;
  assert.equal(mattersNow(facets.hide, targeted, library), "Targeted by 1 Page");
  assert.equal(mattersNow(facets.start, targeted, library), "Your turn");
  assert.equal(mattersNow(facets.stoke, targeted, library), "Ash Hound has 7 Burn", "the attacker's statuses count too");
});

test("a Passive that only gives a status isn't lit just because someone has it", () => {
  const tokens = { me: token("me", "Vesna"), hound: token("hound", "Ash Hound", [{ id: "e", name: "Burn", count: 3, description: "", defId: "burn" }]) };
  const quiet = momentOf(combat({ turn: 1, slots: [{ id: "s", ownerId: "hound", die: 0, pageId: "x", targets: [{ tokenId: "me", die: 0 }] }] as never }), tokens, "me")!;
  assert.equal(mattersNow(facets.onHit, quiet, library), undefined, "it only gives Burn, and none of my Pages are slotted to hit with");
});
