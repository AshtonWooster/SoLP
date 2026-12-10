// Clash odds and the enemy autopilot (shared/clashOdds.ts, shared/autopilot.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { dieOdds, pageOdds, percent } from "../shared/clashOdds.ts";
import { cleanBehavior, planTurn, statusLean, stepActions, traitsOf, type PlannedSlot } from "../shared/autopilot.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import { activeToken, applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { enemyAutopilotOn, playersSeeClashOddsOn, type GameDoc, type TableAction, type TableState, type Token } from "../shared/types.ts";
import { newGameSettings, PRESET_FREE, SWITCHES } from "../shared/gameSettings.ts";
import { blankNpc, normalizeNpc } from "../shared/ruleset.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, sides: number, base: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides, basePower: base });
const page = (id: string, dice: Dice[], cost = 0, extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost, type: "melee", dice, effect: "", ...extra });

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 40, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

/**
 * Roland (player, always first) and whatever GM characters are given, all in combat. The GM's
 * characters act in the order given, after Roland.
 */
function setup(playerPages: Page[], npcs: Token[], library: Record<string, EffectDef> = {}, playerDeck?: string[]) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: { roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }), ...Object.fromEntries(npcs.map((t) => [t.id, t])) },
    log: [],
  };
  const loadout: Loadout = {
    pages: Object.fromEntries(playerPages.map((p) => [p.id, p])),
    deck: playerDeck ?? playerPages.flatMap((p) => Array(Math.floor(12 / playerPages.length)).fill(p.id)),
    aux: [],
  };
  const defs = { ...PRESET_EFFECTS, ...library };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => defs[id] };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", ...npcs.map((t) => t.id)] });
  // Fixed order: Roland, then the GM's characters as given.
  table.combat!.order.sort((a, b) => (a.tokenId === "roland" ? -1 : b.tokenId === "roland" ? 1 : npcs.findIndex((t) => t.id === a.tokenId) - npcs.findIndex((t) => t.id === b.tokenId)));
  table.combat!.turn = 0;
  return { table, ctx, act };
}

const slots = (plan: ReturnType<typeof planTurn>) => (plan?.steps ?? []).filter((s): s is PlannedSlot => s.kind === "slot");

test("clash odds come straight from the dice", () => {
  const even = dieOdds({ kind: "slash", sides: 6, basePower: 0 }, { kind: "pierce", sides: 6, basePower: 0 });
  assert.equal(even.win, 15 / 36);
  assert.equal(even.draw, 6 / 36);
  assert.equal(even.lose, 15 / 36);
  // A sure thing either way.
  assert.deepEqual(dieOdds({ kind: "blunt", sides: 4, basePower: 10 }, { kind: "block", sides: 4, basePower: 0 }), { win: 1, draw: 0, lose: 0 });
  assert.deepEqual(dieOdds({ kind: "blunt", sides: 4, basePower: 0 }, { kind: "block", sides: 4, basePower: 10 }), { win: 0, draw: 0, lose: 1 });
  // Two Evade dice always Draw.
  assert.deepEqual(dieOdds({ kind: "evade", sides: 8, basePower: 5 }, { kind: "evade", sides: 4, basePower: 0 }), { win: 0, draw: 1, lose: 0 });
  // A bigger die wins more often.
  assert.ok(dieOdds({ kind: "slash", sides: 8, basePower: 2 }, { kind: "slash", sides: 6, basePower: 0 }).win > 0.6);
  // Page against Page, top to bottom; Counter Dice and unpaired dice have no odds.
  const mine = page("a", [die("slash", 6, 0), die("slash", 6, 0), { ...die("block", 6, 0), counter: true }]);
  const theirs = page("b", [die("pierce", 6, 0)]);
  const rows = pageOdds(mine, theirs);
  assert.equal(rows.length, 2);
  assert.ok(rows[0] && !rows[1]);
  assert.equal(percent(0), "0%");
  assert.equal(percent(1), "100%");
  assert.equal(percent(0.004), "1%");
  assert.equal(percent(0.998), "99%");
});

test("the two new Game settings are off by default and no preset turns them on", () => {
  for (const key of ["playersSeeClashOdds", "enemyAutopilot"] as const) {
    const s = SWITCHES.find((x) => x.key === key);
    assert.ok(s, key);
    assert.equal(s!.defaultOn, false);
    assert.ok(PRESET_FREE.includes(key));
    assert.notEqual(newGameSettings()[key], true);
  }
  const game = (settings: Record<string, unknown>) => ({ settings }) as unknown as GameDoc;
  assert.equal(playersSeeClashOddsOn(game({})), false);
  assert.equal(enemyAutopilotOn(game({})), false);
  assert.equal(playersSeeClashOddsOn(undefined), false);
  assert.equal(playersSeeClashOddsOn(game({ playersSeeClashOdds: true })), true);
  assert.equal(enemyAutopilotOn(game({ enemyAutopilot: true })), true);
});

