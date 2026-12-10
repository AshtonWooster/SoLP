// The Enemy autopilot's second round (shared/autopilot.ts, shared/behavior.ts, shared/dryRun.ts):
// items and helping allies, sight, tactics, Difficulty, morale, no overkill, Passive goals, status
// likes, odds from practice runs, round plans, the encounter dry run, and the new table actions.
// Every new field is optional, so saved templates, encounters and tables read as before.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, InventoryItem, Page } from "../shared/character.ts";
import {
  cleanBehavior,
  mergeBehavior,
  passiveGoals,
  planRound,
  planTurn,
  simulatedOdds,
  statusWorth,
  stepActions,
  stepKey,
  type Behavior,
  type PlannedSlot,
  type PlanStep,
} from "../shared/autopilot.ts";
import { dieOdds } from "../shared/clashOdds.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import { activeToken, applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { dryRun, type DryRunInput } from "../shared/dryRun.ts";
import { cleanGroup, encounterPlacement } from "../shared/encounters.ts";
import { runJob } from "../shared/plannerJobs.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { SWITCHES } from "../shared/gameSettings.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, sides: number, base: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides, basePower: base });
const page = (id: string, dice: Dice[], cost = 0, extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost, type: "melee", dice, effect: "" , ...extra });

function token(id: string, side: Token["side"], x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 40, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const hurt = (hp: number) => ({ hp, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 });

/** Roland (player, always first) and whatever GM characters are given, all in combat, in that order. */
function setup(playerPages: Page[], npcs: Token[], library: Record<string, EffectDef> = {}, opts: { map?: Partial<TableState["map"]>; knockOutRules?: boolean } = {}) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10, ...opts.map },
    tokens: { roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }), ...Object.fromEntries(npcs.map((t) => [t.id, t])) },
    log: [],
  };
  const loadout: Loadout = { pages: Object.fromEntries(playerPages.map((p) => [p.id, p])), deck: playerPages.flatMap((p) => Array(Math.floor(12 / playerPages.length)).fill(p.id)), aux: [] };
  const defs = { ...PRESET_EFFECTS, ...library };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => defs[id], knockOutRules: () => !!opts.knockOutRules };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", ...npcs.map((t) => t.id)] });
  table.combat!.order.sort((a, b) => (a.tokenId === "roland" ? -1 : b.tokenId === "roland" ? 1 : npcs.findIndex((t) => t.id === a.tokenId) - npcs.findIndex((t) => t.id === b.tokenId)));
  table.combat!.turn = 0;
  return { table, ctx, act, loadout };
}

const slots = (steps: PlanStep[] | undefined) => (steps ?? []).filter((s): s is PlannedSlot => s.kind === "slot");

test("the new behaviour fields are cleaned, and a behaviour saved before them reads exactly the same", () => {
  const old: Behavior = { preset: "guardian", traits: { loyalty: 10 }, priority: "nearest", avoidDown: false, pageHints: { p1: "finisher" } };
  assert.deepEqual(cleanBehavior(old), old);
  const b = cleanBehavior({
    preset: "flee",
    difficulty: 3.6,
    likes: { "preset:bleed": 3, "preset:burn": 2, junk: 7 },
    sight: "all",
    sightRange: 250,
    morale: { below: 30, leaderFalls: true, extra: 1 },
    leader: true,
    ignoreGoals: ["a", 5, "a"],
    barks: [{ when: "knockOut", text: "  One down. " }, { when: "never", text: "x" }, { when: "start", text: "" }],
    tactics: [
      { checks: [{ kind: "health", cmp: "atMost", n: 50 }], do: { kind: "preset", preset: "berserker" } },
      { checks: [], do: { kind: "preferPage", pageId: "" } },
      { checks: [], do: { kind: "keepAway", n: 99 } },
      { checks: [], do: { kind: "nonsense" } },
    ],
  });
  assert.equal(b!.preset, "flee");
  assert.equal(b!.difficulty, 4);
  assert.deepEqual(b!.likes, { "preset:bleed": 3 }, "Normal is the default, so it isn't kept");
  assert.equal(b!.sight, "all");
  assert.equal(b!.sightRange, 99);
  assert.deepEqual(b!.morale, { below: 30, leaderFalls: true });
  assert.equal(b!.leader, true);
  assert.deepEqual(b!.ignoreGoals, ["a"]);
  assert.deepEqual(b!.barks, [{ when: "knockOut", text: "One down." }, { when: "start", text: "" }]);
  assert.equal(b!.tactics!.length, 2);
  assert.equal(b!.tactics![0].do.kind, "preset");
  assert.deepEqual(b!.tactics![1].do, { kind: "keepAway", n: 20 });
  // Sharp (10) is the default, so it isn't kept.
  assert.equal("difficulty" in cleanBehavior({ preset: "balanced", difficulty: 10 })!, false);
});

