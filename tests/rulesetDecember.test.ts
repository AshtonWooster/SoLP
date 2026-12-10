// The 5 December rulebook (LoR_PMTTRPG Rules.md): named Secondary Stats, and the Game settings
// Revive with Medicine, Non-lethal blows, Mass Attacks use the Weapon's range, Force Damage, and
// Rounds and joining mid-combat, plus Offensive Type and the Special Page Page Points guide. Each
// setting is off unless the GM turns it on. Run with `npm run test:engine`.
// Dice here have 1 side: Final Power = 1 + Base Power.
import assert from "node:assert/strict";
import { mock, test } from "node:test";
import type { Dice, DiceKind, Page, PageType, Weapon } from "../shared/character.ts";
import type { EffectDef } from "../shared/effects.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { matchingPreset, newGameSettings, SETTINGS_PRESETS, SWITCHES } from "../shared/gameSettings.ts";
import { addDiceCost, newDieBaseRoll, pagePointBudget, weaponPagePoints } from "../shared/pagePoints.ts";
import {
  blankCharacter,
  blankWeapon,
  characterChecks,
  RETIRED_SECONDARY_STATS,
  reviveHealth,
  SECONDARY_STATS,
  secondaryStatsFor,
  weaponReach,
  withWeaponRanges,
} from "../shared/ruleset.ts";
import {
  armorByRankOn,
  forceDamageOn,
  knockOutRulesOn,
  massAttackWeaponRangeOn,
  nonLethalBlowsOn,
  reviveWithMedicineOn,
  roundOrderOn,
  weaponPropertiesOn,
  type GameDoc,
  type TableAction,
  type TableState,
  type Token,
} from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
const p2: Actor = { uid: "p2", role: "player", displayName: "P2" };

let n = 0;
const die = (kind: DiceKind, fp: number, effectIds?: string[]): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1, ...(effectIds ? { effectIds } : {}) });
const page = (id: string, type: PageType, dice: Dice[], extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost: 0, type, dice, effect: "", ...extra });

function token(id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token {
  return {
    id, name: id, side, x, y: 2, color: "#fff",
    resources: { hp: 40, maxHp: 40, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 },
    ...extra,
  };
}

interface Opts {
  knockOut?: boolean;
  medicine?: boolean;
  nonLethal?: boolean;
  force?: boolean;
  rounds?: boolean;
  endRecovery?: boolean;
  angela?: Page[];
  ratX?: number;
  rat?: Partial<Token>;
  library?: Record<string, EffectDef>;
  angelaPassives?: string[];
  width?: number;
}

/** Angela (player, first, next to the Rat), Roland (player, out of the way) and a Rat (enemy, last). */
function setup(o: Opts = {}) {
  const jab = page("jab", "melee", [die("slash", 3)]);
  const table: TableState = {
    map: { name: "m", width: o.width ?? 20, height: 10 },
    tokens: {
      angela: token("angela", "player", 1, { ownerId: "p2", justice: 200 }),
      roland: token("roland", "player", 8, { ownerId: "p1", justice: 100, resources: { hp: 42, maxHp: 42, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 } }),
      rat: token("rat", "enemy", o.ratX ?? 2, { justice: -100, pages: [page("bite", "melee", [die("pierce", 1)])], ...o.rat }),
    },
    log: [],
  };
  const loadout = (pages: Page[], stats: Record<string, number>, rank: number): Loadout => ({
    pages: Object.fromEntries(pages.map((p) => [p.id, p])),
    deck: pages.flatMap((p) => Array(12 / pages.length).fill(p.id)),
    aux: [],
    stats,
    rank,
  });
  const loadouts: Record<string, Loadout> = {
    // Temperance 2 and Medicine 5, so the two revives roll differently.
    angela: { ...loadout(o.angela ?? [jab], { temperance: 2, medicine: 5, prudence: 1 }, 9), passiveEffects: o.angelaPassives },
    // Its own Page id: the combat keeps Pages by id, so it mustn't replace Angela's Jab.
    roland: loadout([page("punch", "melee", [die("blunt", 3)])], { prudence: 4 }, 8),
  };
  const ctx: EngineContext = {
    loadout: (id) => loadouts[id],
    effectDef: (id) => o.library?.[id],
    knockOutRules: () => !!o.knockOut,
    reviveWithMedicine: () => !!o.medicine,
    nonLethalBlows: () => !!o.nonLethal,
    forceDamage: () => !!o.force,
    roundOrder: () => !!o.rounds,
    endOfCombatRecovery: () => !!o.endRecovery,
  };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["angela", "roland", "rat"] });
  const t = (id: string) => table.tokens[id];
  return { table, act, t, c: () => table.combat!, logged: (s: string) => table.log.some((l) => l.includes(s)) };
}
type S = ReturnType<typeof setup>;

