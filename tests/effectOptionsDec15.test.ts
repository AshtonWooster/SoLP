// Automated effect options added 15 December 2026 (shared/effects.ts): a die's rules can change other
// dice on its Page ("When this die hits, the next die gets +3 Power"), and "Always" rules: Passives,
// Proficiencies and statuses whose actions are always on (an extra Speed Die, +1 Power on every die…).
// Run with `npm run test:engine`. Dice here have 1 side, so Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { actionFits, blankRule, cleanEffect, describeEffect, effectWarnings, type Action, type EffectDef, type Rule, type When } from "../shared/effects.ts";
import type { Effect, TableAction, TableState, Token } from "../shared/types.ts";
import { withRolls } from "../shared/id.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number, effectIds?: string[]): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1, ...(effectIds ? { effectIds } : {}) });
const page = (...dice: Dice[]): Page => ({ id: "combo", name: "Combo", kind: "basic", cost: 0, type: "melee", dice, effect: "" });
const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });
const num = (k: number) => ({ kind: "number" as const, n: k });
const dieFx = (when: When, ...actions: Action[]): EffectDef => ({ name: "Follow-up", kind: "die", decay: "none", rules: [rule({ when, checks: [], actions })] });
const passive = (when: When, ...actions: Action[]): EffectDef => ({ name: "P", kind: "passive", decay: "none", cost: 1, rules: [rule({ when, checks: [], actions })] });
const always = (...actions: Action[]) => passive("always", ...actions);
const status = (defId: string, count: number): Effect => ({ id: `e${n++}`, defId, name: defId, count, description: "" });
const res = (hp: number): Token["resources"] => ({ hp, maxHp: 60, stagger: 40, maxStagger: 40, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return { id, name: id, side, x, y: 2, color: "#fff", resources: res(60), ...extra };
}

/** Roland (player, always first) next to a Rat (enemy). */
function setup(opts: { page?: Page; library?: Record<string, EffectDef>; passives?: string[]; rat?: Partial<Token>; roland?: Partial<Token> } = {}) {
  const pg = opts.page ?? page(die("slash", 5));
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100, ...opts.roland }),
      rat: token("rat", "enemy", 3, { justice: -100, pages: [{ ...page(die("slash", 1)), id: "bite", name: "Bite" }], ...opts.rat }),
    },
    log: [],
  };
  const library = { ...opts.library };
  const loadout: Loadout = { pages: { [pg.id]: pg }, deck: Array(12).fill(pg.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const t = (id: string) => table.tokens[id];
  return {
    table,
    act,
    hp: (id: string) => t(id).resources.hp,
    dice: (id: string) => table.combat!.order.find((x) => x.tokenId === id)!.dice,
    /** Roland's Page hits the Rat One-Sided: slotted now, it lands at the start of his next turn. */
    land() {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === pg.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
      act({ type: "endTurn" }, p1);
      act({ type: "endTurn" }, gm);
    },
  };
}

// ---- A die's rules change other dice on its Page ----

const next = (k: number): Action => ({ kind: "pagePower", amount: num(k), pick: "next" });

test("When this die hits, the next die on the Page gets +3 Power", () => {
  const plain = setup({ page: page(die("slash", 5), die("slash", 5)) });
  plain.land();
  assert.equal(plain.hp("rat"), 60 - 10);
  const s = setup({ page: page(die("slash", 5, ["f"]), die("slash", 5)), library: { f: dieFx("hit", next(3)) } });
  s.land();
  assert.equal(s.hp("rat"), 60 - 13, "5 + (5 + 3)");
  assert.ok(s.table.log.some((l) => l.includes("Combo's 2nd die gets +3 Power")));
});

test("the last die has no next die, and the die before this one has already rolled", () => {
  const last = setup({ page: page(die("slash", 5), die("slash", 5, ["f"])), library: { f: dieFx("hit", next(3)) } });
  last.land();
  assert.equal(last.hp("rat"), 60 - 10);
  const prev = setup({ page: page(die("slash", 5), die("slash", 5, ["f"])), library: { f: dieFx("hit", { kind: "pagePower", amount: num(3), pick: "previous" }) } });
  prev.land();
  assert.equal(prev.hp("rat"), 60 - 10);
});

test("die number N and every other die; changes add up with On Use's", () => {
  const nth = setup({ page: page(die("slash", 2, ["f"]), die("slash", 2), die("slash", 2)), library: { f: dieFx("rolled", { kind: "pagePower", amount: num(4), pick: "nth", count: 3 }) } });
  nth.land();
  assert.equal(nth.hp("rat"), 60 - (2 + 2 + 6));
  const others = setup({
    page: page(die("slash", 2, ["f"]), die("slash", 2), die("slash", 2)),
    library: { f: dieFx("hit", { kind: "pagePower", amount: num(1), pick: "others" }), u: passive("use", { kind: "pagePower", amount: num(2), pick: "all" }) },
    passives: ["u"],
  });
  others.land();
  assert.equal(others.hp("rat"), 60 - (4 + 5 + 5), "On Use +2 on each, then +1 on the 2nd and 3rd");
});

test("a Passive's On Use rule has no die to count from: the next die does nothing", () => {
  const s = setup({ page: page(die("slash", 5), die("slash", 5)), library: { u: passive("use", next(3)) }, passives: ["u"] });
  s.land();
  assert.equal(s.hp("rat"), 60 - 10);
  assert.ok(effectWarnings(passive("use", next(3))).some((w) => w.includes("counts from a die")));
  assert.deepEqual(effectWarnings(dieFx("hit", next(3))), []);
});

test("other dice on the Page: words, cleaning and menus", () => {
  const fx = { ...dieFx("clashWin", next(2)), name: "Follow-up" };
  assert.deepEqual(cleanEffect(fx), fx);
  assert.equal(describeEffect(fx), "When this die wins a Clash, the next die on the Page gets +2 Power.");
  const nth = dieFx("hit", { kind: "pageRaiseMax", amount: num(1), pick: "nth", count: 2 });
  assert.deepEqual(cleanEffect(nth), nth);
  assert.equal(describeEffect(nth), "When this die hits, the Max of the 2nd die on the Page goes up by 1.");
  assert.equal(describeEffect(dieFx("hit", { kind: "pageLowerPower", amount: num(1), pick: "others" })), "When this die hits, every other die on the Page gets −1 Power.");
  assert.equal(cleanEffect(dieFx("hit", { kind: "pagePower", amount: num(1), pick: "nth", count: 40 })).rules[0].actions[0].count, 6);
  for (const when of ["hit", "clashWin", "clashLose", "roll", "rolled", "rollMax", "use"] as When[]) assert.ok(actionFits("pagePower", when), when);
  assert.ok(!actionFits("pagePower", "turnEnd"));
});

// ---- Always on ----

test("an Always Passive gives an extra Speed Die, every round, without piling up", () => {
  const plain = setup();
  assert.equal(plain.dice("roland"), 1);
  const s = setup({ library: { sd: always({ kind: "speedDice", amount: num(1) }) }, passives: ["sd"] });
  assert.equal(s.dice("roland"), 2);
  s.land();
  assert.ok(s.table.combat!.round >= 2);
  assert.equal(s.dice("roland"), 2, "rerolled each round from the same base");
});

test("an Always status counts its stacks", () => {
  const haste: EffectDef = { name: "Haste", kind: "status", decay: "none", rules: [rule({ when: "always", checks: [], actions: [{ kind: "speedDice", amount: { kind: "perStack" } }] })] };
  const s = setup({ library: { haste }, rat: { effects: [status("haste", 2)] } });
  assert.equal(s.dice("rat"), 3);
});

test("Always rules change every die rolled and the damage taken, and ignore one-off actions", () => {
  const power = setup({ library: { p: always({ kind: "addPower", amount: num(2) }, { kind: "damage", amount: num(5), target: { who: "them" } }) }, passives: ["p"] });
  power.land();
  assert.equal(power.hp("rat"), 60 - 7, "+2 Power; the one-off damage never runs");
  const tough = setup({ library: { t: always({ kind: "reduceDamage", amount: num(2) }) }, rat: { passiveEffects: ["t"] } });
  tough.land();
  assert.equal(tough.hp("rat"), 60 - 3);
});

test("Always: words, cleaning, warnings and menus", () => {
  const def = always({ kind: "speedDice", amount: num(1) });
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(describeEffect(def), "Always, I get 1 more Speed Die.");
  // No "how often" on an Always rule.
  const limited = { ...def, rules: [{ ...def.rules[0], limit: "round" as const, every: 3 }] };
  assert.deepEqual(cleanEffect(limited), def);
  assert.ok(effectWarnings({ ...always({ kind: "heal", amount: num(1), target: { who: "me" } }), name: "x" }).some((w) => w.includes("can't be always on")));
  assert.deepEqual(effectWarnings({ ...def, name: "Quick" }), []);
  assert.equal(blankRule("always").actions[0].kind, "speedDice");
  assert.ok(actionFits("addPower", "always") && actionFits("gainMovement", "always"));
  assert.ok(!actionFits("give", "always") && !actionFits("damage", "always"));
  // A Dice effect can be Always, for its own die's rolls and hits only.
  assert.equal(cleanEffect({ ...def, kind: "die" }).rules[0].when, "always");
  assert.ok(actionFits("addPower", "always", "die") && actionFits("extraDamage", "always", "die"));
  assert.ok(!actionFits("speedDice", "always", "die") && !actionFits("resist", "always", "die") && !actionFits("draw", "always", "die"));
});

// ---- Passives that draw Pages or make someone discard ----

const hand = (s: ReturnType<typeof setup>, id: string) => s.table.combat!.decks[id]?.hand.length ?? 0;

test("a Passive can draw Pages and make the one it hits discard", () => {
  const plain = setup();
  plain.land();
  const base = { roland: hand(plain, "roland"), rat: hand(plain, "rat") };
  const s = setup({
    library: {
      d: passive("roundStart", { kind: "draw", amount: num(2) }),
      x: passive("hit", { kind: "discard", amount: num(1), target: { who: "them" } }),
    },
    passives: ["d", "x"],
  });
  s.land();
  assert.equal(hand(s, "roland"), base.roland + 4, "drew 2 more at the start of rounds 1 and 2");
  assert.ok(base.rat > 0, "the Rat has a hand to lose");
  assert.equal(hand(s, "rat"), base.rat - 1, "the Rat discarded 1 when hit");
});

test("Always: draw a Page, or make enemies near me discard, at the start of each of my turns", () => {
  const plain = setup();
  plain.land();
  const draws = setup({ library: { d: always({ kind: "draw", amount: num(1) }) }, passives: ["d"] });
  draws.land();
  assert.ok(hand(draws, "roland") > hand(plain, "roland"));
  const discards = setup({ library: { x: always({ kind: "discard", amount: num(1), target: { who: "enemiesNear", range: 3 } }) }, passives: ["x"] });
  const before = hand(discards, "rat");
  discards.land();
  assert.ok(hand(discards, "rat") < Math.max(before, hand(plain, "rat")));
  assert.equal(describeEffect(always({ kind: "draw", amount: num(1) })), "Always, I draw 1 Page at the start of each of my turns.");
  for (const k of ["draw", "drawTo", "discard"] as const) assert.ok(actionFits(k, "always"), k);
});

// ---- Always: Resistances, and Dice effects ----

const resistRule = (level: number, extra: Partial<Action> = {}): Action => ({ kind: "resist", amount: num(1), target: { who: "me" }, dmgType: "die", level, which: "both", until: "round", ...extra });
const stagger = (s: ReturnType<typeof setup>, id: string) => s.table.tokens[id].resources.stagger;

test("an Always status changes its holder's Resistances while it's on them", () => {
  const endure: EffectDef = { name: "Endure", kind: "status", decay: "none", rules: [rule({ when: "always", checks: [], actions: [resistRule(50, { dmgType: "slash" })] })] };
  const s = setup({ page: page(die("slash", 6)), library: { endure }, rat: { effects: [status("endure", 1)] } });
  s.land();
  assert.equal(s.hp("rat"), 60 - 3, "Slash 6 × 0.5");
  assert.equal(stagger(s, "rat"), 40 - 3);
  // Another type isn't covered.
  const pierce = setup({ page: page(die("pierce", 6)), library: { endure }, rat: { effects: [status("endure", 1)] } });
  pierce.land();
  assert.equal(pierce.hp("rat"), 60 - 6);
});

test("an Always Passive: every type, Health only, and its checks", () => {
  const fragile = passive("always", resistRule(200, { which: "health" }));
  const s = setup({ page: page(die("blunt", 5)), library: { f: fragile }, rat: { passiveEffects: ["f"] } });
  s.land();
  assert.equal(s.hp("rat"), 60 - 10, "Fatal to every type");
  assert.equal(stagger(s, "rat"), 40 - 5, "Stagger Resistance unchanged");
  // "While I have 3 or more Mark": the Rat has none, so it doesn't hold.
  const mark: EffectDef = { name: "Mark", kind: "status", decay: "none", rules: [] };
  const checked: EffectDef = { ...fragile, rules: [rule({ when: "always", checks: [{ kind: "effect", effectId: "mark", whose: "me", cmp: "atLeast", n: 3 }], actions: [resistRule(200)] })] };
  const off = setup({ page: page(die("blunt", 5)), library: { f: checked, mark }, rat: { passiveEffects: ["f"] } });
  off.land();
  assert.equal(off.hp("rat"), 60 - 5);
  const on = setup({ page: page(die("blunt", 5)), library: { f: checked, mark }, rat: { passiveEffects: ["f"], effects: [status("mark", 3)] } });
  on.land();
  assert.equal(on.hp("rat"), 60 - 10);
});

test("Always Resistances: words, cleaning and warnings", () => {
  const def = { ...passive("always", resistRule(50, { dmgType: "pierce", which: "health" })), name: "Plate" };
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(describeEffect(def), "Always, my Resistance to Pierce is Endured.");
  assert.equal(describeEffect(passive("always", resistRule(200))), "Always, my Resistance and Stagger Resistance to every damage type are Fatal.");
  assert.deepEqual(effectWarnings(def), []);
  const random = { ...passive("always", resistRule(50, { dmgType: "random" })), name: "Shifting" };
  assert.deepEqual(effectWarnings(random), []);
  assert.deepEqual(cleanEffect(random), random);
  assert.equal(describeEffect(random), "Always, my Resistance and Stagger Resistance to a random damage type (picked once a combat) are Endured.");
  assert.ok(effectWarnings({ ...passive("always", resistRule(50, { target: { who: "them" } })), name: "x" }).some((w) => w.includes("only mine")));
});

test("an Always Dice effect works only for its own die", () => {
  const heavy: EffectDef = { name: "Heavy", kind: "die", decay: "none", rules: [rule({ when: "always", checks: [], actions: [{ kind: "addPower", amount: num(2) }, { kind: "extraDamage", amount: num(1) }] })] };
  const s = setup({ page: page(die("slash", 5, ["h"]), die("slash", 5)), library: { h: heavy } });
  s.land();
  assert.equal(s.hp("rat"), 60 - (5 + 2 + 1) - 5);
  assert.equal(describeEffect(heavy), "Always, the die gets +2 Power and deal 1 extra damage.");
  assert.deepEqual(effectWarnings(heavy), []);
});

test("an Always Resistance to a random type picks one type a combat and keeps it", () => {
  const shifting = passive("always", resistRule(50, { dmgType: "random" }));
  // Every roll is its Max: the random pick is the 3rd type, Blunt; dice have 1 side anyway.
  const blunt = setup({ page: page(die("blunt", 6), die("blunt", 6)), library: { s: shifting }, rat: { passiveEffects: ["s"] } });
  withRolls((sides) => sides, () => blunt.land());
  assert.equal(blunt.hp("rat"), 60 - 6, "both Blunt dice halved: the pick holds");
  const kept = Object.entries(blunt.table.tokens.rat.effectUses ?? {}).find(([k]) => k.endsWith("~resist"));
  assert.equal(kept?.[1], 5, "the last order, Blunt first");
  const slash = setup({ page: page(die("slash", 6)), library: { s: shifting }, rat: { passiveEffects: ["s"] } });
  withRolls((sides) => sides, () => slash.land());
  assert.equal(slash.hp("rat"), 60 - 6, "Slash isn't the picked type");
  // Rolls of 1 pick Slash.
  const low = setup({ page: page(die("slash", 6)), library: { s: shifting }, rat: { passiveEffects: ["s"] } });
  withRolls(() => 1, () => low.land());
  assert.equal(low.hp("rat"), 60 - 3);
});

test("an Always Resistance to random types can cover 1 type per stack, or stay at one", () => {
  const perStack: EffectDef = { name: "Shift", kind: "status", decay: "none", rules: [rule({ when: "always", checks: [], actions: [resistRule(50, { dmgType: "random", countBy: { kind: "perStack", n: 1 } })] })] };
  // 3 stacks: all three types.
  for (const kind of ["slash", "pierce", "blunt"] as const) {
    const s = setup({ page: page(die(kind, 6)), library: { shift: perStack }, rat: { effects: [status("shift", 3)] } });
    s.land();
    assert.equal(s.hp("rat"), 60 - 3, kind);
  }
  // 2 stacks with rolls of 1: Slash then Pierce, not Blunt.
  const two = (kind: "pierce" | "blunt") => {
    const s = setup({ page: page(die(kind, 6)), library: { shift: perStack }, rat: { effects: [status("shift", 2)] } });
    withRolls(() => 1, () => s.land());
    return s.hp("rat");
  };
  assert.equal(two("pierce"), 60 - 3);
  assert.equal(two("blunt"), 60 - 6);
  // Without "how many", one type whatever the stacks.
  const one: EffectDef = { ...perStack, rules: [rule({ when: "always", checks: [], actions: [resistRule(50, { dmgType: "random" })] })] };
  const s = setup({ page: page(die("pierce", 6)), library: { shift: one }, rat: { effects: [status("shift", 3)] } });
  withRolls(() => 1, () => s.land());
  assert.equal(s.hp("rat"), 60 - 6, "only Slash");
  assert.deepEqual(cleanEffect(perStack), perStack);
  assert.equal(describeEffect(perStack), "Always, my Resistance and Stagger Resistance to 1 random damage type per stack (picked once a combat) are Endured.");
  const two2 = { ...perStack, rules: [rule({ when: "always", checks: [], actions: [resistRule(50, { dmgType: "random", countBy: num(2) })] })] };
  assert.equal(describeEffect(two2), "Always, my Resistance and Stagger Resistance to 2 random damage types (picked once a combat) are Endured.");
});