test("no new Game setting: the autopilot's new behaviour stays behind Enemy autopilot, off by default", () => {
  const keys = SWITCHES.map((s) => s.key);
  for (const k of ["smarterAutopilot", "autopilotSight", "dryRun"]) assert.equal(keys.includes(k as never), false);
  assert.equal(SWITCHES.find((s) => s.key === "enemyAutopilot")!.defaultOn, false);
});

test("a copy's own behaviour, whom it may see and the team tactics never reach players", () => {
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 4, 1)])] })]);
  assert.equal(s.act({ type: "setBehavior", tokenId: "rat", behavior: { preset: "berserker", junk: 1 } as unknown as Behavior }), true);
  assert.deepEqual(s.table.tokens.rat.behavior, { preset: "berserker" });
  s.act({ type: "setSees", tokenId: "rat", targetId: "roland", on: true });
  assert.deepEqual(s.table.tokens.rat.sees, ["roland"]);
  s.act({ type: "teamTactics", tactics: "focus" });
  assert.equal(s.table.combat!.teamTactics, "focus");
  const seen = tableForPlayers(s.table);
  assert.equal(seen.tokens.rat.behavior, undefined);
  assert.equal(seen.tokens.rat.sees, undefined);
  assert.equal(seen.combat!.teamTactics, undefined);
  // Players can't change any of it.
  assert.throws(() => s.act({ type: "setBehavior", tokenId: "rat", behavior: null }, p1));
  assert.throws(() => s.act({ type: "teamTactics", tactics: null }, p1));
  assert.throws(() => s.act({ type: "bark", tokenId: "rat", text: "hi" }, p1));
  // Back to the template's, and players' own characters have none.
  s.act({ type: "setBehavior", tokenId: "rat", behavior: null });
  assert.equal(s.table.tokens.rat.behavior, undefined);
  assert.throws(() => s.act({ type: "setBehavior", tokenId: "roland", behavior: { preset: "hunter" } }));
  s.act({ type: "setSees", tokenId: "rat", targetId: "roland", on: false });
  assert.equal(s.table.tokens.rat.sees, undefined);
  // A line it says goes to the log.
  s.act({ type: "bark", tokenId: "rat", text: "  You'll pay  for that! " });
  assert.match(s.table.log.at(-1)!, /rat: "You'll pay for that!"/);
});