test("behaviour is cleaned: unknown values go, traits stay 0 to 10, and the preset fills the rest", () => {
  assert.equal(cleanBehavior(undefined), undefined);
  assert.equal(cleanBehavior("aggressive"), undefined);
  assert.deepEqual(cleanBehavior({ preset: "nope" }), { preset: "balanced" });
  const b = cleanBehavior({ preset: "hunter", traits: { caution: 42, focus: -3, bogus: 5, aggression: "x" }, priority: "nearest", avoidDown: false, pageHints: { p1: "finisher", p2: "sometimes" }, extra: 1 });
  assert.deepEqual(b, { preset: "hunter", traits: { caution: 10, focus: 0 }, priority: "nearest", avoidDown: false, pageHints: { p1: "finisher" } });
  const traits = traitsOf(b);
  assert.equal(traits.caution, 10);
  assert.equal(traits.cruelty, 9); // from Hunter
  // An old template with no behaviour plays Balanced.
  assert.deepEqual(traitsOf(undefined), traitsOf({ preset: "balanced" }));
});

test("statuses are read as helping or hurting whoever holds them", () => {
  assert.equal(statusLean(PRESET_EFFECTS["preset:burn"]), -1);
  assert.equal(statusLean(PRESET_EFFECTS["preset:bleed"]), -1);
  assert.equal(statusLean(PRESET_EFFECTS["preset:strength"]), 1);
  assert.equal(statusLean(PRESET_EFFECTS["preset:feeble"]), -1);
  assert.equal(statusLean(undefined), 0);
});

test("a plan only exists on the GM character's own Combat Actions", () => {
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 4, 1)])] })]);
  assert.equal(activeToken(s.table)!.id, "roland");
  assert.equal(planTurn(s.table, "rat", undefined, s.ctx), undefined);
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)!.id, "rat");
  const plan = planTurn(s.table, "rat", undefined, s.ctx, { samples: 6 });
  assert.ok(plan);
  assert.equal(plan!.steps.at(-1)!.kind, "end");
  const [step] = slots(plan);
  assert.equal(step.pageId, "bite");
  assert.deepEqual(step.targets, ["roland"]);
  assert.match(step.reason, /bite/);
});

test("planning never changes the real table, and its steps play as ordinary actions", () => {
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 2)], 1)] })]);
  s.act({ type: "endTurn" }, p1);
  const before = JSON.stringify(s.table);
  const plan = planTurn(s.table, "rat", { preset: "aggressive" }, s.ctx, { samples: 8 });
  assert.equal(JSON.stringify(s.table), before);
  for (const step of plan!.steps.filter((x) => x.kind !== "end")) for (const a of stepActions(step)) assert.ok(s.act(a));
  const placed = s.table.combat!.slots.filter((x) => x.ownerId === "rat");
  assert.equal(placed.length, slots(plan).length);
  assert.equal(s.table.tokens.rat.resources.light, 5 - slots(plan).length);
});

test("a Guardian Clashes a big Page aimed at its ally instead of hitting Unopposed", () => {
  const big = page("crush", [die("blunt", 6, 8), die("blunt", 6, 8)]);
  const guard = token("guard", "enemy", 3, 3, { pages: [page("parry", [die("block", 6, 6), die("slash", 6, 3)])] });
  const boss = token("boss", "enemy", 3, 2, { pages: [page("claw", [die("slash", 4, 1)])], resources: { hp: 12, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 } });
  const s = setup([big], [guard, boss]);
  // Roland swings at the hurt boss, then the guard's turn comes.
  const card = s.table.combat!.decks.roland.hand.find((c) => c.pageId === "crush")!;
  s.act({ type: "aim", source: "hand", cardId: card.id }, p1);
  s.act({ type: "slot", targets: ["boss"] }, p1);
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)!.id, "guard");
  const [step] = slots(planTurn(s.table, "guard", { preset: "guardian" }, s.ctx, { samples: 12 }));
  assert.ok(step);
  assert.deepEqual(step.targets, ["roland"]);
  assert.equal(step.unopposed, undefined);
  assert.equal(step.targetDie, 0);
  assert.match(step.reason, /Clash/);
  assert.match(step.reason, /saves boss/);
});

