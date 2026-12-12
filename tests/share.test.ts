// Sharing a character (shared/shareCard.ts) and deck codes (shared/deckCode.ts). Run with
// `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Character, Page, Weapon } from "../shared/character.ts";
import { DECK_CODE_PREFIX, decodeDeck, deckCodeSummary, encodeDeck, withDeckCode } from "../shared/deckCode.ts";
import { DEFAULT_STAT_FORMULAS } from "../shared/formulas.ts";
import { blankCharacter } from "../shared/ruleset.ts";
import { SHARE_PAGES, shareCardModel } from "../shared/shareCard.ts";

const page = (id: string, name: string): Page => ({ id, name, kind: "basic", cost: 1, type: "melee", dice: [{ id: id + "d", kind: "slash", counter: false, sides: 6, basePower: 2 }], effect: "" });

function hero(): Character {
  const c = blankCharacter("u1", "Yuri");
  const rapier = { id: "w1", name: "Thorn Rapier", description: "", hands: 1, pages: [page("p1", "Lunge"), page("p2", "Parry")] } as unknown as Weapon;
  c.weapons = [rapier];
  c.deck = [
    { pageId: "p1", copies: 5 },
    { pageId: "p2", copies: 4 },
    { pageId: "gone", copies: 3 },
  ];
  return c;
}

test("a deck code reads back as the same Weapons and Combat Deck", () => {
  const code = encodeDeck(hero());
  assert.ok(code.startsWith(DECK_CODE_PREFIX));
  assert.ok(code.length < 2000, `short enough to paste (${code.length})`);
  const read = decodeDeck(`  ${code}\n`);
  assert.equal(read.from, "Yuri");
  assert.equal(read.weapons[0].name, "Thorn Rapier");
  assert.deepEqual(read.weapons[0].pages.map((p) => p.name), ["Lunge", "Parry"]);
  // A Page that isn't on the Weapons is left out.
  assert.deepEqual(read.deck, [
    { pageId: "p1", copies: 5 },
    { pageId: "p2", copies: 4 },
  ]);
  assert.equal(deckCodeSummary(read), "Thorn Rapier · 9 Pages in the Combat Deck");
});

test("using a deck code swaps only Weapons and the Combat Deck", () => {
  const mine = blankCharacter("u2", "Mei");
  mine.details.occupation = "Fixer";
  const next = withDeckCode(mine, decodeDeck(encodeDeck(hero())));
  assert.equal(next.weapons[0].name, "Thorn Rapier");
  assert.equal(next.deck.length, 2);
  assert.equal(next.name, "Mei");
  assert.equal(next.details.occupation, "Fixer");
  assert.deepEqual(next.armor, mine.armor);
});

test("bad deck codes give a plain reason", () => {
  assert.throws(() => decodeDeck("hello"), /start with SOLP1-/);
  assert.throws(() => decodeDeck(DECK_CODE_PREFIX + "abc"), /cut off/);
  const code = encodeDeck(hero());
  assert.throws(() => decodeDeck(code.slice(0, code.length - 10)), /cut off/);
  assert.throws(() => decodeDeck(encodeDeck({ name: "x", weapons: [], deck: [] })), /no Weapons/);
  assert.throws(() => decodeDeck(DECK_CODE_PREFIX + "A".repeat(50_000)), /too long/);
});

test("the share picture shows the License, Resources, Stats and Pages", () => {
  const m = shareCardModel(hero(), DEFAULT_STAT_FORMULAS, { gameName: "Thorns" });
  assert.equal(m.name, "Yuri");
  assert.match(m.title, /^Fixer License · Rank \d+$/);
  assert.deepEqual(m.resources.map((r) => r.key), ["hp", "stagger", "sanity", "light"]);
  assert.ok(m.stats.length > 0);
  assert.deepEqual(m.pages.map((p) => [p.name, p.copies]), [
    ["Lunge", 5],
    ["Parry", 4],
  ]);
  assert.deepEqual(m.pages[0].dice, [{ kind: "slash", range: "3-8" }]);
  assert.match(m.footer, /Thorns/);
});

