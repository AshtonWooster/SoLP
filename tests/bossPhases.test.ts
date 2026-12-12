// Boss phases (shared/bossPhases.ts): a GM character's phases start one after another, each once,
// when their condition is met, and change its deck, Passives, Health, Stagger and statuses. Run with
// `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../shared/character.ts";
import { cleanPhases, phaseWhenText, type BossPhase } from "../shared/bossPhases.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import type { EffectDef } from "../shared/effects.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const page = (id: string): Page => ({ id, name: id, kind: "basic", cost: 0, type: "melee", dice: [{ id: id + "d", kind: "slash", counter: false, sides: 4, basePower: 0 }], effect: "" });
const enraged: EffectDef = { name: "Enraged", kind: "status", decay: "none", rules: [] };
const library: Record<string, EffectDef> = { enraged, thorns: { name: "Thorns", kind: "passive", decay: "none", cost: 1, rules: [] }, calm: { name: "Calm", kind: "passive", decay: "none", cost: 1, rules: [] } };

function setup(phases: BossPhase[], extra: Partial<Token> = {}) {
  const res = { hp: 100, maxHp: 100, stagger: 40, maxStagger: 40, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
  const table: TableState = {
    map: { name: "m", width: 12, height: 8 },
    tokens: {
      boss: { id: "boss", name: "Boss", side: "enemy", x: 5, y: 2, color: "#f00", resources: { ...res }, pages: [page("claw"), page("roar")], deck: [{ pageId: "claw", copies: 12 }], passiveEffects: ["calm"], phases: cleanPhases(phases), ...extra },
      imp: { id: "imp", name: "Imp", side: "enemy", x: 7, y: 2, color: "#f00", resources: { ...res, hp: 10, maxHp: 10 } },
      hero: { id: "hero", name: "Hero", side: "ally", x: 2, y: 2, color: "#00f", resources: { ...res } },
    },
    log: [],
  };
  const ctx: EngineContext = { loadout: () => undefined, effectDef: (id) => library[id] };
  const act = (a: TableAction) => applyAction(table, a, gm, ctx);
  const hp = (id: string, n: number) => act({ type: "setResources", tokenId: id, patch: { hp: n } });
  return { table, act, hp, boss: () => table.tokens.boss };
}

test("a phase starts once when Health drops to its threshold, and changes the boss", () => {
  const s = setup([
    { id: "p2", name: "Enraged", when: { kind: "hp", pct: 50 }, deck: [{ pageId: "roar", copies: 12 }], addPassives: ["thorns"], removePassives: ["calm"], recoverStagger: true, statuses: [{ defId: "enraged", count: 2 }], line: "You'll pay for that!" },
  ]);
  s.act({ type: "startCombat", tokenIds: ["boss", "hero"] });
  s.boss().resources.stagger = 5;
  s.hp("boss", 60);
  assert.equal(s.boss().phase, undefined, "not yet");
  s.hp("boss", 50);
  const b = s.boss();
  assert.equal(b.phase, 1);
  assert.deepEqual(b.deck, [{ pageId: "roar", copies: 12 }]);
  assert.deepEqual(b.passiveEffects, ["thorns"]);
  assert.equal(b.resources.stagger, 40);
  assert.equal(b.effects?.find((e) => e.defId === "enraged")?.count, 2);
  // Its hand and draw pile are the new deck now.
  const deck = s.table.combat!.decks.boss;
  assert.ok([...deck.hand, ...deck.draw].every((c) => c.pageId === "roar"));
  assert.ok(s.table.log.includes("⚔ Boss enters Enraged!"));
  assert.ok(s.table.log.includes('Boss: "You\'ll pay for that!"'));
  // Only once.
  const lines = s.table.log.length;
  s.hp("boss", 40);
  assert.equal(s.boss().phase, 1);
  assert.equal(s.table.log.filter((l) => l.includes("enters Enraged")).length, 1);
  assert.ok(s.table.log.length >= lines);
});

test("phases go in order; a big hit past two thresholds starts both", () => {
  const s = setup([
    { id: "a", name: "Two", when: { kind: "hp", pct: 75 } },
    { id: "b", name: "Three", when: { kind: "hp", pct: 25 }, healPct: 10 },
  ]);
  s.hp("boss", 20);
  assert.equal(s.boss().phase, 2);
  assert.equal(s.boss().resources.hp, 30, "healed 10 %");
  assert.ok(s.table.log.indexOf("⚔ Boss enters Two!") < s.table.log.indexOf("⚔ Boss enters Three!"));
});

test("round, ally-down and GM-pressed phases", () => {
  const r = setup([{ id: "a", name: "Night", when: { kind: "round", n: 2 } }]);
  r.act({ type: "startCombat", tokenIds: ["boss", "hero"] });
  assert.equal(r.boss().phase, undefined);
  r.table.combat!.round = 2;
  r.hp("hero", 99);
  assert.equal(r.boss().phase, 1);

  const a = setup([{ id: "a", name: "Grief", when: { kind: "allyDown" } }]);
  a.hp("imp", 0);
  assert.equal(a.boss().phase, 1);

  const m = setup([{ id: "a", name: "Final", when: { kind: "manual" } }]);
  m.hp("boss", 1);
  assert.equal(m.boss().phase, undefined, "manual phases wait for the GM");
  m.act({ type: "bossPhase", tokenId: "boss" });
  assert.equal(m.boss().phase, 1);
  assert.throws(() => m.act({ type: "bossPhase", tokenId: "boss" }), /no phase left/);
});

test("a downed boss doesn't change phase, and a boss without phases plays as before", () => {
  const s = setup([{ id: "a", name: "Two", when: { kind: "hp", pct: 50 } }]);
  s.hp("boss", 0);
  assert.equal(s.boss().phase, undefined);
  const plain = setup([]);
  assert.equal(plain.boss().phases, undefined);
  plain.hp("boss", 10);
  assert.equal(plain.boss().phase, undefined);
});

test("players never see a boss's phases", () => {
  const s = setup([{ id: "a", name: "Secret form", when: { kind: "hp", pct: 50 } }]);
  s.hp("boss", 10);
  const view = tableForPlayers(s.table, { viewer: "p1" });
  assert.equal(view.tokens.boss.phases, undefined);
  assert.equal(view.tokens.boss.phase, undefined);
});

test("phases are cleaned when saved", () => {
  const p = cleanPhases([{ name: "x".repeat(80), when: { kind: "hp", pct: 500 }, healPct: 300, statuses: [{ defId: "enraged", count: 0 }, { nope: 1 }], line: " hi  there " }, 1, 2, 3, 4])!;
  assert.equal(p.length, 4);
  assert.equal(p[0].name.length, 40);
  assert.deepEqual(p[0].when, { kind: "hp", pct: 99 });
  assert.equal(p[0].healPct, 100);
  assert.deepEqual(p[0].statuses, [{ defId: "enraged", count: 1 }]);
  assert.equal(p[0].line, "hi there");
  assert.equal(cleanPhases([]), undefined);
  assert.equal(phaseWhenText({ kind: "round", n: 3 }), "From round 3");
});
