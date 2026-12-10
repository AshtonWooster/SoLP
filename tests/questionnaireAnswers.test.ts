// Ashton's answers to the 5 December ruleset questionnaire (9 December): Mass Attack target limits,
// Instant Page ranges, E.G.O. Pages unlocked by the GM, and the retired Secondary Stats moving over.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Dice, DiceKind, Page, PageType } from "../shared/character.ts";
import { cleanPage } from "../shared/effects.ts";
import { applyAction, egoLocked, validTargets, type Actor, type EngineContext } from "../shared/engine.ts";
import { cleanLibraryPage } from "../shared/pageLibrary.ts";
import { migratedSecondary, normalizeNpc, secondaryStatsFor } from "../shared/ruleset.ts";
import type { TableState, Token } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
let n = 0;
const die = (kind: DiceKind, fp: number): Dice => ({ id: `d${n++}`, kind, counter: false, sides: 1, basePower: fp - 1 });
const page = (id: string, type: PageType, dice: Dice[], extra: Partial<Page> = {}): Page => ({ id, name: id, kind: "basic", cost: 0, type, dice, effect: "", ...extra });
const token = (id: string, side: Token["side"], x: number, extra: Partial<Token> = {}): Token => ({
  id, name: id, side, x, y: 2, color: "#fff",
  resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 5, maxLight: 5, sanity: 0, maxSanity: 15 },
  ...extra,
});

/** Roland with one Page (in hand, or as his E.G.O. Page), next to three Rats. */
function setup(p: Page, opts: { ego?: boolean } = {}) {
  const bite = page("bite", "melee", [die("pierce", 1)]);
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: token("roland", "player", 2, { ownerId: "p1", justice: 100 }),
      a: token("a", "enemy", 3, { justice: -100, pages: [bite] }),
      b: token("b", "enemy", 4, { justice: -101, pages: [bite] }),
      c: token("c", "enemy", 5, { justice: -102, pages: [bite] }),
    },
    log: [],
  };
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? { pages: { [p.id]: p }, deck: opts.ego ? [] : Array(12).fill(p.id), aux: [], ...(opts.ego ? { ego: [p.id] } : {}) } : undefined),
  };
  const act = (a: Parameters<typeof applyAction>[1], who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "startCombat", tokenIds: ["roland", "a", "b", "c"] });
  const card = () => {
    const d = table.combat!.decks.roland;
    if (opts.ego) return d.ego![0];
    if (!d.hand.some((x) => x.pageId === p.id)) d.hand.push(...d.draw.splice(0, 1));
    return d.hand.find((x) => x.pageId === p.id)!;
  };
  return { table, act, card };
}

// ---- 6A: Mass Attacks hit any number of targets, unless the Page sets a limit ----

test("a Mass Attack with no limit hits everyone in range", () => {
  const s = setup(page("sweep", "massIndividual", [die("slash", 2)]));
  s.act({ type: "aim", source: "hand", cardId: s.card().id }, p1);
  s.act({ type: "slot", targets: ["a", "b", "c"] }, p1);
  assert.equal(s.table.combat!.slots[0].targets.length, 3);
});

test("a Mass Attack Page's target limit is kept, both when aiming and when slotting", () => {
  const s = setup(page("sweep", "massIndividual", [die("slash", 2)], { maxTargets: 2 }));
  assert.throws(() => (s.act({ type: "aim", source: "hand", cardId: s.card().id }, p1), s.act({ type: "slot", targets: ["a", "b", "c"] }, p1)), /hits at most 2 targets/);
  s.act({ type: "aimTarget", tokenId: "a" }, p1);
  s.act({ type: "aimTarget", tokenId: "b" }, p1);
  assert.throws(() => s.act({ type: "aimTarget", tokenId: "c" }, p1), /hits at most 2 targets/);
  s.act({ type: "slot", targets: ["a", "b"] }, p1);
  assert.equal(s.table.combat!.slots[0].targets.length, 2);
});

test("the target limit is saved on Mass Attack Pages only, from 1 to 20", () => {
  assert.equal(cleanLibraryPage({ name: "Sweep", type: "massSummation", maxTargets: 3 }).maxTargets, 3);
  assert.equal(cleanLibraryPage({ name: "Sweep", type: "massIndividual", maxTargets: 99 }).maxTargets, 20);
  assert.equal(cleanLibraryPage({ name: "Jab", type: "melee", maxTargets: 3 }).maxTargets, undefined);
  assert.equal(cleanLibraryPage({ name: "Sweep", type: "massSummation" }).maxTargets, undefined, "none: as many as are in range");
  assert.equal(cleanPage({ name: "Sweep", type: "massSummation", maxTargets: 2, dice: [] })?.maxTargets, 2);
});