test("an encounter group's behaviour goes on top of its template's, and its copies carry it", () => {
  assert.equal(cleanGroup({ templateId: "rat", behavior: "x" })!.behavior, undefined);
  const g = cleanGroup({ templateId: "rat", count: 2, behavior: { preset: "hunter", difficulty: 4 } })!;
  assert.deepEqual(g.behavior, { preset: "hunter", difficulty: 4 });
  const template: Behavior = { preset: "guardian", traits: { loyalty: 10 }, barks: [{ when: "start", text: "Halt!" }] };
  assert.deepEqual(mergeBehavior(template, g.behavior), { preset: "hunter", difficulty: 4, barks: [{ when: "start", text: "Halt!" }] });
  assert.deepEqual(mergeBehavior(template, undefined), template);
  const spawn = { name: "Rat", color: "#f00", side: "enemy" as const, maxHp: 20, maxStagger: 10, maxLight: 3, maxSanity: 15, justice: 0, resistances: {}, staggerResistances: {}, pages: [], deck: [] };
  const table: TableState = { map: { id: "m1", name: "m", width: 10, height: 6 }, tokens: {}, log: [] };
  const placed = encounterPlacement({ id: "e1", name: "Ambush", groups: [g] }, { table, templates: { rat: { rank: 9, spawn, behavior: template } }, party: [], now: 0 } as never);
  applyAction(table, placed.action, gm);
  const rats = Object.values(table.tokens);
  assert.equal(rats.length, 2);
  for (const r of rats) assert.equal(r.behavior?.preset, "hunter");
  // A group without one leaves its copies to the template.
  const plain = encounterPlacement({ id: "e2", name: "Plain", groups: [cleanGroup({ templateId: "rat" })!] }, { table: { ...table, tokens: {} }, templates: { rat: { rank: 9, spawn } }, party: [], now: 0 } as never);
  assert.equal(plain.action.spawns[0].behavior, undefined);
});

test("it uses its own Usable Item when hurt", () => {
  const mend: EffectDef = { name: "Mend", kind: "die", decay: "none", rules: [{ id: "r1", when: "use", checks: [], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 15 } }] }] };
  const kit: InventoryItem = { id: "kit", name: "Medkit", description: "", kind: "item", stacking: true, count: 1, maxStack: 5, usable: true, consumable: true, maxUses: 1, uses: 1, effectIds: ["mend"] };
  const rat = token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 4, 1)])], items: [kit], resources: hurt(8) });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat], { mend });
  s.act({ type: "endTurn" }, p1);
  const plan = planTurn(s.table, "rat", { preset: "defensive" }, s.ctx, { samples: 6 })!;
  const item = plan.steps.find((x) => x.kind === "item");
  assert.ok(item, "plans to use the Medkit");
  assert.equal(stepKey(item!), "item:kit");
  assert.deepEqual(stepActions(item!, "rat"), [{ type: "useItem", itemId: "kit", tokenId: "rat" }]);
  for (const a of stepActions(item!, "rat")) assert.ok(s.act(a));
  assert.equal(s.table.tokens.rat.resources.hp, 23);
  // Skipped, it isn't suggested again.
  const again = planTurn(s.table, "rat", { preset: "defensive" }, s.ctx, { samples: 6, skip: ["item:kit"] })!;
  assert.equal(again.steps.some((x) => x.kind === "item"), false);
});

test("a Support helps a Panicking ally before it attacks", () => {
  const boss = token("boss", "enemy", 4, 4, { pages: [page("claw", [die("slash", 4, 1)])], status: { panic: true, panicType: 1 } });
  const medic = token("medic", "enemy", 3, 3, { pages: [page("poke", [die("pierce", 4, 0)])], justice: 0 });
  const s = setup([page("jab", [die("slash", 4, 1)])], [medic, boss]);
  s.act({ type: "endTurn" }, p1);
  assert.equal(activeToken(s.table)!.id, "medic");
  const plan = planTurn(s.table, "medic", { preset: "support", tactics: [{ checks: [], do: { kind: "helpAllies" } }] }, s.ctx, { samples: 8 })!;
  const help = plan.steps.find((x) => x.kind === "recover");
  assert.ok(help, "plans to calm the boss");
  assert.deepEqual(stepActions(help!, "medic"), [{ type: "panicRecovery", tokenId: "boss" }]);
});