/** Angela aims her Jab (a copy is put in her hand) and slots it on the Rat. */
function jab(s: S, extra: Partial<Extract<TableAction, { type: "slot" }>> = {}, nonLethalAim = false) {
  const deck = s.c().decks.angela;
  if (!deck.hand.some((x) => x.pageId === "jab")) deck.hand.push(...deck.draw.splice(deck.draw.findIndex((x) => x.pageId === "jab"), 1));
  const card = deck.hand.find((x) => x.pageId === "jab")!;
  s.act({ type: "aim", source: "hand", cardId: card.id }, p2);
  if (nonLethalAim) s.act({ type: "aimNonLethal", on: true }, p2);
  s.act({ type: "slot", targets: ["rat"], ...extra }, p2);
}

/** Ends turns until it's Angela's turn again (her slotted Pages resolve as it starts). */
function toAngela(s: S) {
  s.act({ type: "endTurn" }, p2);
  while (s.table.combat && s.c().order[s.c().turn]?.tokenId !== "angela") s.act({ type: "endTurn" });
}

/** Runs an action with every die forced to roll `roll` (1-sided dice still roll 1). */
function rigged<T>(roll: number, fn: () => T): T {
  const m = mock.method(globalThis.crypto, "getRandomValues", (buf: Uint32Array) => ((buf[0] = roll - 1), buf));
  try {
    return fn();
  } finally {
    m.mock.restore();
  }
}

const game = (settings: GameDoc["settings"]): GameDoc => ({ name: "g", gmId: "gm", memberIds: [], members: {}, createdAt: 0, settings });

// ---- Settings ----

test("the 5 December core rules are on in every game, with no Game setting (Ashton, 9 December)", () => {
  const getters = {
    knockOutRules: knockOutRulesOn,
    reviveWithMedicine: reviveWithMedicineOn,
    nonLethalBlows: nonLethalBlowsOn,
    weaponProperties: weaponPropertiesOn,
    massAttackWeaponRange: massAttackWeaponRangeOn,
    armorByRank: armorByRankOn,
    forceDamage: forceDamageOn,
    roundOrder: roundOrderOn,
  };
  for (const [key, on] of Object.entries(getters)) {
    assert.equal(on(undefined), true, key);
    assert.equal(on(game({})), true, key);
    assert.equal(on(game({ [key]: false } as GameDoc["settings"])), true, `${key}: an old saved false doesn't turn it off`);
    assert.ok(!SWITCHES.some((x) => x.key === key), `${key} has no switch`);
    assert.ok(!(key in newGameSettings()), `${key} isn't saved on a new game`);
  }
  // What's left for the GM to choose.
  const combatRules = SWITCHES.filter((s) => s.kind === "rules").map((s) => s.key);
  assert.deepEqual(combatRules.slice(0, 3), ["endOfCombatRecovery", "clearEffectsAfterCombat", "rangedAmmo"]);
  const latest = SETTINGS_PRESETS.find((p) => p.id === "latest")!;
  assert.deepEqual(Object.keys(latest.values).sort(), ["clearEffectsAfterCombat", "endOfCombatRecovery", "rangedAmmo"]);
  // A game already on Latest ruleset still matches it.
  assert.equal(matchingPreset(game({ ...latest.values, knockOutRules: true } as GameDoc["settings"]), "rules")?.id, "latest");
});