// ---- 7B: Instant Pages with no range target only their user ----

test("an Instant Page with no range can only target its user", () => {
  const s = setup(page("focus", "instant", []));
  const roland = s.table.tokens.roland;
  assert.deepEqual(validTargets(s.table, roland, page("focus", "instant", [])).map((t) => t.id), ["roland"]);
  s.act({ type: "aim", source: "hand", cardId: s.card().id }, p1);
  assert.throws(() => s.act({ type: "slot", targets: ["a"] }, p1), /out of range/);
  s.act({ type: "slot", targets: ["roland"] }, p1);
});

test("an Instant Page with a range reaches that far", () => {
  const s = setup(page("flare", "instant", [die("blunt", 4)], { instantRange: 2 }));
  const roland = s.table.tokens.roland;
  assert.deepEqual(validTargets(s.table, roland, page("flare", "instant", [], { instantRange: 2 })).map((t) => t.id).sort(), ["a", "b", "roland"]);
  s.act({ type: "aim", source: "hand", cardId: s.card().id }, p1);
  s.act({ type: "slot", targets: ["b"] }, p1);
  assert.equal(s.table.tokens.b.resources.hp, 26);
});

test("an Instant Page's range is saved on Instant Pages only", () => {
  assert.equal(cleanLibraryPage({ name: "Flare", type: "instant", instantRange: 4 }).instantRange, 4);
  assert.equal(cleanLibraryPage({ name: "Flare", type: "instant" }).instantRange, undefined);
  assert.equal(cleanLibraryPage({ name: "Jab", type: "melee", instantRange: 4 }).instantRange, undefined);
  assert.equal(cleanPage({ name: "Flare", type: "instant", instantRange: 6, dice: [] })?.instantRange, 6);
});

// ---- 14A: the GM unlocks E.G.O. Pages by hand ----

test("E.G.O. Pages start locked in a new combat; the GM unlocks (and can re-lock) them per character", () => {
  const s = setup(page("ego", "melee", [die("slash", 8)]), { ego: true });
  const c = s.table.combat!;
  assert.equal(c.egoLocked, true);
  assert.equal(egoLocked(c, "roland"), true);
  assert.throws(() => s.act({ type: "aim", source: "ego", cardId: s.card().id }, p1), /locked until the GM unlocks them/);
  assert.throws(() => s.act({ type: "unlockEgo", tokenId: "roland", on: true }, p1), /GM only/);
  assert.equal(s.act({ type: "unlockEgo", tokenId: "roland", on: true }), true);
  assert.equal(egoLocked(c, "roland"), false);
  assert.equal(s.act({ type: "unlockEgo", tokenId: "roland", on: true }), false, "already unlocked: nothing changes");
  s.act({ type: "unlockEgo", tokenId: "roland", on: false });
  assert.equal(egoLocked(c, "roland"), true);
  assert.equal(c.egoUnlocked, undefined);
  s.act({ type: "unlockEgo", tokenId: "roland", on: true });
  s.act({ type: "aim", source: "ego", cardId: s.card().id }, p1);
  s.act({ type: "slot", targets: ["a"] }, p1);
  assert.equal(c.slots.length, 1);
});

test("a combat saved before the lock keeps its E.G.O. Pages open", () => {
  const s = setup(page("ego", "melee", [die("slash", 8)]), { ego: true });
  delete s.table.combat!.egoLocked;
  assert.equal(egoLocked(s.table.combat!, "roland"), false);
  s.act({ type: "aim", source: "ego", cardId: s.card().id }, p1);
});

// ---- 1B: Other moves to Endurance, Placeholder to Intelligence ----

test("the retired Secondary Stats' points move to Endurance and Intelligence", () => {
  assert.deepEqual(migratedSecondary({ insight: 2, other: 3, placeholder: 1, endurance: 1 }), { insight: 2, endurance: 4, intelligence: 1 });
  assert.deepEqual(migratedSecondary({ other: 0 }), {}, "an empty retired stat just goes");
  assert.equal(migratedSecondary({ insight: 2 }), undefined, "nothing to move: nothing to write");
  assert.equal(migratedSecondary(undefined), undefined);
  assert.ok(!secondaryStatsFor({ endurance: 4 }).some((s) => s.key === "other" || s.key === "placeholder"));
});

test("an NPC saved with the retired stats loads with them moved", () => {
  const npc = normalizeNpc({ name: "Rat", secondary: { other: 2, placeholder: 5 } });
  const sec = npc.secondary as Record<string, number>;
  assert.equal(sec.endurance, 2);
  assert.equal(sec.intelligence, 5);
  assert.ok(!("other" in sec) && !("placeholder" in sec));
});