test("with Line of sight, it leaves alone whom it can't see, unless the GM lets it", () => {
  // A wall between the rat and Roland, floor to ceiling.
  const wall = { id: "w1", x1: 5, y1: 0, x2: 5, y2: 10 };
  const rat = token("rat", "enemy", 7, 2, { pages: [page("shot", [die("pierce", 6, 2)], 0, { type: "ranged", range: 10 } as Partial<Page>)] });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat], {}, { map: { walls: [wall] as never } });
  s.act({ type: "endTurn" }, p1);
  const blind = planTurn(s.table, "rat", { preset: "aggressive" }, s.ctx, { samples: 4, lineOfSight: true, noMove: true })!;
  assert.equal(slots(blind.steps).length, 0);
  const note = blind.notes.find((x) => x.kind === "sight");
  assert.ok(note);
  assert.deepEqual(note!.action, { type: "setSees", tokenId: "rat", targetId: "roland", on: true });
  // Without the setting (and no fog), walls don't hide anyone from it.
  assert.equal(slots(planTurn(s.table, "rat", { preset: "aggressive" }, s.ctx, { samples: 4, noMove: true })!.steps).length, 1);
  // The GM lets it see Roland; or it sees through walls.
  s.act(note!.action!);
  assert.equal(slots(planTurn(s.table, "rat", { preset: "aggressive" }, s.ctx, { samples: 4, lineOfSight: true, noMove: true })!.steps).length, 1);
  s.act({ type: "setSees", tokenId: "rat", targetId: "roland", on: false });
  assert.equal(slots(planTurn(s.table, "rat", { preset: "aggressive", sight: "all" }, s.ctx, { samples: 4, lineOfSight: true, noMove: true })!.steps).length, 1);
});

test("tactics: below half Health it switches preset; a kept-back Page is left in its hand", () => {
  const rat = token("rat", "enemy", 3, 2, { pages: [page("big", [die("slash", 6, 6)]), page("small", [die("slash", 4, 1)])], resources: hurt(15) });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat]);
  s.act({ type: "endTurn" }, p1);
  const half = { kind: "health" as const, cmp: "atMost" as const, n: 50 };
  const berserk = planTurn(s.table, "rat", { preset: "defensive", tactics: [{ checks: [half], do: { kind: "preset", preset: "berserker" } }] }, s.ctx, { samples: 6 })!;
  assert.equal(berserk.preset, "berserker");
  assert.ok(berserk.notes.some((x) => x.kind === "tactic"));
  const healthy = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages: rat.pages })]);
  healthy.act({ type: "endTurn" }, p1);
  assert.equal(planTurn(healthy.table, "rat", { preset: "defensive", tactics: [{ checks: [half], do: { kind: "preset", preset: "berserker" } }] }, healthy.ctx, { samples: 6 })!.preset, "defensive");
  const kept = planTurn(s.table, "rat", { preset: "aggressive", tactics: [{ checks: [], do: { kind: "avoidPage", pageId: "big" } }] }, s.ctx, { samples: 6 })!;
  assert.equal(slots(kept.steps)[0].pageId, "small");
});

test("Difficulty: a gentle character sometimes takes a lesser idea, the same one every time for that turn", () => {
  const pages = [page("a", [die("slash", 6, 4)]), page("b", [die("slash", 4, 1)]), page("c", [die("pierce", 4, 2)])];
  let lesser = 0;
  for (let round = 1; round <= 12; round++) {
    const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 3, 2, { pages })]);
    s.act({ type: "endTurn" }, p1);
    s.table.combat!.round = round;
    const b: Behavior = { preset: "aggressive", difficulty: 0 };
    const one = planTurn(s.table, "rat", b, s.ctx, { samples: 6 })!;
    const two = planTurn(s.table, "rat", b, s.ctx, { samples: 6 })!;
    assert.deepEqual(one.steps, two.steps, "the plan holds still");
    if (one.notes.some((x) => x.kind === "difficulty")) lesser++;
  }
  assert.ok(lesser > 0 && lesser < 12, `lesser ideas now and then (${lesser} of 12)`);
});

