// The Rules quick reference (shared/rulesRef.ts): the index built from the ruleset, search, keyword
// links, and the "Players can open the rules reference" Game setting. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  buildRulesIndex,
  inlineText,
  linkKeywords,
  parseRulesBlocks,
  parseRulesInline,
  type RulesIndex,
  searchRules,
  actOf,
  sectionById,
  sectionPath,
  slug,
  withEffectKeywords,
} from "../shared/rulesRef.ts";
import { PRESET_EFFECTS } from "../shared/effects.ts";
import { type GameDoc, playersCanOpenRules } from "../shared/types.ts";

const md = readFileSync(new URL("../rules/Rules.md", import.meta.url), "utf8");
const index = buildRulesIndex(md);
const titleOf = (id: string | undefined) => (id ? sectionById(index, id)?.title : undefined);

// ---- The index builds from the ruleset ----

test("the shipped index is the one the ruleset copy builds (run `npm run rules:build` after changing rules/Rules.md)", () => {
  const shipped = JSON.parse(readFileSync(new URL("../src/rules/rules-index.json", import.meta.url), "utf8")) as RulesIndex;
  assert.deepEqual(shipped, JSON.parse(JSON.stringify(index)));
});

test("every Act is a section, in order, and the table of contents and credits are left out", () => {
  const acts = index.sections.filter((s) => s.level === 2).map((s) => s.title);
  assert.deepEqual(acts.slice(0, 3), ["Act 1: Introduction", "Act 2: Characters", "Act 3: Pages"]);
  assert.ok(acts.includes("Act 8: Combat"));
  assert.ok(!index.sections.some((s) => s.title === "Index" || s.title === "Credits"));
  assert.ok(!index.sections.some((s) => s.text.includes("helloing0119")));
});

test("each section knows its Act and the heading it sits under", () => {
  const types = sectionById(index, "panic-types")!;
  assert.equal(types.act, "act-8-combat");
  assert.equal(types.parent, "panic");
  assert.deepEqual(sectionPath(index, "panic-types").map((s) => s.title), ["Act 8: Combat", "Panic", "Panic Types"]);
  assert.equal(sectionById(index, "act-8-combat")!.act, "act-8-combat");
});

test("a section opens with its whole Act, so an Act reads on one page", () => {
  assert.equal(actOf(index, "panic-types")?.id, "act-8-combat");
  assert.equal(actOf(index, "panic")?.id, "act-8-combat");
  assert.equal(actOf(index, "act-8-combat")?.id, "act-8-combat");
  assert.equal(actOf(index, "no-such-section"), undefined);
});