test("a Hunter goes after the weakest target", () => {
  const ann = token("ann", "player", 4, 3, { ownerId: "p2", resources: { hp: 9, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 } });
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 4)])] }), ann]);
  // Ann is in the fight too, as another player with no deck.
  s.table.combat!.order = s.table.combat!.order.filter((x) => x.tokenId !== "ann");
  s.table.combat!.order.push({ tokenId: "ann", roll: 1, bonus: 0, speed: 1, dice: 1 });
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)!.id, "rat");
  const [step] = slots(planTurn(s.table, "rat", { preset: "hunter" }, s.ctx, { samples: 10 }));
  assert.deepEqual(step.targets, ["ann"]);
});

test("Passives count: a Passive that powers up Pierce dice makes the Pierce Page the pick", () => {
  const pierceUp: EffectDef = {
    name: "Pierce training",
    kind: "passive",
    decay: "none",
    rules: [{ id: "r1", when: "roll", checks: [{ kind: "die", dieKind: "pierce" }], actions: [{ kind: "addPower", amount: { kind: "number", n: 6 } }] }],
  };
  const pages = [page("slash", [die("slash", 6, 3)]), page("pierce", [die("pierce", 6, 1)])];
  const without = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages })]);
  without.act({ type: "endTurn" }, p1);
  assert.equal(slots(planTurn(without.table, "rat", { preset: "aggressive" }, without.ctx, { samples: 12 }))[0].pageId, "slash");
  const withIt = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages, passiveEffects: ["pierceUp"] })], { pierceUp });
  withIt.act({ type: "endTurn" }, p1);
  assert.equal(slots(planTurn(withIt.table, "rat", { preset: "aggressive" }, withIt.ctx, { samples: 12 }))[0].pageId, "pierce");
});

test("the plan never depends on which cards a player holds", () => {
  const strong = page("strong", [die("slash", 6, 9)]);
  const weak = page("weak", [die("slash", 4, 0)]);
  const s = setup([strong, weak], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 2)]), page("guard", [die("block", 6, 3)])] })], {}, [...Array(6).fill("strong"), ...Array(6).fill("weak")]);
  s.act({ type: "endTurn" }, p1);
  const deck = s.table.combat!.decks.roland;
  // Every strong card in hand, then every weak one: the same plan both ways.
  const all = [...deck.hand, ...deck.draw];
  const n0 = deck.hand.length;
  const order = (first: string) => [...all.filter((c) => c.pageId === first), ...all.filter((c) => c.pageId !== first)];
  deck.hand = order("strong").slice(0, n0);
  deck.draw = order("strong").slice(n0);
  const a = planTurn(s.table, "rat", undefined, s.ctx, { samples: 8, seed: 3 });
  deck.hand = order("weak").slice(0, n0);
  deck.draw = order("weak").slice(n0);
  const b = planTurn(s.table, "rat", undefined, s.ctx, { samples: 8, seed: 3 });
  assert.deepEqual(
    a!.steps.map((x) => ({ ...x, ...(x.kind === "slot" ? { cardId: "" } : {}) })),
    b!.steps.map((x) => ({ ...x, ...(x.kind === "slot" ? { cardId: "" } : {}) })),
  );
});

test("out of reach, it plans a move first; a skipped Speed Die stays empty; Never Pages are left out", () => {
  const rat = token("rat", "enemy", 6, 2, { pages: [page("bite", [die("pierce", 6, 2)]), page("secret", [die("pierce", 6, 30)])], justice: 0 });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat]);
  s.act({ type: "endTurn" }, p1);
  const plan = planTurn(s.table, "rat", { preset: "balanced", pageHints: { secret: "never" } }, s.ctx, { samples: 6 });
  assert.equal(plan!.steps[0].kind, "move");
  const [step] = slots(plan);
  assert.equal(step.pageId, "bite");
  const skipped = planTurn(s.table, "rat", undefined, s.ctx, { samples: 6, skipDice: [0] });
  assert.equal(slots(skipped).length, 0);
});

test("a template keeps its cleaned behaviour, and one saved before behaviour has none", () => {
  const old = normalizeNpc({ ...blankNpc(), name: "Old rat" });
  assert.equal("behavior" in old, false);
  const t = normalizeNpc({ ...blankNpc(), name: "Guard", behavior: { preset: "guardian", traits: { loyalty: 99 }, junk: true } });
  assert.deepEqual(t.behavior, { preset: "guardian", traits: { loyalty: 10 } });
  assert.equal("behavior" in normalizeNpc({ ...blankNpc(), behavior: "nope" }), false);
});