// ---- Secondary Stats ----

test("Secondary Stats: Insight and the six the 5 December rulebook names; a new character starts at 0 in each", () => {
  assert.deepEqual(SECONDARY_STATS.map((s) => s.key), ["insight", "thievery", "endurance", "intelligence", "charisma", "medicine", "smithing"]);
  assert.ok(!SECONDARY_STATS.some((s) => s.houseRule), "none is a stand-in any more");
  assert.deepEqual(blankCharacter("p1", "Angela").secondary, Object.fromEntries(SECONDARY_STATS.map((s) => [s.key, 0])));
});

test("Secondary Stats: a saved character's points in Other and Placeholder still count and show, as retired, until moved", () => {
  const c = blankCharacter("p1", "Angela");
  assert.deepEqual(secondaryStatsFor(c.secondary).map((s) => s.key), SECONDARY_STATS.map((s) => s.key), "no retired stats when they hold nothing");
  c.secondary = { insight: 2, other: 3, placeholder: 1 };
  const shown = secondaryStatsFor(c.secondary);
  assert.deepEqual(shown.slice(SECONDARY_STATS.length).map((s) => s.key), ["other", "placeholder"]);
  assert.ok(shown.slice(SECONDARY_STATS.length).every((s) => s.retired));
  assert.deepEqual(RETIRED_SECONDARY_STATS.map((s) => s.key), ["other", "placeholder"]);
  // The 6 points are all still spent, so the sheet stays complete while the player moves them.
  assert.ok(characterChecks(c).find((x) => x.text.startsWith("Secondary Stat Points"))?.ok);
  c.secondary = { insight: 2, other: 0, placeholder: 1, medicine: 3 };
  assert.deepEqual(secondaryStatsFor(c.secondary).slice(SECONDARY_STATS.length).map((s) => s.key), ["placeholder"]);
});

// ---- Revive with Medicine ----

test("reviveHealth: a quarter of max Health, rounded down as before or up with the 5 December rule", () => {
  assert.equal(reviveHealth(42), 10);
  assert.equal(reviveHealth(42, true), 11);
  assert.equal(reviveHealth(40, true), 10);
  assert.equal(reviveHealth(1, true), 1);
  assert.equal(reviveHealth(3), 1, "never 0");
});

test("Revive with Medicine off: the revive is a Temperance roll and Health rounds down, as before", () => {
  const s = setup({ knockOut: true });
  s.act({ type: "setResources", tokenId: "roland", patch: { hp: 0 } });
  rigged(10, () => s.act({ type: "koRecovery", tokenId: "roland" }, p2)); // 10 + Temperance 2 = 12.
  assert.equal(s.t("roland").status?.knockedOut, false);
  assert.equal(s.t("roland").resources.hp, 10);
  assert.ok(s.logged("Temperance"));
});

test("Revive with Medicine: the revive is a Medicine roll, and Health rounds up", () => {
  const s = setup({ knockOut: true, medicine: true });
  s.act({ type: "setResources", tokenId: "roland", patch: { hp: 0 } });
  rigged(6, () => s.act({ type: "koRecovery", tokenId: "roland" }, p2)); // 6 + Temperance 2 = 8 would fail; 6 + Medicine 5 = 11 fails too.
  assert.equal(s.t("roland").status?.knockedOut, true);
  s.act({ type: "endTurn" }, p2);
  s.act({ type: "endTurn" }); // The Rat; Roland is skipped.
  rigged(6, () => s.act({ type: "koRecovery", tokenId: "roland" }, p2)); // 6 + 5 + 1 = 12.
  assert.equal(s.t("roland").status?.knockedOut, false);
  assert.equal(s.t("roland").resources.hp, 11, "42 / 4 = 10.5, rounded up");
  assert.ok(s.logged("Medicine"));
});

// ---- Non-lethal blows ----

