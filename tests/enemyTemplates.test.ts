// Enemy templates by Rank. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { armorFitsRank } from "../shared/armorRank.ts";
import { ARCHETYPES, enemyFromTemplate, rankDie, splitPoints } from "../shared/enemyTemplates.ts";
import { DECK_SIZE, deckSize, normalizeNpc, npcPages, rankTable, RANKS } from "../shared/ruleset.ts";

test("points split into whole numbers that add up", () => {
  assert.deepEqual(splitPoints(4, { a: 0.5, b: 0.25, c: 0.25 }), { a: 2, b: 1, c: 1 });
  const s = splitPoints(7, { a: 1, b: 1, c: 1 });
  assert.equal(s.a + s.b + s.c, 7);
});

test("every Rank and archetype makes a full character within the Rank's budgets", () => {
  for (const rank of RANKS) {
    for (const a of ARCHETYPES) {
      const t = enemyFromTemplate(rank, a.key);
      const table = rankTable(rank);
      assert.equal(t.rank, rank);
      assert.equal(Object.values(t.primary).reduce((x, y) => x + y, 0), table.primaryPoints, `${a.key} ${rank} primary`);
      assert.equal(Object.values(t.secondary).reduce((x, y) => x + y, 0), table.secondaryPoints, `${a.key} ${rank} secondary`);
      // Armor follows Act 4's table for its Rank.
      assert.deepEqual(armorFitsRank(t.armor!, rank), { hp: true, stagger: true });
      // The deck is exactly full, from Pages it has, with Special Pages once.
      assert.equal(deckSize(t.deck), DECK_SIZE);
      const pages = new Map(npcPages(t).map((s) => [s.page.id, s.page]));
      for (const e of t.deck) {
        assert.ok(pages.has(e.pageId));
        if (pages.get(e.pageId)!.kind === "special") assert.equal(e.copies, 1);
      }
      // It survives a save and load unchanged.
      assert.deepEqual(normalizeNpc(JSON.parse(JSON.stringify(t))).deck, t.deck);
      assert.match(t.notes, /house-rule/);
    }
  }
});

test("dice grow with Rank: d4+2 at Rank 9, d12 at Rank 1", () => {
  assert.deepEqual(rankDie(9), { sides: 4, basePower: 2 });
  assert.deepEqual(rankDie(1), { sides: 12, basePower: 4 });
  for (const r of RANKS.slice(1)) assert.ok(rankDie(r).sides >= rankDie(r + 1).sides && rankDie(r).basePower >= rankDie(r + 1).basePower);
  assert.ok(rankDie(9, true).sides > rankDie(9).sides);
});

test("archetypes lean their Stats their own way", () => {
  const brute = enemyFromTemplate(5, "brute");
  const duelist = enemyFromTemplate(5, "duelist");
  assert.ok(brute.primary.fortitude > duelist.primary.fortitude);
  assert.ok(duelist.primary.justice > brute.primary.justice);
  assert.equal(enemyFromTemplate(5, "marksman").weapons[0].category, "ranged");
  assert.equal(enemyFromTemplate(4, "tank", "  Gate Warden ").name, "Gate Warden");
  assert.equal(enemyFromTemplate(99, "brute").rank, 9);
});
