// Dec 12 effect options: "Ignore changes to the die's Power, Min and Max" on the die it clashes with
// (or both dice), and "Skip a turn" for several turns in a row, or starting with the current one.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Inventory, InventoryItem, Page } from "../shared/character.ts";
import { activeToken } from "../shared/combat.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { CAP_SELF, cleanEffect, describeEffect, IGNORE_WHOSE_OPTIONS, MAX_SKIP_TURNS, type Action, type EffectDef, type Rule } from "../shared/effects.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash = (fp: number): Page => ({ id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", fp)], effect: "" });
const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });
const passive = (rules: Omit<Rule, "id">[], extra: Partial<EffectDef> = {}): EffectDef => ({ name: "P", kind: "passive", decay: "none", cost: 1, rules: rules.map(rule), ...extra });
const onRoll = (...actions: Action[]) => passive([{ when: "roll", checks: [], actions }]);
const num = (k: number) => ({ kind: "number" as const, n: k });
const res = (): Token["resources"] => ({ hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });
const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({ id, name: id, side, x, y: 2, color: "#fff", resources: res(), ...extra });

/** Roland (player, always first, Slash 5) next to a Rat (enemy, Bite 1). */
function setup(opts: { page?: Page; library?: Record<string, EffectDef>; passives?: string[]; rat?: Partial<Token>; items?: InventoryItem[] } = {}) {
  const page = opts.page ?? slash(5);
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }),
      rat: token("rat", "enemy", 3, { justice: -100, pages: [{ ...slash(1), id: "bite", name: "Bite" }], deck: [{ pageId: "bite", copies: 10 }], ...opts.rat }),
    },
    log: [],
  };
  const library = { ...opts.library };
  const loadout: Loadout = { pages: { [page.id]: page }, deck: Array(12).fill(page.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const sheet = { ahn: 0, inventory: { slotCount: 9, items: opts.items ?? [], trinket: null } as Inventory };
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? loadout : undefined),
    effectDef: (id) => library[id],
    sheets: { players: () => ["p1"], sheet: (uid) => (uid === "p1" ? sheet : undefined), item: () => undefined, save: (_u, change) => void (change.items && (sheet.inventory.items = change.items)) },
  };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const hp = (id: string) => table.tokens[id].resources.hp;
  return {
    table,
    act,
    hp,
    /** Roland slots his Page on the Rat; the Rat answers with Bite on his Speed Die; it clashes at the start of his next turn. */
    clash() {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
      act({ type: "endTurn" }, p1);
      const bite = table.combat!.decks.rat.hand.find((c) => c.pageId === "bite")!;
      act({ type: "aim", source: "hand", cardId: bite.id }, gm);
      act({ type: "slot", targets: ["roland"], targetDie: 0 }, gm);
      act({ type: "endTurn" }, gm);
    },
    /** Roland's Page lands on the Rat One-Sided. */
    land() {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
      act({ type: "endTurn" }, p1);
      act({ type: "endTurn" }, gm);
    },
  };
}

// ---- Ignore changes … on the die it clashes with, or both dice ----

const ignore = (whose?: "them" | "both", which?: "gains" | "losses"): Action => ({ kind: "ignorePower", amount: num(1), ...(which ? { ignore: which } : {}), ...(whose ? { whose } : {}) });
const plus = (k: number): Action => ({ kind: "addPower", amount: num(k) });

test("a die can make the die it clashes with ignore its Power changes", () => {
  // The Rat's Bite gets +6 Power (7), beating Roland's Slash 5.
  const rat = { passiveEffects: ["rage"] };
  const plain = setup({ library: { rage: onRoll(plus(6)) }, rat });
  plain.clash();
  assert.equal(plain.hp("roland"), 30 - 7, "the Rat's 7 wins");
  assert.equal(plain.hp("rat"), 30);
  // Roland's "on the die it clashes with": the Bite rolls 1, and Roland's 5 wins.
  const them = setup({ library: { rage: onRoll(plus(6)), calm: onRoll(ignore("them")) }, passives: ["calm"], rat });
  them.clash();
  assert.equal(them.hp("roland"), 30);
  assert.equal(them.hp("rat"), 30 - 5);
  assert.ok(them.table.log.some((l) => l.includes("rat's die ignores changes to its Power, Min and Max")));
  // The default (the rolled die) still only protects Roland's own die: the Rat keeps its +6.
  const mine = setup({ library: { rage: onRoll(plus(6)), calm: onRoll(ignore()) }, passives: ["calm"], rat });
  mine.clash();
  assert.equal(mine.hp("roland"), 30 - 7);
});