test("Non-lethal blows off: an enemy at 0 Health is Knocked Out, as before, and a Non-Lethal Blow is refused", () => {
  const s = setup({ rat: { resources: { hp: 3, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } });
  assert.throws(() => jab(s, { nonLethal: true }), /Non-Lethal Blows are off/);
  s.act({ type: "clearAim" }, p2);
  assert.throws(() => jab(s, {}, true), /Non-Lethal Blows are off/);
  s.act({ type: "clearAim" }, p2);
  jab(s);
  toAngela(s);
  assert.equal(s.t("rat").status?.knockedOut, true);
  assert.equal(s.t("rat").status?.dead, undefined);
  assert.ok(s.logged("rat is Knocked Out!"));
});

test("Non-lethal blows: an enemy brought to 0 Health by an ordinary Page is Dead", () => {
  const s = setup({ nonLethal: true, rat: { resources: { hp: 3, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } });
  jab(s);
  toAngela(s);
  assert.equal(s.t("rat").status?.dead, true);
  assert.ok(s.logged("rat is Dead!"));
});

test("Non-lethal blows: a Non-Lethal Blow rolls with disadvantage and leaves the enemy Unconscious; ending combat doesn't wake them", () => {
  const s = setup({ nonLethal: true, endRecovery: true, rat: { resources: { hp: 3, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } });
  jab(s, {}, true);
  assert.ok(s.logged("angela makes jab a Non-Lethal Blow: every die rolls with disadvantage."));
  assert.equal(s.c().pages["jab~nonlethal"]?.nonLethal, true);
  toAngela(s);
  const rat = s.t("rat");
  assert.equal(rat.status?.unconscious, true);
  assert.equal(rat.status?.knockedOut, true);
  assert.equal(rat.status?.dead, undefined);
  assert.ok(s.logged("rat is knocked Unconscious"));
  assert.equal(rat.resources.hp, 1, "Unconscious characters sit at 1 Health (answer 4A)");
  assert.ok(s.logged("(1 Health)"));
  s.act({ type: "endCombat" });
  assert.equal(rat.status?.unconscious, true, "they stay down until the GM sets their Health");
  assert.equal(rat.resources.hp, 1);
  s.act({ type: "setResources", tokenId: "rat", patch: { sanity: 2 } });
  assert.equal(rat.status?.unconscious, true, "changing something else doesn't wake them");
  assert.equal(rat.status?.knockedOut, true);
  s.act({ type: "setResources", tokenId: "rat", patch: { hp: 5 } });
  assert.equal(rat.status?.unconscious, undefined);
  assert.equal(rat.status?.knockedOut, false);
});

test("Non-lethal blows: players' characters are still Knocked Out, not Dead, at 0 Health", () => {
  const s = setup({ nonLethal: true, knockOut: true, ratX: 9, rat: { pages: [page("bite", "melee", [die("pierce", 50)])] } });
  s.act({ type: "endTurn" }, p2);
  s.act({ type: "endTurn" }, p1);
  const bite = s.c().decks.rat?.hand.find((x) => x.pageId === "bite");
  if (bite) s.act({ type: "aim", source: "hand", cardId: bite.id });
  else s.act({ type: "aim", source: "hand", pageId: "bite" } as TableAction);
  s.act({ type: "slot", targets: ["roland"] });
  s.act({ type: "endTurn" });
  s.act({ type: "endTurn" }, p2);
  s.act({ type: "endTurn" }, p1);
  assert.equal(s.t("roland").status?.knockedOut, true);
  assert.equal(s.t("roland").status?.dead, undefined);
});

// ---- Mass Attacks use the Weapon's range ----

test("Mass Attacks use the Weapon's range: on, a Weapon's Mass Attack reaches as far as the Weapon; off, the default 3", () => {
  const sweep = page("sweep", "massIndividual", [die("slash", 3)]);
  const shot = page("volley", "massSummation", [die("pierce", 3)]);
  const blade: Weapon = { ...blankWeapon(), id: "blade", pages: [sweep] };
  const gun: Weapon = { ...blankWeapon(), id: "gun", category: "ranged", rangedRange: 10, pages: [shot] };
  const c = { weapons: [blade, gun] };
  const off = withWeaponRanges(c, [sweep, shot]);
  assert.equal(off[0].range, undefined);
  assert.equal(off[1].range, undefined);
  const on = withWeaponRanges(c, [sweep, shot], { massAttackWeaponRange: true });
  assert.equal(on[0].range, 1, "a Melee Weapon reaches 1");
  assert.equal(on[1].range, 10, "a Ranged Weapon its Ranged range");
  assert.equal(weaponReach({ ...blankWeapon(), category: "ranged" }), 6, "Ranged default");
  assert.equal(weaponReach({ ...blankWeapon(), meleeRange: 2 }), 2);
});

// ---- Force Damage ----

const shove = (tiles: number): EffectDef => ({ name: "Shove", kind: "die", decay: "none", rules: [{ id: "r", when: "hit", checks: [], actions: [{ kind: "push", target: { who: "them" }, amount: { kind: "number", n: tiles } }] }] });

test("Force Damage off: a push into the map's edge just stops", () => {
  const s = setup({ width: 4, ratX: 3, angela: [page("jab", "melee", [die("slash", 1, ["shove"])])], library: { shove: shove(3) } });
  s.t("angela").x = 2;
  jab(s);
  toAngela(s);
  assert.equal(s.t("rat").resources.hp, 39, "only the hit");
  assert.ok(!s.logged("Force Damage"));
});

test("Force Damage: pushed into the map's edge, 1d8 for each tile left", () => {
  const s = setup({ force: true, width: 5, ratX: 3, angela: [page("jab", "melee", [die("slash", 1, ["shove"])])], library: { shove: shove(3) } });
  s.t("angela").x = 2;
  jab(s);
  rigged(5, () => toAngela(s)); // Each d8 rolls 5.
  assert.equal(s.t("rat").x, 4, "pushed 1 tile, then the edge");
  assert.ok(s.logged("2d8 Force Damage (5 + 5)"));
  assert.equal(s.t("rat").resources.hp, 40 - 1 - 10);
});

test("Force Damage: a wall stops the push and hurts; another character only stops it", () => {
  const s = setup({ force: true, ratX: 3, angela: [page("jab", "melee", [die("slash", 1, ["shove"])])], library: { shove: shove(3) } });
  s.t("angela").x = 2;
  s.table.map.walls = [{ id: "w", x1: 5, y1: 0, x2: 5, y2: 10 }] as never;
  jab(s);
  rigged(3, () => toAngela(s));
  assert.equal(s.t("rat").x, 4, "the wall on x = 5 stops it after 1 tile");
  assert.ok(s.logged("2d8 Force Damage (3 + 3)"));
  const s2 = setup({ force: true, ratX: 3, angela: [page("jab", "melee", [die("slash", 1, ["shove"])])], library: { shove: shove(3) } });
  s2.t("angela").x = 2;
  s2.t("roland").x = 5;
  jab(s2);
  toAngela(s2);
  assert.equal(s2.t("rat").x, 4);
  assert.ok(!s2.logged("Force Damage"), "a character in the way isn't immovable");
});

// ---- Rounds and joining mid-combat ----

const roundTick = (label: string): EffectDef => ({ name: label, kind: "passive", decay: "none", rules: [{ id: "r", when: "roundEnd", checks: [], actions: [{ kind: "damage", target: { who: "me" }, amount: { kind: "number", n: 1 } }] }] });

test("Rounds: end-of-round rules go players first with the setting on, in turn order without it", () => {
  const order = (rounds: boolean) => {
    const s = setup({ rounds, angelaPassives: ["tick"], library: { tick: roundTick("Tick") } });
    // The Rat (last in the turn order) and Angela (first) both lose 1 Health when the round ends.
    s.t("rat").passiveEffects = ["tick"];
    s.c().order.reverse(); // The Rat goes first this time.
    s.act({ type: "endTurn" });
    s.act({ type: "endTurn" }, p1);
    s.act({ type: "endTurn" }, p2);
    return s.table.log.filter((l) => /^ {2}(angela|rat) takes /.test(l)).map((l) => l.trim().split(" ")[0]);
  };
  assert.deepEqual(order(false), ["rat", "angela"]);
  assert.deepEqual(order(true), ["angela", "rat"]);
});

test("Joining mid-combat: with the setting on, a new character waits for the round to end, then rolls Speed and joins", () => {
  const s = setup({ rounds: true });
  s.table.tokens.thug = token("thug", "enemy", 12, { justice: 50 });
  s.act({ type: "addCombatant", tokenId: "thug" });
  assert.ok(!s.c().order.some((x) => x.tokenId === "thug"), "not yet");
  assert.deepEqual(s.c().joining, ["thug"]);
  assert.throws(() => s.act({ type: "addCombatant", tokenId: "thug" }), /already joins when the round ends/);
  s.act({ type: "endTurn" }, p2);
  s.act({ type: "endTurn" }, p1);
  s.act({ type: "endTurn" }); // The round ends.
  assert.ok(s.c().order.some((x) => x.tokenId === "thug"));
  assert.equal(s.c().joining, undefined);
  assert.equal(s.c().round, 2);
  assert.equal(s.c().order[s.c().turn].tokenId, s.c().order[0].tokenId, "the new round starts from the top");
  const s2 = setup();
  s2.table.tokens.thug = token("thug", "enemy", 12, { justice: 50 });
  s2.act({ type: "addCombatant", tokenId: "thug" });
  assert.ok(s2.c().order.some((x) => x.tokenId === "thug"), "without the setting they join right away");
});

// ---- Offensive Type and Page Points ----

test("Offensive Type: with Weapon properties on, attack dice of another Damage Type go in Still to do; Block and Evade are fine", () => {
  const c = blankCharacter("p1", "Angela");
  const w: Weapon = { ...blankWeapon(), id: "w", name: "Blade", property: "small", style: "offensive", pages: [page("cut", "melee", [die("slash", 3), die("block", 2), die("evade", 2)])] };
  c.weapons = [w];
  const check = () => characterChecks(c, { weaponProperties: true }).find((x) => x.text.includes("dice of another Damage Type"));
  assert.equal(check(), undefined, "nothing checked until an Offensive Type is picked");
  w.offensiveType = "slash";
  assert.equal(check(), undefined);
  w.pages.push(page("stab", "melee", [die("pierce", 3)]));
  assert.equal(check()?.ok, false);
  assert.match(check()!.text, /Blade is Slash: stab has dice/);
  assert.equal(characterChecks(c).find((x) => x.text.includes("another Damage Type")), undefined, "only with the setting on");
});

test("Special Page Page Points: (10 − Rank) × 2 + (10 − Weapon Rank) × (Light − 1), never below 0", () => {
  assert.equal(pagePointBudget(9, 9, 1), 2);
  assert.equal(pagePointBudget(9, 9, 3), 4);
  assert.equal(pagePointBudget(5, 5, 3), 20);
  assert.equal(pagePointBudget(9, 5, 0), 0, "2 − 5 would be −3");
  const w: Weapon = { ...blankWeapon(), property: "heavy", rank: 7, pages: [page("slam", "melee", [die("blunt", 3)], { cost: 3 })] };
  const [line] = weaponPagePoints(w, 8);
  assert.equal(line.budget, 4 + 3 * 2);
  assert.equal(line.extra, 3, "Heavy's extra stays on top");
});

test("adding dice costs N(N+5)/2, a die less each on Small and Low Caliber; new dice roll by Rank", () => {
  assert.deepEqual([1, 2, 3].map((k) => addDiceCost(k)), [3, 7, 12]);
  assert.deepEqual([1, 2, 3].map((k) => addDiceCost(k, "small")), [2, 5, 9]);
  assert.deepEqual([1, 2, 3].map((k) => addDiceCost(k, "lowCaliber")), [2, 5, 9]);
  assert.deepEqual(newDieBaseRoll(9), { min: 2, max: 4 });
  assert.deepEqual(newDieBaseRoll(6), { min: 3, max: 6 });
  assert.deepEqual(newDieBaseRoll(1), { min: 5, max: 9 });
});
