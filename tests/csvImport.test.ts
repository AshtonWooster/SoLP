// Bulk import from a spreadsheet, and the Page library's checks. Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { csvTemplate, mapHeader, parseCsv, parseDice, readCsv } from "../shared/csvImport.ts";
import { cleanLibraryPage, diceSummary, filterPages, pageFromLibrary, pageToLibrary } from "../shared/pageLibrary.ts";
import { deckSize } from "../shared/ruleset.ts";

test("CSV: quotes, commas, line breaks and pasted tab-separated rows", () => {
  assert.deepEqual(parseCsv('a,b,c\n1,"two, too","say ""hi"""\n\n"multi\nline",x,'), [
    ["a", "b", "c"],
    ["1", "two, too", 'say "hi"'],
    ["multi\nline", "x", ""],
  ]);
  assert.deepEqual(parseCsv("Name\tCost\nJab\t1\r\n"), [["Name", "Cost"], ["Jab", "1"]]);
  assert.deepEqual(parseCsv("﻿Name;Cost\nJab;1"), [["Name", "Cost"], ["Jab", "1"]]);
});

test("columns are matched by name in any order and case; others are listed", () => {
  const { fields, unused } = mapHeader("pages", ["Light Cost", "NAME", "Dice", "Flavour"]);
  assert.deepEqual(fields, { cost: 0, name: 1, dice: 2 });
  assert.deepEqual(unused, ["Flavour"]);
});

test("dice are read the way people write them", () => {
  const d = parseDice("Slash 1d6+2; block d4; 2 Pierce d8-1 | counter evade d6");
  assert.deepEqual(
    d.map((x) => [x.kind, x.sides, x.basePower, x.counter]),
    [["slash", 6, 2, false], ["block", 4, 0, false], ["pierce", 8, -1, false], ["pierce", 8, -1, false], ["evade", 6, 0, true]],
  );
  assert.equal(parseDice("Pierce 3d8+2").length, 3);
  assert.equal(parseDice("").length, 0);
  assert.throws(() => parseDice("fire d6"), /Couldn't read the dice "fire d6"/);
});

test("the Pages template imports cleanly", () => {
  const r = readCsv("pages", csvTemplate("pages"));
  assert.equal(r.error, undefined);
  assert.equal(r.rows.length, 2);
  const [swing, rain] = r.rows.map((x) => x.value!);
  assert.equal(swing.name, "Upward Swing");
  assert.equal(swing.cost, 1);
  assert.equal(diceSummary(swing), "Slash d6+2, Block d4+1");
  assert.equal(rain.type, "massSummation");
  assert.equal(rain.kind, "special");
});

test("a bad row says what's wrong; the good rows still import", () => {
  const r = readCsv("pages", "Name,Type,Dice\nJab,Melee,Blunt d4\n,Melee,\nZap,Laser,Pierce d4\nBad,Melee,Psychic d4");
  assert.equal(r.rows[0].value?.name, "Jab");
  assert.match(r.rows[1].problem!, /no name/);
  assert.equal(r.rows[1].line, 3);
  assert.match(r.rows[2].problem!, /isn't a Page type/);
  assert.match(r.rows[3].problem!, /Couldn't read the dice/);
});

test("the items template imports Items, Tools and Ammo", () => {
  const r = readCsv("items", csvTemplate("items"));
  const [bandage, knife, rounds] = r.rows.map((x) => x.value!);
  assert.deepEqual([bandage.kind, bandage.stacking, bandage.maxStack, bandage.usable, bandage.consumable, bandage.maxUses], ["item", true, 5, true, true, 1]);
  assert.equal(knife.kind, "tool");
  assert.equal(knife.page!.dice[0].kind, "pierce");
  assert.equal(rounds.ammo, true);
});

test("enemies: from a template, or by hand with Pages from the Page library", () => {
  const library = new Map([
    ["upward swing", cleanLibraryPage({ id: "swing", name: "Upward Swing", dice: [{ kind: "slash", sides: 6 }] })],
    ["rain of shots", cleanLibraryPage({ id: "rain", name: "Rain of Shots", kind: "special" })],
  ]);
  const r = readCsv("enemies", csvTemplate("enemies"), library);
  const [thug, warden] = r.rows.map((x) => x.value!);
  assert.equal(thug.rank, 9);
  assert.equal(deckSize(thug.deck), 12);
  assert.match(thug.notes, /^Hangs around the Backstreets\./);
  assert.equal(warden.rank, 6);
  assert.equal(warden.primary.fortitude, 4);
  assert.equal(warden.overrides.maxHp, 60);
  assert.deepEqual(warden.overrides.resistances, { slash: 1, pierce: 0.5, blunt: 1.5 });
  assert.deepEqual(warden.pages.map((p) => p.name), ["Upward Swing", "Rain of Shots"]);
  assert.deepEqual(warden.deck.map((e) => e.copies), [4, 1]);
  // A copy gets new ids.
  assert.notEqual(warden.pages[0].id, "swing");
  const bad = readCsv("enemies", "Name,Rank,Pages,Template\nA,11,,\nB,5,Missing Page,\nC,5,,Wizard", library);
  assert.match(bad.rows[0].problem!, /isn't a Rank/);
  assert.match(bad.rows[1].problem!, /no Page called "Missing Page"/);
  assert.match(bad.rows[2].problem!, /isn't a template/);
});

test("a sheet without names, or too long, is refused whole", () => {
  assert.match(readCsv("items", "Kind,Description\nItem,x").error!, /Name/);
  assert.match(readCsv("items", "Name\n" + "x\n".repeat(501)).error!, /up to 500/);
  assert.match(readCsv("items", "").error!, /empty/);
});

test("library Pages are cleaned, copied with new ids, and filtered", () => {
  const p = cleanLibraryPage({ id: "a1", name: "x".repeat(200), cost: 400, type: "nope", dice: Array(20).fill({ kind: "zap", sides: 0 }), image: "javascript:1", junk: 1 } as never);
  assert.equal(p.name.length, 120);
  assert.equal(p.cost, 99);
  assert.equal(p.type, "melee");
  assert.equal(p.dice.length, 8);
  assert.equal(p.dice[0].kind, "slash");
  assert.equal(p.dice[0].sides, 1);
  assert.equal(p.image, undefined);
  assert.ok(!("junk" in p));
  const copy = pageFromLibrary(p);
  assert.notEqual(copy.id, p.id);
  assert.ok(!("updatedAt" in copy));
  const back = pageToLibrary({ ...copy, range: 3, noAmmo: true });
  assert.ok(!("range" in back) && !("noAmmo" in back));
  const pages = [cleanLibraryPage({ name: "Bravo", effect: "burn" }), cleanLibraryPage({ name: "Alpha", image: "https://x/a.png" })];
  assert.deepEqual(filterPages(pages, "").map((x) => x.name), ["Alpha", "Bravo"]);
  assert.deepEqual(filterPages(pages, "", true).map((x) => x.name), ["Bravo"]);
  assert.deepEqual(filterPages(pages, "BURN").map((x) => x.name), ["Bravo"]);
});
