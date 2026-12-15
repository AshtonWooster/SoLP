// Automated effect options added 10 December 2026 (shared/effects.ts): dice that ignore changes to their
// Power, Min and Max; taking less (or more) Stagger damage; skipping a turn; a limit on how many stacks
// of an Effect a character can hold; and On Use actions for the Min and Max of the Page's dice.
// Run with `npm run test:engine`. Dice here have 1 side unless said, so Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { activeToken } from "../shared/combat.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { ACTION_OPTIONS, PAGE_DICE_WHENS, blankAction, cleanEffect, describeEffect, PERCENT_ACTIONS, type Action, type EffectDef, type Rule } from "../shared/effects.ts";
import { withRolls } from "../shared/id.ts";
import type { Effect, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const slash = (fp: number): Page => ({ id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [die("slash", fp)], effect: "" });
/** A 2-10 die: 1d9 + 1. */
const twoToTen = (): Page => ({ ...slash(1), dice: [{ id: `d${n++}`, kind: "slash", counter: false, sides: 9, basePower: 1 }] });
const status = (defId: string, count: number): Effect => ({ id: `e${n++}`, defId, name: defId, count, description: "" });
const rule = (r: Omit<Rule, "id">): Rule => ({ id: `r${n++}`, ...r });
const passive = (rules: Omit<Rule, "id">[], extra: Partial<EffectDef> = {}): EffectDef => ({ name: "P", kind: "passive", decay: "none", cost: 1, rules: rules.map(rule), ...extra });
const onRoll = (...actions: Action[]) => passive([{ when: "roll", checks: [], actions }]);
const onUse = (...actions: Action[]) => passive([{ when: "use", checks: [], actions }]);
const num = (k: number) => ({ kind: "number" as const, n: k });
const mark: EffectDef = { name: "Mark", kind: "status", decay: "none", rules: [] };
const res = (hp: number): Token["resources"] => ({ hp, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return { id, name: id, side, x, y: 2, color: "#fff", resources: res(30), ...extra };
}

/** Roland (player, always first) next to a Rat (enemy). */
function setup(opts: { roland?: Partial<Token>; rat?: Partial<Token>; page?: Page; library?: Record<string, EffectDef>; passives?: string[] } = {}) {
  const page = opts.page ?? slash(5);
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100, ...opts.roland }),
      rat: token("rat", "enemy", 3, { justice: -100, pages: [{ ...slash(1), id: "bite", name: "Bite" }], ...opts.rat }),
    },
    log: [],
  };
  const library = { mark, ...opts.library };
  const loadout: Loadout = { pages: { [page.id]: page }, deck: Array(12).fill(page.id), aux: [], passiveEffects: opts.passives, stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id as keyof typeof library] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const t = (id: string) => table.tokens[id];
  return {
    table,
    act,
    t,
    hp: (id: string) => t(id).resources.hp,
    stagger: (id: string) => t(id).resources.stagger,
    stacks: (id: string, defId: string) => (t(id).effects ?? []).filter((e) => e.defId === defId).reduce((x, e) => x + e.count, 0),
    /** Roland's Page hits the Rat One-Sided: slotted now, it lands at the start of his next turn. */
    land() {
      const card = table.combat!.decks.roland.hand.find((c) => c.pageId === page.id)!;
      act({ type: "aim", source: "hand", cardId: card.id });
      act({ type: "slot", targets: ["rat"] });
      act({ type: "endTurn" }, p1);
      act({ type: "endTurn" }, gm);
    },
  };
}

// ---- Ignore changes to the die's Power, Min and Max ----

const ignore = (which?: "gains" | "losses"): Action => ({ kind: "ignorePower", amount: num(1), ...(which ? { ignore: which } : {}) });