test("no overkill: with an ally's big Page already on a nearly-down target, it hits someone else", () => {
  const ann = token("ann", "player", 4, 3, { ownerId: "p2", resources: hurt(6) });
  const brute = token("brute", "enemy", 3, 3, { pages: [page("smash", [die("blunt", 6, 9)])] });
  const rat = token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 3)])] });
  const s = setup([page("jab", [die("slash", 4, 1)])], [brute, rat, ann]);
  s.table.combat!.order = s.table.combat!.order.filter((x) => x.tokenId !== "ann");
  s.table.combat!.order.push({ tokenId: "ann", roll: 1, bonus: 0, speed: 1, dice: 1 });
  s.act({ type: "endTurn" }, p1);
  // The brute slots its smash on Ann.
  const card = s.table.combat!.decks.brute.hand[0];
  s.act({ type: "aim", source: "hand", cardId: card.id });
  s.act({ type: "slot", targets: ["ann"], targetDie: 0, unopposed: true });
  s.act({ type: "endTurn" });
  assert.equal(activeToken(s.table)!.id, "rat");
  const plan = planTurn(s.table, "rat", { preset: "hunter" }, s.ctx, { samples: 8 })!;
  assert.deepEqual(slots(plan.steps)[0].targets, ["roland"]);
});

test("morale: below its line it suggests Flee, never on its own; skipped, it keeps fighting", () => {
  const rat = token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 4, 1)])], resources: hurt(8) });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat]);
  s.act({ type: "endTurn" }, p1);
  const b: Behavior = { preset: "balanced", morale: { below: 25 } };
  const plan = planTurn(s.table, "rat", b, s.ctx, { samples: 4 })!;
  assert.equal(plan.steps[0].kind, "switch");
  const [a] = stepActions(plan.steps[0], "rat");
  assert.equal(a.type, "setBehavior");
  assert.equal((a as Extract<TableAction, { type: "setBehavior" }>).behavior!.preset, "flee");
  assert.equal(s.table.tokens.rat.behavior, undefined, "nothing changed until the GM clicks");
  assert.equal(planTurn(s.table, "rat", b, s.ctx, { samples: 4, skip: ["switch"] })!.steps[0].kind === "switch", false);
  // Playing like Flee: it runs.
  s.act(a);
  const run = planTurn(s.table, "rat", s.table.tokens.rat.behavior, s.ctx, { samples: 4 })!;
  const move = run.steps.find((x) => x.kind === "move");
  assert.ok(move && move.kind === "move" && move.x > 3, "moves away from Roland");
});

test("its Passives' goals are read from their checks, and a goal it meets scores higher", () => {
  const scent: EffectDef = {
    name: "Blood Scent",
    kind: "passive",
    decay: "none",
    rules: [{ id: "r", when: "roll", checks: [{ kind: "effect", whose: "them", effectId: "preset:bleed", cmp: "atLeast", n: 2 }], actions: [{ kind: "addPower", amount: { kind: "number", n: 1 } }] }],
  };
  const run: EffectDef = { name: "Running Start", kind: "passive", decay: "none", rules: [{ id: "r", when: "roll", checks: [{ kind: "moved", cmp: "atLeast", n: 3 }], actions: [{ kind: "addPower", amount: { kind: "number", n: 2 } }] }] };
  const goals = passiveGoals({ passiveEffects: ["scent", "run"] }, (id) => ({ scent, run, ...PRESET_EFFECTS })[id]);
  assert.deepEqual(goals.map((g) => g.kind).sort(), ["moveStraight", "targetHas"]);
  assert.match(goals.find((g) => g.kind === "targetHas")!.text, /Bleed/);
  // Two targets alike but for Bleed: it goes for the bleeding one.
  const ann = token("ann", "player", 4, 3, { ownerId: "p2", effects: [{ id: "e", name: "Bleed", count: 3, description: "", defId: "preset:bleed" }] });
  const rat = token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 4, 1)])], passiveEffects: ["scent"] });
  const s = setup([page("jab", [die("slash", 4, 1)])], [rat, ann], { scent });
  s.table.combat!.order = s.table.combat!.order.filter((x) => x.tokenId !== "ann");
  s.table.combat!.order.push({ tokenId: "ann", roll: 1, bonus: 0, speed: 1, dice: 1 });
  s.act({ type: "endTurn" }, p1);
  const step = slots(planTurn(s.table, "rat", { preset: "balanced" }, s.ctx, { samples: 8, noMove: true })!.steps)[0];
  assert.deepEqual(step.targets, ["ann"]);
  assert.ok(step.facts.some((f) => f.text.startsWith("Goal")));
  // Ignored, the goal doesn't count.
  const ignored = slots(planTurn(s.table, "rat", { preset: "balanced", ignoreGoals: [goals.find((g) => g.kind === "targetHas")!.key.replace(/^scent/, "scent")] }, s.ctx, { samples: 8, noMove: true })!.steps)[0];
  assert.equal(ignored.facts.some((f) => f.text.startsWith("Goal")), false);
});