test("both dice in the Clash ignore changes; gains or losses only still apply", () => {
  // Roland +3 (8) vs the Rat +6 (7): both ignore, so 5 vs 1.
  const rat = { passiveEffects: ["rage"] };
  const both = setup({ library: { rage: onRoll(plus(6)), calm: onRoll(plus(3), ignore("both")) }, passives: ["calm"], rat });
  both.clash();
  assert.equal(both.hp("rat"), 30 - 5, "Roland's 5, not 8");
  // Only losses ignored on the other die: its +6 gain still counts.
  const losses = setup({ library: { rage: onRoll(plus(6)), calm: onRoll(ignore("them", "losses")) }, passives: ["calm"], rat });
  losses.clash();
  assert.equal(losses.hp("roland"), 30 - 7);
});

test("a Dice effect on the Page's die can make the die it clashes with ignore changes", () => {
  const steady: EffectDef = { name: "Steady", kind: "die", decay: "none", rules: [rule({ when: "roll", checks: [], actions: [ignore("them")] })] };
  const page = { ...slash(5), dice: [{ ...die("slash", 5), effectIds: ["steady"] }] };
  const s = setup({ page, library: { steady, rage: onRoll(plus(6)) }, rat: { passiveEffects: ["rage"] } });
  s.clash();
  assert.equal(s.hp("rat"), 30 - 5);
  assert.equal(s.hp("roland"), 30);
});

test("Ignore changes, whose die: menus, words and cleaning", () => {
  for (const whose of ["them", "both"] as const) {
    const def = onRoll(ignore(whose, "gains"));
    assert.deepEqual(cleanEffect(def), def);
  }
  assert.equal(describeEffect(onRoll(ignore("them"))), "When I roll a die, the die it clashes with ignores changes to its Power, Min and Max.");
  assert.equal(describeEffect(onRoll(ignore("both", "losses"))), "When I roll a die, both dice in the Clash ignore anything that lowers their Power, Min and Max.");
  assert.equal(cleanEffect(onRoll({ ...ignore(), whose: "nonsense" as never })).rules[0].actions[0].whose, undefined);
  // whose only belongs on ignorePower.
  assert.equal(cleanEffect(onRoll({ ...plus(1), whose: "them" })).rules[0].actions[0].whose, undefined);
  assert.deepEqual(IGNORE_WHOSE_OPTIONS.map((o) => o.value), ["mine", "them", "both"]);
});

// ---- Skip a turn: several turns, or starting with the current one ----

const skip = (extra: Partial<Action> = {}, who: "me" | "them" = "them"): Action => ({ kind: "skipTurn", target: { who }, amount: num(1), ...extra });

test("Skip a turn for 2 turns: the one I hit skips their next two turns", () => {
  const stun = passive([{ when: "hit", checks: [], actions: [skip({ turns: 2 })] }], { maxCopies: 1 });
  const s = setup({ library: { stun }, passives: ["stun"] });
  s.land();
  assert.deepEqual(s.table.combat!.skip, ["rat", "rat"]);
  assert.ok(s.table.log.some((l) => l.includes("rat will skip their next 2 turns")));
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)?.id, "roland");
  assert.equal(s.table.combat!.round, 3);
  assert.deepEqual(s.table.combat!.skip, ["rat"], "one turn left to skip");
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)?.id, "roland");
  assert.equal(s.table.combat!.round, 4);
  assert.equal(s.table.combat!.skip, undefined);
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)?.id, "rat", "the Rat acts again");
  assert.equal(s.table.combat!.phase, "actions");
});

test("skips don't add up: the longest one wins", () => {
  const stun = passive([{ when: "hit", checks: [], actions: [skip({ turns: 2 }), skip(), skip({ turns: 3 })] }], { maxCopies: 1 });
  const s = setup({ library: { stun }, passives: ["stun"] });
  s.land();
  assert.deepEqual(s.table.combat!.skip, ["rat", "rat", "rat"]);
});

test("skip starting with the current turn: used during my own Combat Actions, my turn ends", () => {
  const daze: EffectDef = { name: "Daze", kind: "die", decay: "none", rules: [rule({ when: "use", checks: [], actions: [skip({ now: true, turns: 2 }, "me")] })] };
  const bomb: InventoryItem = { id: "bomb", name: "Dud", description: "", kind: "item", stacking: true, count: 1, maxStack: 5, usable: true, consumable: false, effectIds: ["daze"] };
  const s = setup({ library: { daze }, items: [bomb] });
  assert.equal(activeToken(s.table)?.id, "roland");
  s.act({ type: "useItem", itemId: "bomb" });
  // His turn ended at once, and he skips one more.
  assert.equal(activeToken(s.table)?.id, "rat");
  assert.equal(s.table.combat!.phase, "actions");
  assert.deepEqual(s.table.combat!.skip, ["roland"]);
  assert.equal(s.table.combat!.endNow, undefined);
  assert.ok(s.table.log.some((l) => l.includes("roland's turn ends, and they will skip their next turn")));
  s.act({ type: "endTurn" }, gm);
  assert.equal(activeToken(s.table)?.id, "rat", "Roland's next turn was skipped too");
  assert.equal(s.table.combat!.round, 2);
});

