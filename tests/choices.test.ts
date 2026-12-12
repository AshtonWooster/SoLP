// "Let them choose" (an Effect action, shared/choices.ts): the Effect asks the character's player or
// the GM to pick one of its choices; combat goes on, and the fallback happens if nobody picks before
// the turn moves on. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { ACTION_OPTIONS, cleanEffect, describeEffect, type Action, type EffectDef } from "../shared/effects.ts";
import { inboxItems } from "../shared/gmInbox.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const p2: Actor = { uid: "p2", role: "player", displayName: "P2" };
const num = (k: number) => ({ kind: "number" as const, n: k });
const slash: Page = { id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 1, basePower: 4 }], effect: "" };
const mark: EffectDef = { name: "Mark", kind: "status", decay: "none", rules: [] };
const choose: Action = {
  kind: "choose",
  amount: num(1),
  choices: [
    { label: "Mend", actions: [{ kind: "heal", target: { who: "me" }, amount: num(5) }] },
    { label: "Mark them", actions: [{ kind: "give", target: { who: "them" }, amount: num(2), effectId: "mark" }] },
  ],
  fallback: 0,
};
const fork: EffectDef = { name: "Fork in the Road", kind: "passive", decay: "none", cost: 1, rules: [{ id: "r1", when: "hit", checks: [], actions: [choose] }] };
const res = (hp: number): Token["resources"] => ({ hp, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });

function setup() {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: { id: "roland", name: "Roland", side: "player", x: 2, y: 2, color: "#fff", resources: res(20), ownerId: "p1", justice: 100 },
      rat: { id: "rat", name: "Rat", side: "enemy", x: 3, y: 2, color: "#fff", resources: res(30), justice: -100, pages: [{ ...slash, id: "bite", name: "Bite" }] },
    },
    log: [],
  };
  const library: Record<string, EffectDef> = { mark, fork };
  const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [], passiveEffects: ["fork"], stats: { justice: 4 } };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id] };
  const act = (a: TableAction, who: Actor = p1) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "rat"] }, gm);
  const stacks = (id: string) => (table.tokens[id].effects ?? []).filter((e) => e.defId === "mark").reduce((x, e) => x + e.count, 0);
  // Roland's Page hits the Rat One-Sided at the start of his next turn, and Fork in the Road asks.
  const card = table.combat!.decks.roland.hand[0];
  act({ type: "aim", source: "hand", cardId: card.id });
  act({ type: "slot", targets: ["rat"] });
  act({ type: "endTurn" }, p1);
  act({ type: "endTurn" }, gm);
  return { table, act, stacks, hp: (id: string) => table.tokens[id].resources.hp };
}

test("the player picks one of the choices, and only that one happens", () => {
  const s = setup();
  const waiting = s.table.combat!.choices!;
  assert.equal(waiting.length, 1);
  assert.equal(waiting[0].tokenId, "roland");
  assert.equal(waiting[0].otherId, "rat");
  assert.ok(s.table.log.some((l) => l.includes("Roland chooses what Fork in the Road does")));
  assert.equal(s.hp("roland"), 20, "nothing happened yet");
  s.act({ type: "chooseEffect", choiceId: waiting[0].id, index: 1 });
  assert.equal(s.stacks("rat"), 2);
  assert.equal(s.hp("roland"), 20, "the other choice didn't happen");
  assert.equal(s.table.combat!.choices, undefined);
  assert.ok(s.table.log.some((l) => l.includes("Roland's Fork in the Road: Mark them.")));
  assert.throws(() => s.act({ type: "chooseEffect", choiceId: waiting[0].id, index: 0 }), /already made/);
});

test("if nobody picks before the turn ends, the fallback happens", () => {
  const s = setup();
  s.act({ type: "endTurn" }, p1);
  assert.equal(s.table.combat!.choices, undefined);
  assert.equal(s.hp("roland"), 25, "Mend: +5 Health");
  assert.equal(s.stacks("rat"), 0);
  assert.ok(s.table.log.some((l) => l.includes("Mend (nobody picked)")));
});

test("only the character's player or the GM may pick; players see only their own choices", () => {
  const s = setup();
  const id = s.table.combat!.choices![0].id;
  assert.throws(() => s.act({ type: "chooseEffect", choiceId: id, index: 1 }, p2), /isn't yours/);
  assert.throws(() => s.act({ type: "chooseEffect", choiceId: id, index: 5 }), /Pick one/);
  assert.equal(tableForPlayers(s.table, { viewer: "p1" }).combat!.choices?.length, 1);
  assert.equal(tableForPlayers(s.table, { viewer: "p2" }).combat!.choices, undefined);
  assert.equal(tableForPlayers(s.table).combat!.choices, undefined);
  // The GM's "Needs you" tray lists it, with a button per choice.
  const item = inboxItems({ table: s.table, name: (u) => u }).find((i) => i.kind === "choice")!;
  assert.equal(item.who, "Roland");
  assert.deepEqual(item.ref.options, ["Mend", "Mark them"]);
  s.act({ type: "chooseEffect", choiceId: id, index: 0 }, gm);
  assert.equal(s.hp("roland"), 25);
  assert.equal(inboxItems({ table: s.table, name: (u) => u }).length, 0);
});

test("a choice saves only actions that can wait, 2 or 3 choices, and reads in words", () => {
  assert.deepEqual(cleanEffect(fork), fork, "a saved choice comes back the same");
  const messy = cleanEffect({
    ...fork,
    rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "choose", amount: num(1), fallback: 9, choices: [{ label: "  Roll  ", actions: [{ kind: "addPower", amount: num(2) }, { kind: "draw", amount: num(1) }] }] }] }],
  });
  const a = messy.rules[0].actions[0];
  assert.equal(a.choices!.length, 2, "padded to 2 choices");
  assert.equal(a.choices![0].label, "Roll");
  assert.deepEqual(a.choices![0].actions.map((x) => x.kind), ["draw"], "a die's Power can't wait for a pick");
  assert.equal(a.choices![1].label, "Choice 2");
  assert.equal(a.fallback, 1);
  assert.equal(describeEffect(fork, { mark }), "When I hit someone, I choose one: Mend (I recover 5 Health) [if nobody picks]; or Mark them (they gain 2 Mark).");
  assert.ok(ACTION_OPTIONS.some((o) => o.value === "choose" && o.noAmount));
  // An older Effect without the action stays as it was.
  const plain: EffectDef = { name: "Plain", kind: "passive", decay: "none", cost: 1, rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "heal", target: { who: "me" }, amount: num(1) }] }] };
  assert.deepEqual(cleanEffect(plain), plain);
});
