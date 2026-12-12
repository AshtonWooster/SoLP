// Proficiency paths, Rank gates and ranks I–III (shared/proficiencies.ts). Ranks are a Game setting,
// off by default; paths and "opens at Rank" are written on each Proficiency. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext, type Loadout } from "../shared/engine.ts";
import { cleanEffect, type EffectDef } from "../shared/effects.ts";
import { matchingPreset, newGameSettings, SETTINGS_PRESETS, switchOn, SWITCHES } from "../shared/gameSettings.ts";
import { characterLoadout } from "../shared/plannerData.ts";
import { canPick, canRankUp, picksUsed, proficiencyPaths, proficiencyRanksOn, rankOf, unmetRequirements } from "../shared/proficiencies.ts";
import { blankCharacter, characterChecks } from "../shared/ruleset.ts";
import type { GameDoc, TableState, Token } from "../shared/types.ts";

const game = (settings: Record<string, unknown> = {}) => ({ settings }) as unknown as GameDoc;
const prof = (extra: Partial<EffectDef> = {}): EffectDef => ({ name: "Bladework", kind: "proficiency", decay: "none", rules: [], ...extra });

test("Proficiency ranks is a Game setting, off by default and in no preset", () => {
  const s = SWITCHES.find((x) => x.key === "proficiencyRanks")!;
  assert.equal(s.defaultOn, false);
  assert.equal(s.kind, "rules");
  assert.equal(switchOn(game(), "proficiencyRanks"), false);
  assert.equal(newGameSettings().proficiencyRanks, false);
  for (const p of SETTINGS_PRESETS) assert.equal("proficiencyRanks" in p.values, false, p.id);
  assert.equal(proficiencyRanksOn(undefined), false);
  assert.equal(proficiencyRanksOn(game()), false);
  assert.equal(proficiencyRanksOn(game({ proficiencyRanks: true })), true);
  assert.equal(matchingPreset(game({ proficiencyRanks: true }), "rules")?.id, matchingPreset(game(), "rules")?.id);
});

test("path, opens-at-Rank and highest rank are saved on Proficiencies only, and older ones stay the same", () => {
  const p = prof({ path: "Blade", minRank: 7, maxRank: 3 });
  assert.deepEqual(cleanEffect(p), p);
  assert.deepEqual(cleanEffect(prof()), prof());
  const odd = cleanEffect(prof({ path: "  Blade   arts ", minRank: 9, maxRank: 1 }));
  assert.equal(odd.path, "Blade arts");
  assert.equal(odd.minRank, undefined, "Rank 9 is where everyone starts");
  assert.equal(odd.maxRank, undefined, "Rank I is every Proficiency");
  assert.equal(cleanEffect(prof({ maxRank: 7 })).maxRank, 3);
  const passive = cleanEffect({ ...p, kind: "passive", cost: 1 });
  assert.equal(passive.path, undefined);
  assert.equal(passive.maxRank, undefined);
  assert.deepEqual(proficiencyPaths({ a: p, b: prof({ path: "Medicine" }), c: prof({ path: "Blade" }), d: prof() }), ["Blade", "Medicine"]);
});

test("a Proficiency that opens at a Rank can't be picked before then", () => {
  const library = { gate: prof({ minRank: 7 }) };
  const c = blankCharacter("u", "Ann");
  c.rank = 9;
  assert.deepEqual(unmetRequirements(c, library.gate, [], library), ["Opens at Rank 7"]);
  assert.equal(canPick(c, "gate", library).ok, false);
  c.rank = 7;
  assert.equal(canPick(c, "gate", library).ok, true);
});

test("with ranks on, each rank uses a pick, up to the Proficiency's highest", () => {
  const library = { blade: prof({ maxRank: 2 }), plain: prof({ name: "Plain" }) };
  const c = blankCharacter("u", "Ann");
  c.rank = 9;
  c.proficiencies = [{ id: "p1", name: "Bladework", description: "", effectId: "blade" }];
  assert.deepEqual(canRankUp(c, "blade", library, 2), { ok: true });
  c.proficiencies[0].rank = 2;
  assert.equal(picksUsed(c, true), 2);
  assert.equal(picksUsed(c, false), 1, "with ranks off, a saved rank costs nothing extra");
  assert.equal(canRankUp(c, "blade", library, 4).ok, false, "Rank II is its highest");
  assert.equal(canPick(c, "plain", library, 2, true).ok, false, "both picks are used");
  assert.equal(canPick(c, "plain", library, 2, false).ok, true);
  assert.equal(rankOf(c.proficiencies[0], library.blade, true), 2);
  assert.equal(rankOf(c.proficiencies[0], library.blade, false), 1);
  assert.equal(rankOf({ ...c.proficiencies[0], rank: 3 }, library.blade, true), 2, "never past its highest");
  const checks = (on: boolean) => characterChecks(c, { proficiencyRanks: on }).find((x) => x.step === "Proficiencies")!.text;
  assert.equal(checks(true), "Proficiencies: 2 of 4 chosen");
  assert.equal(checks(false), "Proficiencies: 1 of 4 chosen");
  // Combat gets the rank only with the setting on.
  assert.deepEqual(characterLoadout(c, library, { proficiencyRanks: true }).ranks, { blade: 2 });
  assert.equal(characterLoadout(c, library).ranks, undefined);
});

test("a ranked Proficiency's rules count its rank as stacks", () => {
  const blade = prof({ maxRank: 3, rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "extraDamage", amount: { kind: "perStack", n: 2 } }] }] });
  const run = (ranks?: Record<string, number>) => {
    const slash: Page = { id: "slash", name: "Slash", kind: "basic", cost: 0, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 1, basePower: 4 }], effect: "" };
    const res = (): Token["resources"] => ({ hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 });
    const table: TableState = {
      map: { name: "m", width: 16, height: 10 },
      tokens: {
        ann: { id: "ann", name: "Ann", side: "player", x: 2, y: 2, color: "#fff", resources: res(), ownerId: "p1", justice: 100 },
        rat: { id: "rat", name: "Rat", side: "enemy", x: 3, y: 2, color: "#fff", resources: res(), justice: -100, pages: [{ ...slash, id: "bite" }] },
      },
      log: [],
    };
    const loadout: Loadout = { pages: { slash }, deck: Array(12).fill("slash"), aux: [], passiveEffects: ["blade"], stats: { justice: 4 }, ...(ranks ? { ranks } : {}) };
    const ctx: EngineContext = { loadout: (id) => (id === "ann" ? loadout : undefined), effectDef: (id) => (id === "blade" ? blade : undefined) };
    const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
    const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
    applyAction(table, { type: "startCombat", tokenIds: ["ann", "rat"] }, gm, ctx);
    applyAction(table, { type: "aim", source: "hand", cardId: table.combat!.decks.ann.hand[0].id }, p1, ctx);
    applyAction(table, { type: "slot", targets: ["rat"] }, p1, ctx);
    applyAction(table, { type: "endTurn" }, p1, ctx);
    applyAction(table, { type: "endTurn" }, gm, ctx);
    return 30 - table.tokens.rat.resources.hp;
  };
  assert.equal(run(), 5 + 2, "Rank I: 2 per stack, 1 stack");
  assert.equal(run({ blade: 3 }), 5 + 6, "Rank III: 3 stacks");
});
