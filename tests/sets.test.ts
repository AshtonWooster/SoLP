// Set bonuses (shared/sets.ts): Weapons, Armor and Trinkets can belong to a named set, and a Passive
// can check how many pieces of it its owner wears. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { cleanEffect, describeEffect, type EffectDef } from "../shared/effects.ts";
import { cleanEquipment } from "../shared/equipmentLibrary.ts";
import { cleanTemplate } from "../shared/ruleset.ts";
import { cleanSetName, setPieces } from "../shared/sets.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

test("worn Weapons, Armor and the slotted Trinket count toward their set, whatever the case", () => {
  const w = (set?: string, broken?: boolean) => ({ id: "w", name: "W", description: "", passives: [], pages: [], hands: 1 as const, ...(set ? { set } : {}), ...(broken ? { broken } : {}) });
  const c = {
    weapons: [w("Ashen Vow"), w("ashen  vow ", true), w()],
    armor: { id: "a", name: "A", description: "", passives: [], pages: [], resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, set: "Ashen Vow" },
    inventory: { slotCount: 9, items: [{ id: "t2", name: "Spare", description: "", kind: "trinket" as const, stacking: false, count: 1, maxStack: 1, set: "Ashen Vow" }], trinket: { id: "t", name: "Ring", description: "", kind: "trinket" as const, stacking: false, count: 1, maxStack: 1, set: "ASHEN VOW" } },
  };
  assert.deepEqual(setPieces(c), { "ashen vow": 4 }, "a Trinket in the bag doesn't count");
  assert.deepEqual(setPieces(c, { skipBroken: true }), { "ashen vow": 3 }, "with Equipment can break, Broken gear doesn't");
  assert.equal(setPieces({ weapons: [w()], armor: c.armor && { ...c.armor, set: undefined }, inventory: { ...c.inventory, trinket: null } }), undefined);
  assert.equal(cleanSetName("  Ashen   Vow "), "Ashen Vow");
  assert.equal(cleanSetName("   "), undefined);
});

test("the set name is saved on library Weapons, Armor and Trinkets, and older gear stays the same", () => {
  assert.equal(cleanEquipment({ id: "x", name: "Blade", hands: 1, set: " Ashen Vow " }).set, "Ashen Vow");
  assert.equal("set" in cleanEquipment({ id: "x", name: "Blade", hands: 1 }), false);
  assert.equal(cleanTemplate({ name: "Ring", kind: "trinket", set: "Ashen Vow" })!.set, "Ashen Vow");
  assert.equal(cleanTemplate({ name: "Rock", kind: "item", set: "Ashen Vow" })!.set, undefined, "only Trinkets join sets");
});

test("a Passive's set check turns it on only with enough pieces worn", () => {
  const twoPiece: EffectDef = {
    name: "Ashen Vow (2)",
    kind: "passive",
    decay: "none",
    cost: 0,
    rules: [{ id: "r1", when: "hit", checks: [{ kind: "setPieces", text: "Ashen Vow", cmp: "atLeast", n: 2 }], actions: [{ kind: "extraDamage", amount: { kind: "number", n: 10 } }] }],
  };
  assert.deepEqual(cleanEffect(twoPiece), twoPiece);
  assert.equal(describeEffect(twoPiece), 'When I hit someone, if I wear at least 2 pieces of the "Ashen Vow" set, deal 10 extra damage.');
  const run = (sets?: Record<string, number>) => {
    const slash: Page = { id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 1, basePower: 4 }], effect: "" };
    const res = (): Token["resources"] => ({ hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });
    const table: TableState = {
      map: { name: "m", width: 16, height: 10 },
      tokens: {
        roland: { id: "roland", name: "Roland", side: "player", x: 2, y: 2, color: "#fff", resources: res(), ownerId: "p1", justice: 100 },
        rat: { id: "rat", name: "Rat", side: "enemy", x: 3, y: 2, color: "#fff", resources: res(), justice: -100, pages: [{ ...slash, id: "bite" }] },
      },
      log: [],
    };
    const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [], passiveEffects: ["vow"], stats: { justice: 4 }, ...(sets ? { sets } : {}) };
    const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => (id === "vow" ? twoPiece : undefined) };
    const act = (a: Parameters<typeof applyAction>[1], who: Actor = p1) => applyAction(table, a, who, ctx);
    act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
    act({ type: "aim", source: "hand", cardId: table.combat!.decks.roland.hand[0].id });
    act({ type: "slot", targets: ["rat"] });
    act({ type: "endTurn" });
    act({ type: "endTurn" }, gm);
    return table.tokens.rat.resources.hp;
  };
  assert.equal(run(), 30 - 5, "no set pieces: just the die");
  assert.equal(run({ "ashen vow": 1 }), 30 - 5);
  assert.equal(run({ "ashen vow": 2 }), 30 - 15);
});