test("ids are GitHub's heading anchors, and repeated headings get a number", () => {
  assert.equal(slug("Act 8: Combat"), "act-8-combat");
  assert.equal(slug("E.G.O. Pages"), "ego-pages");
  assert.equal(slug("Advantage & Disadvantage"), "advantage--disadvantage");
  assert.ok(sectionById(index, "augment-max-costs-table"));
  assert.ok(sectionById(index, "equipment-max-costs-table"));
  // The 5 December rulebook has no repeated headings any more, so check the numbering on its own.
  const twice = buildRulesIndex("## Act 1: Intro\n### Table\nOne\n### Table\nTwo\n");
  assert.ok(sectionById(twice, "table"));
  assert.ok(sectionById(twice, "table-1"));
  const ids = index.sections.map((s) => s.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("the text keeps its formulas, lists and tables", () => {
  const health = sectionById(index, "health")!;
  assert.match(health.text, /64 \+ \(10-Rank\)\*16 \+ Fortitude\*10/);
  const stats = sectionById(index, "primary-stats")!;
  const list = stats.blocks.find((b) => b.t === "list");
  assert.ok(list && list.t === "list");
  assert.equal(inlineText(list.items[0].c), "Fortitude");
  assert.ok(list.items[0].sub.length > 0, "the explanation under Fortitude stays with it");
  const table = sectionById(index, "character-stats-by-rank")!.blocks.find((b) => b.t === "table");
  assert.ok(table && table.t === "table");
  assert.deepEqual(table.head.map(inlineText), ["Rank", "Primary Stats", "Secondary Stats"]);
  assert.equal(table.rows.length, 9);
});

test("images and Markdown links don't come through as links or pictures", () => {
  const json = JSON.stringify(index);
  assert.ok(!json.includes("GarethCircle.png"));
  assert.deepEqual(parseRulesInline("see [**Act 8**](#act-8-combat) now"), [{ t: "text", text: "see " }, { t: "b", c: [{ t: "text", text: "Act 8" }] }, { t: "text", text: " now" }]);
});

test("blocks: quotes, nested lists and a table row missing its last bar", () => {
  const blocks = parseRulesBlocks("> one\n> two\n\n- **A**\n    - x\n    - y\n- B\n\n| h1 | h2 |\n| -- | -- |\n| 1 | 2\n\nplain\ntext");
  assert.equal(blocks[0].t, "quote");
  assert.equal(blocks[0].t === "quote" && blocks[0].c.length, 2);
  assert.ok(blocks[1].t === "list" && blocks[1].items.length === 2 && blocks[1].items[0].sub[0].t === "list");
  assert.ok(blocks[2].t === "table" && blocks[2].rows[0].map(inlineText).join(",") === "1,2");
  assert.ok(blocks[3].t === "p" && inlineText(blocks[3].c) === "plain text");
});

// ---- Search ----

test("search returns the right Act", () => {
  const top = (q: string) => searchRules(index, q)[0];
  assert.equal(top("panic").section.id, "panic");
  assert.equal(top("panic").act?.title, "Act 8: Combat");
  assert.equal(top("story rolls").act?.title, "Act 7: Core Systems");
  assert.equal(top("resistances").act?.title, "Act 4: Equipment");
  assert.equal(top("Health").section.id, "health");
  assert.equal(top("Health").act?.title, "Act 2: Characters");
  assert.equal(top("deckbuilding").section.id, "act-6-deckbuilding");
});

test("search finds words in the text, needs every word, and ignores case and spaces", () => {
  const hits = searchRules(index, "  PARTIAL   cover ");
  assert.equal(hits[0].section.id, "partial-cover");
  assert.ok(searchRules(index, "d6 justice").some((h) => h.section.id === "combat-start"));
  assert.deepEqual(searchRules(index, "panic xylophone"), []);
  assert.deepEqual(searchRules(index, "   "), []);
});

test("search by a keyword alias reaches its section", () => {
  assert.ok(searchRules(index, "knock out").some((h) => h.section.id === "knocked-out"));
});

// ---- Keyword links ----

test("keywords resolve to sections that exist", () => {
  assert.ok(Object.keys(index.keywords).length > 50);
  for (const [k, id] of Object.entries(index.keywords)) assert.ok(sectionById(index, id), `${k} → ${id}`);
  assert.equal(titleOf(index.keywords.Staggered), "Staggered");
  assert.equal(titleOf(index.keywords["Story Roll"]), "Story Rolls");
  assert.equal(titleOf(index.keywords.Despair), "Panic Types");
  assert.equal(titleOf(index.keywords.Fortitude), "Primary Stats");
  assert.equal(titleOf(index.keywords.Clash), "Dice Clashing");
  assert.equal(titleOf(index.keywords.Advantage), "Advantage & Disadvantage");
});

test("character creation's steps and generic words aren't keywords", () => {
  for (const k of ["Determine Starting Rank", "Occupation", "Appearance", "Cost", "Dice", "Small", "Movement"]) assert.equal(index.keywords[k], undefined, k);
});

test("log lines link their keywords, longest first, as written", () => {
  const parts = linkKeywords("Angela is Staggered! Recovers in 2 more Upkeeps. Stagger Resist is 0.", index.keywords);
  const linked = parts.filter((p) => p.to).map((p) => [p.text, titleOf(p.to)]);
  assert.deepEqual(linked, [
    ["Staggered", "Staggered"],
    ["Upkeeps", "Upkeep"],
    ["Stagger Resist", "Stagger Resist"],
  ]);
  assert.equal(parts.map((p) => p.text).join(""), "Angela is Staggered! Recovers in 2 more Upkeeps. Stagger Resist is 0.");
});

test("inflections link: Panics, Panicking, Knocked Out", () => {
  const to = (s: string) => linkKeywords(s, index.keywords).find((p) => p.to);
  assert.equal(to("Roland Panics! d4")?.text, "Panics");
  assert.equal(to("Roland is Panicking")?.text, "Panicking");
  assert.equal(titleOf(to("Roland is Panicking")?.to), "Panic");
  assert.equal(to("Rat is Knocked Out!")?.text, "Knocked Out");
});

test("keywords link only in capitals, as whole words, once each", () => {
  assert.ok(!linkKeywords("we panic and rest", index.keywords).some((p) => p.to));
  assert.ok(!linkKeywords("Lightning", index.keywords).some((p) => p.to));
  const parts = linkKeywords("Gain 1 Light, then 1 Light again", index.keywords);
  assert.equal(parts.filter((p) => p.to).length, 1);
  assert.deepEqual(linkKeywords("", index.keywords), []);
  assert.deepEqual(linkKeywords("Staggered", {}), [{ text: "Staggered" }]);
});

test("the game's status effects link to their card, and win over the ruleset", () => {
  const keys = withEffectKeywords(index.keywords, { ...PRESET_EFFECTS, x: { name: "Effect", kind: "status" }, p: { name: "Thick Skin", kind: "passive" } });
  const parts = linkKeywords("Inflict 3 Burn and 2 Bleed; gain an Effect. Thick Skin.", keys);
  assert.deepEqual(
    parts.filter((p) => p.to).map((p) => [p.text, p.to]),
    [
      ["Burn", "effect:preset:burn"],
      ["Bleed", "effect:preset:bleed"],
      ["Effect", "effect:x"],
    ],
  );
});

// ---- Game setting ----

test("players can always open the rules reference (no longer a setting)", () => {
  assert.equal(playersCanOpenRules(undefined), true);
  assert.equal(playersCanOpenRules({ settings: {} } as GameDoc), true);
  // A game saved while it was a Game setting reads the same, whichever way it was set.
  assert.equal(playersCanOpenRules({ settings: { playersOpenRules: false } } as unknown as GameDoc), true);
  assert.equal(playersCanOpenRules({ settings: { playersOpenRules: true } } as unknown as GameDoc), true);
});
