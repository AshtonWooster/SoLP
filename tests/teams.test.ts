// Combat teams (shared/teams.ts) and the Healer autopilot preset. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page } from "../shared/character.ts";
import { planTurn, supportKinds, type PlannedSlot } from "../shared/autopilot.ts";
import { cleanBehavior, healBelowOf } from "../shared/behavior.ts";
import { canRecoverFromPanic, guardDice, opposed } from "../shared/combat.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { allied, ENEMIES, hostile, PARTY, teamList, teamOf, teamsFight } from "../shared/teams.ts";
import { cleanGroup, encounterPlacement } from "../shared/encounters.ts";
import type { Side, TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };

let n = 0;
const die = (kind: DiceKind, sides: number, base: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides, basePower: base });
const page = (id: string, dice: Dice[], cost = 0, extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost, type: "melee", dice, effect: "", ...extra });

function token(id: string, side: Side, x: number, y: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y, color: "#fff",
    resources: { hp: 40, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

const hurt = (hp: number) => ({ resources: { hp, maxHp: 40, stagger: 30, maxStagger: 30, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 } });

const mendThem: EffectDef = { name: "Mend them", kind: "die", decay: "none", rules: [{ id: "r1", when: "use", checks: [], actions: [{ kind: "heal", target: { who: "them" }, amount: { kind: "number", n: 12 } }] }] };
const library: Record<string, EffectDef> = { ...PRESET_EFFECTS, mendThem };

/** Roland (player, first) and the GM's characters in the order given, all in combat. */
function setup(npcs: Token[], playerPages: Page[] = [page("jab", [die("slash", 4, 1)])], teams?: TableState["teams"]) {
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: { roland: token("roland", "player", 2, 2, { ownerId: "p1", justice: 100 }), ...Object.fromEntries(npcs.map((t) => [t.id, t])) },
    log: [],
    ...(teams ? { teams } : {}),
  };
  const loadout: Loadout = { pages: Object.fromEntries(playerPages.map((p) => [p.id, p])), deck: playerPages.flatMap((p) => Array(Math.floor(12 / playerPages.length)).fill(p.id)), aux: [] };
  const ctx: EngineContext = { loadout: (id) => (id === "roland" ? loadout : undefined), effectDef: (id) => library[id] };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", ...npcs.map((t) => t.id)] });
  table.combat!.order.sort((a, b) => (a.tokenId === "roland" ? -1 : b.tokenId === "roland" ? 1 : npcs.findIndex((t) => t.id === a.tokenId) - npcs.findIndex((t) => t.id === b.tokenId)));
  table.combat!.turn = 0;
  return { table, ctx, act };
}

const slots = (plan: ReturnType<typeof planTurn>) => (plan?.steps ?? []).filter((s): s is PlannedSlot => s.kind === "slot");

test("with no teams, who fights whom is exactly the old sides", () => {
  const sides: Side[] = ["player", "ally", "enemy", "neutral"];
  for (const a of sides) {
    for (const b of sides) {
      assert.equal(hostile({}, { side: a }, { side: b }), opposed(a, b), `${a} vs ${b}`);
    }
  }
  assert.equal(teamOf({}, { side: "ally" }), PARTY);
  assert.equal(teamOf({}, { side: "enemy" }), ENEMIES);
  // Neutral characters help nobody and nobody helps them.
  assert.equal(allied({}, { side: "neutral" }, { side: "neutral" }), false);
  assert.equal(allied({}, { side: "player" }, { side: "ally" }), true);
});

test("the GM adds teams, makes peace, and a team that's gone sends its characters back to their side", () => {
  const s = setup([token("guard", "enemy", 5, 5), token("rat", "enemy", 8, 5)]);
  s.act({ type: "teams", op: { op: "add", id: "watch", name: "City Watch" } });
  s.act({ type: "teams", op: { op: "add", id: "rats", name: "Rats" } });
  assert.deepEqual(teamList(s.table).map((t) => t.name), ["Party", "Enemies", "City Watch", "Rats"]);
  // A new team fights everyone.
  assert.equal(teamsFight(s.table, "watch", PARTY), true);
  assert.equal(teamsFight(s.table, "watch", "rats"), true);
  s.act({ type: "setTeam", tokenId: "guard", team: "watch" });
  s.act({ type: "setTeam", tokenId: "rat", team: "rats" });
  assert.equal(hostile(s.table, s.table.tokens.guard, s.table.tokens.roland), true);
  s.act({ type: "teams", op: { op: "fight", a: "watch", b: PARTY, fight: false } });
  assert.equal(hostile(s.table, s.table.tokens.guard, s.table.tokens.roland), false);
  assert.equal(hostile(s.table, s.table.tokens.roland, s.table.tokens.guard), false, "peace works both ways");
  assert.equal(allied(s.table, s.table.tokens.guard, s.table.tokens.roland), true);
  assert.equal(hostile(s.table, s.table.tokens.guard, s.table.tokens.rat), true);
  // Players can't change teams.
  assert.throws(() => s.act({ type: "setTeam", tokenId: "rat", team: "watch" }, p1));
  assert.throws(() => s.act({ type: "teams", op: { op: "add", id: "x", name: "X" } }, p1));
  // Built-in teams can't be removed; others can.
  assert.throws(() => s.act({ type: "teams", op: { op: "remove", id: PARTY } }));
  s.act({ type: "teams", op: { op: "remove", id: "watch" } });
  assert.equal(s.table.tokens.guard.team, undefined);
  assert.equal(hostile(s.table, s.table.tokens.guard, s.table.tokens.roland), true);
  assert.ok(!(s.table.teams ?? []).some((t) => t.peace?.includes("watch")));
});

test("an untouched table stores no teams, and the Party and Enemies can make peace", () => {
  const s = setup([token("rat", "enemy", 8, 5)]);
  s.act({ type: "teams", op: { op: "rename", id: ENEMIES, name: "Rats" } });
  assert.equal(teamList(s.table)[1].name, "Rats");
  s.act({ type: "teams", op: { op: "rename", id: ENEMIES, name: "Enemies" } });
  assert.equal(s.table.teams, undefined);
  s.act({ type: "teams", op: { op: "fight", a: PARTY, b: ENEMIES, fight: false } });
  assert.equal(hostile(s.table, s.table.tokens.rat, s.table.tokens.roland), false);
  s.act({ type: "teams", op: { op: "fight", a: PARTY, b: ENEMIES, fight: true } });
  assert.equal(s.table.teams, undefined);
});

test("group actions put several characters on a team at once", () => {
  const s = setup([token("a", "enemy", 5, 5), token("b", "enemy", 6, 5)]);
  s.act({ type: "teams", op: { op: "add", id: "sweep", name: "Sweepers" } });
  s.act({ type: "groupAct", tokenIds: ["a", "b"], op: { kind: "team", team: "sweep" } });
  assert.equal(s.table.tokens.a.team, "sweep");
  assert.equal(s.table.tokens.b.team, "sweep");
  s.act({ type: "groupAct", tokenIds: ["a", "b"], op: { kind: "team", team: "" } });
  assert.equal(s.table.tokens.a.team, undefined);
});

test("players see only the teams the GM shares", () => {
  const s = setup([token("guard", "enemy", 5, 5), token("spy", "enemy", 6, 5)]);
  s.act({ type: "teams", op: { op: "add", id: "watch", name: "City Watch" } });
  s.act({ type: "teams", op: { op: "add", id: "cult", name: "Cult" } });
  s.act({ type: "setTeam", tokenId: "guard", team: "watch" });
  s.act({ type: "setTeam", tokenId: "spy", team: "cult" });
  s.act({ type: "teams", op: { op: "fight", a: "watch", b: "cult", fight: false } });
  let seen = tableForPlayers(s.table);
  assert.equal(seen.teams, undefined);
  assert.equal(seen.tokens.guard.team, undefined);
  s.act({ type: "teams", op: { op: "share", id: "watch", shown: true } });
  seen = tableForPlayers(s.table);
  assert.deepEqual(seen.teams?.map((t) => t.id), ["watch"]);
  assert.equal(seen.tokens.guard.team, "watch");
  assert.equal(seen.tokens.spy.team, undefined, "the unshared team stays hidden");
  assert.deepEqual(seen.teams?.[0].peace, undefined, "peace with a hidden team isn't sent");
  // The GM's own table keeps everything.
  assert.equal(s.table.tokens.spy.team, "cult");
});

test("helping, guarding and calming follow the teams", () => {
  const watch = token("guard", "enemy", 3, 2, { pages: [page("parry", [die("block", 6, 4)], 0, { weaponStyle: "defensive" })] });
  const rat = token("rat", "enemy", 6, 2, { pages: [page("bite", [die("pierce", 4, 1)])] });
  const s = setup([watch, rat], undefined, [{ id: "watch", name: "Watch", color: "#8fb35a", peace: [PARTY] }]);
  s.table.tokens.guard.team = "watch";
  s.table.tokens.roland.status = { panic: true };
  assert.equal(canRecoverFromPanic(s.table, s.table.tokens.guard, s.table.tokens.roland), true);
  assert.equal(canRecoverFromPanic(s.table, s.table.tokens.rat, s.table.tokens.roland), false);
  // The rat's bite aimed at Roland can be guarded by the Watch (a Defensive Weapon's Page), not by another rat.
  delete s.table.tokens.roland.status;
  const c = s.table.combat!;
  c.pages.bite = rat.pages![0];
  c.slots.push({ id: "s1", ownerId: "rat", die: 0, pageId: "bite", targets: [{ tokenId: "roland" }] } as never);
  assert.deepEqual(guardDice(s.table, s.table.tokens.guard, watch.pages![0], "rat"), [0]);
});

test("autopilot in a three-way fight: allies of the party attack the other teams, never the party", () => {
  const blade = page("blade", [die("slash", 6, 3)]);
  const ally = token("guard", "enemy", 3, 2, { team: "watch", pages: [blade] });
  const rat = token("rat", "enemy", 4, 2, { team: "rats", pages: [page("bite", [die("pierce", 4, 1)])] });
  const sweeper = token("sweeper", "enemy", 3, 3, { team: "sweep", pages: [blade] });
  const teams = [
    { id: "watch", name: "Watch", color: "#8fb35a", peace: [PARTY] },
    { id: "rats", name: "Rats", color: "#c8483d" },
    { id: "sweep", name: "Sweepers", color: "#a77bd6" },
  ];
  const s = setup([ally, rat, sweeper], undefined, teams);
  s.act({ type: "endTurn" }, p1);
  for (let i = 0; i < 4; i++) {
    const plan = planTurn(s.table, "guard", { preset: "aggressive" }, s.ctx, { samples: 6, seed: i });
    for (const st of slots(plan)) assert.ok(!st.targets.includes("roland"), "never the party");
    assert.ok(slots(plan).some((st) => st.targets.includes("rat") || st.targets.includes("sweeper")));
  }
  // The Sweeper fights everyone: a hurt Rat is fair game.
  s.table.tokens.rat.resources.hp = 4;
  s.table.combat!.turn = s.table.combat!.order.findIndex((x) => x.tokenId === "sweeper");
  const sw = planTurn(s.table, "sweeper", { preset: "hunter" }, s.ctx, { samples: 6 });
  assert.ok(slots(sw).some((st) => st.targets.includes("rat")));
});

test("old games: an enemy with no teams still goes after the player", () => {
  const s = setup([token("rat", "enemy", 3, 2, { pages: [page("bite", [die("pierce", 6, 3)])] })]);
  s.act({ type: "endTurn" }, p1);
  const [step] = slots(planTurn(s.table, "rat", undefined, s.ctx, { samples: 6 }));
  assert.deepEqual(step.targets, ["roland"]);
});

test("Healer is a preset with a heal threshold", () => {
  assert.equal(cleanBehavior({ preset: "healer" })?.preset, "healer");
  assert.equal(healBelowOf({ preset: "healer" }), 70);
  assert.equal(healBelowOf({ preset: "balanced" }), 50);
  assert.equal(cleanBehavior({ preset: "healer", healBelow: 300 })?.healBelow, 100);
  assert.equal(cleanBehavior({ preset: "balanced", healBelow: "x" })?.healBelow, undefined);
});

test("support Pages are found from their effects on the target", () => {
  const def = (id: string) => library[id];
  assert.deepEqual(supportKinds(page("mend", [die("block", 4, 1)], 0, { effectIds: ["mendThem"] }), def), ["heals"]);
  assert.deepEqual(supportKinds(page("jab", [die("slash", 4, 1)]), def), []);
});

test("a Healer aims its heal Page at the most hurt ally, on a free die, Unopposed", () => {
  const mend = page("mend", [die("block", 4, 1)], 1, { effectIds: ["mendThem"] });
  const rod = page("rod", [die("blunt", 4, 2)]);
  const healer = token("ilse", "ally", 3, 2, { pages: [mend, rod] });
  const watchman = token("watchman", "ally", 4, 2, { ...hurt(10), pages: [rod] });
  const rat = token("rat", "enemy", 3, 3, { pages: [page("bite", [die("pierce", 4, 1)])] });
  const s = setup([healer, watchman, rat]);
  s.table.tokens.roland.resources.hp = 30;
  s.act({ type: "endTurn" }, p1);
  const plan = planTurn(s.table, "ilse", { preset: "healer" }, s.ctx, { samples: 8 });
  const heal = slots(plan).find((st) => st.pageId === "mend" || (st as { page?: Page }).page?.id === "mend") ?? slots(plan)[0];
  assert.ok(heal, "it plans a Page");
  assert.deepEqual(heal.targets, ["watchman"]);
  assert.equal(heal.unopposed, true);
  assert.match(heal.reason, /heals allies/);
});

test("a Healer with nobody hurt attacks, and never aims a damaging Page at an ally", () => {
  const mend = page("mend", [die("block", 4, 1)], 1, { effectIds: ["mendThem"] });
  const rod = page("rod", [die("blunt", 6, 3)]);
  const healer = token("ilse", "ally", 3, 2, { pages: [mend, rod] });
  const rat = token("rat", "enemy", 3, 3, { pages: [page("bite", [die("pierce", 4, 1)])] });
  const s = setup([healer, rat]);
  s.act({ type: "endTurn" }, p1);
  const plan = planTurn(s.table, "ilse", { preset: "healer" }, s.ctx, { samples: 8 });
  for (const st of slots(plan)) assert.ok(!st.targets.includes("roland"));
  assert.ok(slots(plan).some((st) => st.targets.includes("rat")));
});

test("an encounter group's team: placing it puts its copies on that team, adding the team if needed", () => {
  const g = cleanGroup({ templateId: "t1", name: "Sweeper", count: 2, team: "  Sweepers " });
  assert.equal(g?.team, "Sweepers");
  const s = setup([]);
  const spawn = { name: "Sweeper", side: "enemy", maxHp: 20, maxStagger: 10, maxLight: 3, maxSanity: 15, justice: 0, pages: [], deck: [] } as never;
  const { action } = encounterPlacement({ groups: [g!] } as never, { entryId: "e1", name: "Pack", table: s.table, templates: { t1: { rank: 9, spawn } }, party: [] });
  s.act(action);
  const placed = Object.values(s.table.tokens).filter((t) => t.templateId === "t1");
  assert.equal(placed.length, 2);
  const team = teamList(s.table).find((t) => t.name === "Sweepers");
  assert.ok(team);
  for (const t of placed) assert.equal(t.team, team!.id);
  // Placing again reuses the team.
  s.act(action);
  assert.equal(teamList(s.table).filter((t) => t.name === "Sweepers").length, 1);
});