test("skip starting with the current turn, when it isn't their turn: their next one", () => {
  const stun = passive([{ when: "hit", checks: [], actions: [skip({ now: true })] }], { maxCopies: 1 });
  const s = setup({ library: { stun }, passives: ["stun"] });
  s.land();
  assert.deepEqual(s.table.combat!.skip, ["rat"]);
  assert.equal(s.table.combat!.endNow, undefined);
  assert.equal(activeToken(s.table)?.id, "roland", "Roland's own turn goes on");
});

test("Skip a turn: menus, words and cleaning", () => {
  const def = passive([{ when: "hit", checks: [], actions: [skip({ turns: 3, now: true })] }]);
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(describeEffect(def), "When I hit someone, they skip their current (or next) turn and the 2 after it.");
  assert.equal(describeEffect(passive([{ when: "hit", checks: [], actions: [skip({ turns: 2 })] }])), "When I hit someone, they skip their next 2 turns.");
  assert.equal(describeEffect(passive([{ when: "hit", checks: [], actions: [skip({ now: true })] }])), "When I hit someone, they skip their current (or next) turn.");
  // One turn is the default and isn't written down; too many is cut to the most.
  const one = cleanEffect(passive([{ when: "hit", checks: [], actions: [skip({ turns: 1 })] }])).rules[0].actions[0];
  assert.equal(one.turns, undefined);
  assert.equal(cleanEffect(passive([{ when: "hit", checks: [], actions: [skip({ turns: 99 })] }])).rules[0].actions[0].turns, MAX_SKIP_TURNS);
  // Older skips (no turns, no now) clean to themselves.
  const old = passive([{ when: "hit", checks: [], actions: [skip()] }]);
  assert.deepEqual(cleanEffect(old), old);
});

test("a saved game's skip list (one id per character) still works", () => {
  const s = setup();
  s.table.combat!.skip = ["rat"];
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)?.id, "roland");
  assert.equal(s.table.combat!.skip, undefined);
});

// ---- A status's limit on itself: a hard limit from every source ----

test("a status can limit itself: no one holds more, whatever gives it, and nothing raises it", () => {
  const charge: EffectDef = { name: "Charge", kind: "status", decay: "none", rules: [], cap: { effectId: CAP_SELF, max: 10 } };
  const gain = (k: number) => passive([{ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "me" }, amount: num(k), effectId: "charge" }] }]);
  const s = setup({ library: { charge, g: gain(7) }, passives: ["g"] });
  s.land();
  assert.equal(s.table.tokens.roland.effects?.find((e) => e.defId === "charge")?.count, 7);
  s.land();
  assert.equal(s.table.tokens.roland.effects?.find((e) => e.defId === "charge")?.count, 10, "7 + 7, held to 10");
  // A Passive's "I can have up to 20 Charge" can't go past it; a lower one still counts.
  const raised = setup({ library: { charge, g: gain(15), up: passive([], { cap: { effectId: "charge", max: 20 } }) }, passives: ["g", "up"] });
  raised.land();
  assert.equal(raised.table.tokens.roland.effects?.find((e) => e.defId === "charge")?.count, 10);
  const lower = setup({ library: { charge, g: gain(15), down: passive([], { cap: { effectId: "charge", max: 4 } }) }, passives: ["g", "down"] });
  lower.land();
  assert.equal(lower.table.tokens.roland.effects?.find((e) => e.defId === "charge")?.count, 4);
  // The Rat is held to it too.
  const them = setup({ library: { charge, g: passive([{ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: num(30), effectId: "charge" }] }]) }, passives: ["g"] });
  them.land();
  assert.equal(them.table.tokens.rat.effects?.find((e) => e.defId === "charge")?.count, 10);
});

test("a status's limit on itself: words and cleaning; only statuses can have one", () => {
  const charge: EffectDef = { name: "Charge", kind: "status", decay: "none", rules: [], cap: { effectId: CAP_SELF, max: 10 } };
  assert.deepEqual(cleanEffect(charge), charge);
  assert.equal(describeEffect(charge), "No one can have more than 10 stacks of this, whatever gives them.");
  assert.equal(cleanEffect({ ...charge, kind: "passive", cost: 1 }).cap, undefined);
});