test("a die can ignore Power changes: gains and losses, gains only, or losses only", () => {
  const plus3 = { kind: "addPower" as const, amount: num(3) };
  const minus1 = { kind: "lowerPower" as const, amount: num(1) };
  const base = setup({ library: { p: onRoll(plus3, minus1) }, passives: ["p"] });
  base.land();
  assert.equal(base.hp("rat"), 30 - 7, "5 + 3 − 1 without it");
  const both = setup({ library: { p: onRoll(plus3, minus1), i: onRoll(ignore()) }, passives: ["p", "i"] });
  both.land();
  assert.equal(both.hp("rat"), 30 - 5, "neither change counts");
  assert.ok(both.table.log.some((l) => l.includes("roland's die ignores changes to its Power, Min and Max")));
  const gains = setup({ library: { p: onRoll(plus3, minus1), i: onRoll(ignore("gains")) }, passives: ["p", "i"] });
  gains.land();
  assert.equal(gains.hp("rat"), 30 - 4, "only the −1 counts");
  const losses = setup({ library: { p: onRoll(plus3, minus1), i: onRoll(ignore("losses")) }, passives: ["p", "i"] });
  losses.land();
  assert.equal(losses.hp("rat"), 30 - 8, "only the +3 counts");
});

test("ignoring covers the die's Max and Min, Power from On Use, and the other side's changes", () => {
  // Raise Max by 2 on a 2-10 die rolling its Max: 12 without ignoring, 10 with.
  const max = setup({ page: twoToTen(), library: { p: onRoll({ kind: "raiseMax", amount: num(2) }), i: onRoll(ignore()) }, passives: ["p", "i"] });
  withRolls((sides) => sides, () => max.land());
  assert.equal(max.hp("rat"), 30 - 10);
  // Raise Min by 4 on a low roll: 6 without ignoring, 2 with.
  const min = setup({ page: twoToTen(), library: { p: onRoll({ kind: "raiseMin", amount: num(4) }), i: onRoll(ignore()) }, passives: ["p", "i"] });
  withRolls(() => 1, () => min.land());
  assert.equal(min.hp("rat"), 30 - 2);
  // "Dice on the Page gain Power" from when the Page was used.
  const used = setup({ library: { p: onUse({ kind: "pagePower", amount: num(2), pick: "all" }), i: onRoll(ignore()) }, passives: ["p", "i"] });
  used.land();
  assert.equal(used.hp("rat"), 30 - 5);
  // The Rat's "When someone rolls against me: −2 Power" is a loss to Roland's die.
  const theirs = passive([{ when: "theyRoll", checks: [], actions: [{ kind: "lowerPower", amount: num(2) }] }]);
  const plain = setup({ library: { t: theirs }, rat: { passiveEffects: ["t"] } });
  plain.land();
  assert.equal(plain.hp("rat"), 30 - 3);
  const kept = setup({ library: { t: theirs, i: onRoll(ignore("losses")) }, passives: ["i"], rat: { passiveEffects: ["t"] } });
  kept.land();
  assert.equal(kept.hp("rat"), 30 - 5);
});

test("Ignore changes: menus, words and cleaning", () => {
  const def = onRoll(ignore("gains"));
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(describeEffect(def), "When I roll a die, the die ignores anything that raises its Power, Min and Max.");
  assert.equal(describeEffect(onRoll(ignore())), "When I roll a die, the die ignores changes to its Power, Min and Max.");
  assert.equal(cleanEffect(onRoll({ ...ignore(), ignore: "nonsense" as never })).rules[0].actions[0].ignore, undefined);
  const opt = ACTION_OPTIONS.find((o) => o.value === "ignorePower")!;
  assert.ok(opt.noAmount);
  assert.deepEqual(opt.only, ["roll", "theyRoll", "speed"]);
});

// ---- Take less (or more) Stagger damage ----

test("take less Stagger damage: in points or percent, Health damage unchanged", () => {
  const less = (when: "takingDamage" | "takingHit", amount: number, percent?: boolean) =>
    passive([{ when, checks: [], actions: [{ kind: "lessStaggerTaken", amount: num(amount), ...(percent ? { percent: true } : {}) }] }]);
  const pts = setup({ library: { l: less("takingDamage", 2) }, rat: { passiveEffects: ["l"] } });
  pts.land();
  assert.equal(pts.hp("rat"), 30 - 5, "Health damage as before");
  assert.equal(pts.stagger("rat"), 20 - 3);
  const pct = setup({ library: { l: less("takingDamage", 50, true) }, rat: { passiveEffects: ["l"] } });
  pct.land();
  assert.equal(pct.hp("rat"), 30 - 5);
  assert.equal(pct.stagger("rat"), 20 - 2, "half of 5, rounded down");
  const onHit = setup({ library: { l: less("takingHit", 2) }, rat: { passiveEffects: ["l"] } });
  onHit.land();
  assert.equal(onHit.hp("rat"), 30 - 5);
  assert.equal(onHit.stagger("rat"), 20 - 3);
  const more = setup({ library: { m: passive([{ when: "takingDamage", checks: [], actions: [{ kind: "moreStaggerTaken", amount: num(4) }] }]) }, rat: { passiveEffects: ["m"] } });
  more.land();
  assert.equal(more.hp("rat"), 30 - 5);
  assert.equal(more.stagger("rat"), 20 - 9);
  // Stagger damage from an Effect is lowered too, never below 0.
  const fx = setup({ library: { l: less("takingDamage", 9), s: passive([{ when: "hit", checks: [], actions: [{ kind: "staggerDamage", target: { who: "them" }, amount: num(3) }] }]) }, passives: ["s"], rat: { passiveEffects: ["l"] } });
  fx.land();
  assert.equal(fx.stagger("rat"), 20);
});