test("status values: Bleed counts more than a custom status, and a status it doesn't like counts nothing", () => {
  const bleed = statusWorth("preset:bleed", PRESET_EFFECTS["preset:bleed"], true);
  assert.ok(bleed > 2);
  assert.equal(statusWorth("preset:bleed", PRESET_EFFECTS["preset:bleed"], true, { "preset:bleed": 0 }), 0);
  assert.equal(statusWorth("preset:bleed", PRESET_EFFECTS["preset:bleed"], true, { "preset:bleed": 3 }), bleed * 2);
  // Strength on our side is good, on theirs bad.
  assert.ok(statusWorth("preset:strength", PRESET_EFFECTS["preset:strength"], false) > 0);
  assert.ok(statusWorth("preset:strength", PRESET_EFFECTS["preset:strength"], true) < 0);
});

test("odds from practice runs match the dice, and a Passive that adds Power raises them", () => {
  const s = setup([page("jab", [die("slash", 6, 0)])], [token("rat", "enemy", 3, 2, { pages: [page("bite", [die("slash", 6, 0)])] })]);
  // Roland slots on the rat's die; then the rat answers it.
  const card = s.table.combat!.decks.roland.hand[0];
  s.act({ type: "aim", source: "hand", cardId: card.id }, p1);
  s.act({ type: "slot", targets: ["rat"], targetDie: 0, unopposed: true }, p1);
  s.act({ type: "endTurn" }, p1);
  const ratCard = s.table.combat!.decks.rat.hand[0];
  const odds = simulatedOdds(s.table, gm, "rat", "hand", ratCard.id, "roland", 0, s.ctx, 400)!;
  assert.ok(odds);
  const exact = dieOdds({ kind: "slash", sides: 6, basePower: 0 }, { kind: "slash", sides: 6, basePower: 0 }).win;
  assert.ok(Math.abs(odds.dice[0] - exact) < 0.08, `${odds.dice[0]} near ${exact}`);
  const strong: EffectDef = { name: "Strong", kind: "passive", decay: "none", rules: [{ id: "r", when: "roll", checks: [], actions: [{ kind: "addPower", amount: { kind: "number", n: 3 } }] }] };
  s.table.tokens.rat.passiveEffects = ["strong"];
  const ctx: EngineContext = { ...s.ctx, effectDef: (id) => (id === "strong" ? strong : s.ctx.effectDef!(id)) };
  const better = simulatedOdds(s.table, gm, "rat", "hand", ratCard.id, "roland", 0, ctx, 200)!;
  assert.ok(better.dice[0] > odds.dice[0] + 0.2);
  // Nothing on the real table changed.
  assert.equal(s.table.combat!.slots.length, 1);
});