test("players can leave their Stats or deck off the picture", () => {
  const m = shareCardModel(hero(), DEFAULT_STAT_FORMULAS, { hideStats: true, hideDeck: true });
  assert.deepEqual(m.resources, []);
  assert.deepEqual(m.stats, []);
  assert.deepEqual(m.pages, []);
  assert.equal(m.morePages, 0);
});

test("a big deck shows the first Pages and counts the rest", () => {
  const c = hero();
  const many = Array.from({ length: SHARE_PAGES + 3 }, (_, i) => page(`q${i}`, `Page ${i}`));
  c.weapons[0].pages = many;
  c.deck = many.map((p) => ({ pageId: p.id, copies: 1 }));
  const m = shareCardModel(c, DEFAULT_STAT_FORMULAS);
  assert.equal(m.pages.length, SHARE_PAGES);
  assert.equal(m.morePages, 3);
});

test("a starting kit carries the build, not the player's name, story, Rank or inventory", async () => {
  const { applyKit, kitFromCharacter, kitSummary } = await import("../shared/kits.ts");
  const gm = hero();
  gm.primary.fortitude = 3;
  (gm.weapons[0] as Weapon & { broken?: boolean }).broken = true;
  gm.details.occupation = "Ex-Syndicate";
  gm.inventory.items = [{ id: "rope", qty: 1 } as never];
  const kit = kitFromCharacter(gm, "  Blade  ", "Quick blade", 5);
  assert.equal(kit.name, "Blade");
  assert.equal(kit.createdAt, 5);
  assert.equal("broken" in kit.build.weapons[0], false);
  assert.equal("details" in kit.build, false);
  assert.equal(kitSummary(kit), "Thorn Rapier · 12 Pages");
  const mine = blankCharacter("u2", "Mei");
  mine.rank = 7;
  const next = applyKit(mine, kit);
  assert.equal(next.name, "Mei");
  assert.equal(next.rank, 7);
  assert.equal(next.primary.fortitude, 3);
  assert.equal(next.weapons[0].name, "Thorn Rapier");
  assert.deepEqual(next.inventory, mine.inventory);
  // A copy, not shared with the kit.
  next.weapons[0].name = "Changed";
  assert.equal(kit.build.weapons[0].name, "Thorn Rapier");
});

test("the Rank Up card lists what changed and what's left to spend", async () => {
  const { rankUpGains, rankUpToShow, rankUpTodo } = await import("../shared/rankUp.ts");
  const c = blankCharacter("u1", "Yuri");
  c.rank = 8;
  const gains = rankUpGains(c, 9, DEFAULT_STAT_FORMULAS);
  const by = Object.fromEntries(gains.map((g) => [g.label, [g.from, g.to]]));
  assert.deepEqual(by["Primary Stat points"], [4, 6]);
  assert.deepEqual(by["Secondary Stat points"], [6, 9]);
  assert.deepEqual(by["Proficiencies"], [4, 6]);
  assert.ok(gains.every((g) => g.from !== g.to));
  assert.deepEqual(rankUpGains(c, 8, DEFAULT_STAT_FORMULAS), []);
  const todo = rankUpTodo(c);
  assert.deepEqual(todo.map((x) => x.key), ["primary", "secondary", "proficiencies"]);
  assert.equal(todo.find((x) => x.key === "proficiencies")!.count, 6);
  // Shown only for a real Rank Up this device saw happen.
  assert.deepEqual(rankUpToShow(undefined, 8), { show: false });
  assert.deepEqual(rankUpToShow(8, 8), { show: false });
  assert.deepEqual(rankUpToShow(7, 8), { show: false });
  assert.deepEqual(rankUpToShow(9, 7), { show: true, from: 9 });
});