test("Take less Stagger damage: menus, words and cleaning", () => {
  const def = passive([{ when: "takingDamage", checks: [], actions: [{ kind: "lessStaggerTaken", amount: num(25), percent: true }] }]);
  assert.deepEqual(cleanEffect(def), def);
  assert.equal(describeEffect(def), "When I'm about to take damage, I take 25% less Stagger damage.");
  assert.ok(PERCENT_ACTIONS.includes("lessStaggerTaken") && PERCENT_ACTIONS.includes("moreStaggerTaken"));
  assert.deepEqual(ACTION_OPTIONS.find((o) => o.value === "lessStaggerTaken")?.only, ["takingHit", "takingDamage"]);
});

// ---- Skip a turn ----

test("Skip a turn: the one I hit skips their next turn, once", () => {
  const stun = passive([{ when: "hit", checks: [], actions: [{ kind: "skipTurn", target: { who: "them" }, amount: num(1) }] }], { maxCopies: 1 });
  const s = setup({ library: { stun }, passives: ["stun"] });
  s.land();
  assert.equal(s.table.combat!.round, 2);
  assert.deepEqual(s.table.combat!.skip, ["rat"]);
  assert.ok(s.table.log.some((l) => l.includes("rat will skip their next turn")));
  s.act({ type: "endTurn" }, p1);
  // The Rat's turn went by with no Combat Actions: Roland's again, next round.
  assert.equal(activeToken(s.table)?.id, "roland");
  assert.equal(s.table.combat!.round, 3);
  assert.equal(s.table.combat!.phase, "actions");
  assert.ok(s.table.log.some((l) => l.includes("rat's turn is skipped")));
  // It came off once used.
  assert.equal(s.table.combat!.skip, undefined);
});

test("a status that skips my turn at its start (a Stun) ends the turn there", () => {
  const stunned: EffectDef = { name: "Stunned", kind: "status", decay: "allAtTurnEnd", rules: [rule({ when: "turnStart", checks: [], actions: [{ kind: "skipTurn", target: { who: "me" }, amount: num(1) }] })] };
  const s = setup({ library: { stunned }, rat: { effects: [status("stunned", 1)] } });
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)?.id, "roland", "the Rat's turn was skipped");
  assert.equal(s.table.combat!.round, 2);
  assert.equal(s.stacks("rat", "stunned"), 0, "it wore off at the end of that turn");
  assert.equal(s.table.combat!.skip, undefined);
  assert.equal(describeEffect(stunned), "At the start of my turn, I skip my next turn. At the end of my turn, lose all the stacks.");
  assert.deepEqual(cleanEffect(stunned), stunned);
  assert.ok(ACTION_OPTIONS.find((o) => o.value === "skipTurn")?.targets);
});

// ---- A limit on how many stacks of an Effect a character can hold ----