test("the round's plans: each GM character plans around the ones before it, and Health after is estimated", () => {
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("a", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 3)])] }), token("b", "enemy", 3, 3, { pages: [page("claw", [die("slash", 6, 3)])] })]);
  s.act({ type: "endTurn" }, p1);
  const before = JSON.stringify(s.table);
  const round = planRound(s.table, () => ({ preset: "aggressive" }), s.ctx, { samples: 4 })!;
  assert.equal(JSON.stringify(s.table), before, "planning changes nothing");
  assert.deepEqual(round.entries.map((e) => e.tokenId), ["a", "b"]);
  assert.ok(round.health.roland);
  assert.ok(round.health.roland.after < round.health.roland.now);
  // The same through the worker's job runner, from plain data.
  const viaJob = runJob({ kind: "round", table: s.table, data: { loadouts: { roland: s.loadout }, effects: {}, flags: {} }, behaviors: { a: { preset: "aggressive" }, b: { preset: "aggressive" } }, opts: { samples: 4 } });
  assert.ok(viaJob && "entries" in viaJob && viaJob.entries.length === 2);
});

test("the encounter dry run plays whole fights from plain data, and a stronger party wins more", () => {
  const pp = [page("jab", [die("slash", 4, 2), die("pierce", 4, 1)]), page("guard", [die("block", 6, 2)])];
  const loadout: Loadout = { pages: Object.fromEntries(pp.map((p) => [p.id, p])), deck: pp.flatMap((p) => Array(6).fill(p.id)), aux: [] };
  const ep = [page("claw", [die("slash", 6, 2)]), page("parry", [die("block", 6, 3)])];
  const spawn = { name: "Rat", color: "#f00", side: "enemy" as const, maxHp: 30, maxStagger: 20, maxLight: 3, maxSanity: 15, justice: 2, resistances: {}, staggerResistances: {}, pages: ep, deck: ep.map((p) => ({ pageId: p.id, copies: 4 })) };
  const input = (maxHp: number): DryRunInput => ({
    map: { width: 10, height: 6 },
    party: [0, 1].map((i) => ({ uid: `u${i}`, profile: { name: `P${i}`, max: { maxHp, maxStagger: 30, maxSanity: 15, maxLight: 4 }, justice: 2 }, loadout })),
    enemies: [0, 1].map((i) => ({ templateId: "rat", spawn, x: 5, y: i * 2 })),
    playerBehavior: { preset: "aggressive" },
    fights: 6,
    maxRounds: 8,
    seed: 4,
    data: { effects: {}, flags: {} },
  });
  let calls = 0;
  const weak = dryRun(input(8), () => void calls++);
  assert.equal(calls, 6);
  assert.equal(weak.fights, 6);
  assert.equal(weak.partyWins + weak.enemyWins + weak.unfinished, 6);
  assert.equal(weak.rounds.reduce((a, x) => a + (x ?? 0), 0), 6);
  assert.deepEqual(weak.characters.map((c) => c.name).sort(), ["P0", "P1", "Rat", "Rat 2"]);
  const strong = dryRun(input(200));
  assert.ok(strong.partyDowns <= weak.partyDowns, "a sturdier party goes down no more often");
  // Stopping early.
  assert.equal(dryRun(input(40), (done) => done < 2).fights, 2);
});

test("a plan step played as suggested is ticked off by its key; the plan itself stays the same", () => {
  const s = setup([page("jab", [die("slash", 4, 1)])], [token("rat", "enemy", 6, 2, { pages: [page("bite", [die("pierce", 6, 2)]), page("nip", [die("slash", 4, 2)])], justice: 0 })]);
  s.act({ type: "endTurn" }, p1);
  const plan = planTurn(s.table, "rat", undefined, s.ctx, { samples: 6 })!;
  assert.deepEqual(plan.steps.map(stepKey), [...plan.steps.filter((x) => x.kind === "move").map(() => "move"), ...slots(plan.steps).map((x) => `die:${x.die}`), "end"]);
  for (const step of slots(plan.steps)) {
    assert.ok(step.facts.length > 0, "chips for the panel");
    assert.ok(step.parts.length > 0, "a score breakdown for Why?");
  }
});