test("a Passive or a status can limit how many stacks of another Effect I hold", () => {
  const gain5 = passive([{ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "me" }, amount: num(5), effectId: "mark" }] }]);
  const free = setup({ library: { g: gain5 }, passives: ["g"] });
  free.land();
  assert.equal(free.stacks("roland", "mark"), 5);
  const capped = setup({ library: { g: gain5, c: passive([], { cap: { effectId: "mark", max: 2 } }) }, passives: ["g", "c"] });
  capped.land();
  assert.equal(capped.stacks("roland", "mark"), 2);
  const bound: EffectDef = { name: "Bound", kind: "status", decay: "none", rules: [], cap: { effectId: "mark", max: 1 } };
  const byStatus = setup({ library: { g: gain5, bound }, passives: ["g"], roland: { effects: [status("bound", 1)] } });
  byStatus.land();
  assert.equal(byStatus.stacks("roland", "mark"), 1);
  assert.deepEqual(cleanEffect(bound), bound);
  assert.equal(describeEffect(bound, { mark }), "While this is on me, I can have up to 1 Mark.");
  // A Dice effect has no one to hold it, so it can't carry a limit.
  assert.equal(cleanEffect({ ...bound, kind: "die" }).cap, undefined);
});

// ---- On Use: the Min and Max of the Page's dice ----

test("On Use can raise or lower the Min and the Max of the Page's dice", () => {
  const act = (kind: Action["kind"], k: number): Action => ({ kind, amount: num(k), pick: "all" });
  const raiseMin = setup({ page: twoToTen(), library: { p: onUse(act("pageRaiseMin", 3)) }, passives: ["p"] });
  withRolls(() => 1, () => raiseMin.land());
  assert.equal(raiseMin.hp("rat"), 30 - 5, "a 2-10 die becomes 5-10");
  assert.ok(raiseMin.table.log.some((l) => l.includes("Slash's 1st die gets +3 Min")));
  const lowerMax = setup({ page: twoToTen(), library: { p: onUse(act("pageLowerMax", 2)) }, passives: ["p"] });
  withRolls((sides) => sides, () => lowerMax.land());
  assert.equal(lowerMax.hp("rat"), 30 - 8, "a 2-10 die becomes 2-8");
  const both = setup({ page: twoToTen(), library: { p: onUse(act("pageRaiseMin", 3), act("pageLowerMin", 1)) }, passives: ["p"] });
  withRolls(() => 1, () => both.land());
  assert.equal(both.hp("rat"), 30 - 4, "+3 Min, then −1 Min");
  // Lowering the Min never takes a die below 1.
  const floor = setup({ page: twoToTen(), library: { p: onUse(act("pageLowerMin", 5)) }, passives: ["p"] });
  withRolls(() => 1, () => floor.land());
  assert.equal(floor.hp("rat"), 30 - 2);
});

test("On Use Min and Max: menus, words and cleaning", () => {
  for (const kind of ["pageLowerMax", "pageRaiseMin", "pageLowerMin"] as const) {
    assert.deepEqual(ACTION_OPTIONS.find((o) => o.value === kind)?.only, ["use", ...PAGE_DICE_WHENS], kind);
    const blank = blankAction(kind);
    assert.equal(blank.pick, "random");
    assert.equal(blank.count, 1);
    const def = onUse({ kind, amount: num(2), pick: "random", count: 2 });
    assert.deepEqual(cleanEffect(def), def);
  }
  assert.equal(describeEffect(onUse({ kind: "pageRaiseMin", amount: num(2), pick: "first" })), "When I use a Page, the Min of the first die on the Page goes up by 2.");
  assert.equal(describeEffect(onUse({ kind: "pageLowerMax", amount: num(1), pick: "all" })), "When I use a Page, the Max of every die on the Page goes down by 1.");
  // The die-roll ones get a Min going down too.
  assert.equal(describeEffect(onRoll({ kind: "lowerMin", amount: num(1) })), "When I roll a die, the die's Min goes down by 1.");
});

test("older effects come out of cleaning as they went in", () => {
  const old: EffectDef = {
    name: "Old",
    kind: "status",
    decay: "halfAtTurnEnd",
    maxStacks: 10,
    rules: [rule({ when: "roll", checks: [], actions: [{ kind: "addPower", amount: num(1) }, { kind: "raiseMax", amount: num(1) }] }), rule({ when: "takingDamage", checks: [], actions: [{ kind: "reduceDamage", amount: num(1) }] })],
  };
  assert.deepEqual(cleanEffect(old), old);
  const oldPassive = passive([{ when: "use", checks: [], actions: [{ kind: "pageRaiseMax", amount: num(1), pick: "all" }] }], { cap: { effectId: "mark", max: 20 } });
  assert.deepEqual(cleanEffect(oldPassive), oldPassive);
});
