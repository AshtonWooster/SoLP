// Finding things in the Campaign library: shelves, places, filters, tags and Quick find's search
// language (shared/libraryBrowse.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { LibraryEntry } from "../shared/library.ts";
import {
  ageLabel,
  allTags,
  cleanTags,
  entriesAt,
  findAssets,
  findEntries,
  folderCount,
  inboundCounts,
  matchContext,
  parseFind,
  placeKey,
  placeOf,
  recentEntries,
  shelfCounts,
  snippet,
  sortEntries,
} from "../shared/libraryBrowse.ts";
import { assetHref, assetRows } from "../shared/libraryAssets.ts";
import { DEFAULT_PREFS, prefsOf } from "../shared/prefs.ts";

let t = 1000;
const e = (kind: LibraryEntry["kind"], name: string, more: Partial<LibraryEntry> = {}): LibraryEntry => ({ kind, name, visibility: "gm", sharedWith: [], createdAt: t, updatedAt: (t += 10), ...more });
const lib: Record<string, LibraryEntry> = {
  loc: e("folder", "Locations"),
  dist: e("folder", "Districts", { parent: "loc" }),
  lore: e("folder", "Lore"),
  cinder: e("doc", "Cinder Market", { parent: "dist", body: "# Market\nAsk for [[Mara Vell]]. **Ash** falls.", tags: ["clue"] }),
  salt: e("doc", "Saltgate Docks", { parent: "dist", body: "Seed-glass went missing from the salt warehouses.", visibility: "all" }),
  lamps: e("doc", "The Thirteen Lamps", { parent: "lore", body: "See [[Cinder Market]] and [[cinder market]] again." }),
  recap: e("doc", "Session 2 recap", { body: "We chased Quill across the Saltgate bridge. [[Cinder Market]]", tags: ["Act I"] }),
  mara: e("person", "Mara Vell", { parent: "lore", body: "Rumour-seller.", tags: ["Clue", "npc"] }),
  syn: e("faction", "Ash Syndicate"),
  rum: e("table", "Street rumours d12"),
  map: e("image", "Map of the city", { url: "https://x/m.png", visibility: "some", sharedWith: ["p1"] }),
};

test("layout setting: shelves by default, the card catalog when chosen", () => {
  assert.equal(DEFAULT_PREFS.libraryCards, false);
  assert.equal(prefsOf({ libraryCards: true }).libraryCards, true);
  assert.equal(prefsOf({ libraryCards: "yes" }).libraryCards, false);
  assert.equal(prefsOf({}).libraryCards, false, "accounts saved before the setting keep the shelves");
});

test("tags: tidied, each once ignoring case, at most 12", () => {
  assert.deepEqual(cleanTags(["  #clue ", "Clue", "Act   I", "", 4, "x".repeat(40)]), ["clue", "Act I", "x".repeat(30)]);
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 12);
  assert.deepEqual(cleanTags("clue"), []);
  assert.deepEqual(allTags(lib), [
    { tag: "clue", count: 2 },
    { tag: "Act I", count: 1 },
    { tag: "npc", count: 1 },
  ]);
});

test("places: read from and written to the address; old ?section= links still work", () => {
  for (const p of [{ at: "folder", id: "dist" }, { at: "tag", tag: "Act I" }, { at: "pinned" }, { at: "quests" }, { at: "board" }, { at: "asset", type: "equipment" }, { at: "shelf", shelf: "people" }] as const)
    assert.deepEqual(placeOf(placeKey(p)), p);
  assert.deepEqual(placeOf(null), { at: "shelf", shelf: "all" });
  assert.deepEqual(placeOf("nonsense"), { at: "shelf", shelf: "all" });
  assert.deepEqual(placeOf(null, "people"), { at: "shelf", shelf: "people" });
  assert.deepEqual(placeOf(null, "quests"), { at: "quests" });
  assert.deepEqual(placeOf(null, "map"), { at: "asset", type: "map" });
});

test("shelves and folders count what the library already loaded", () => {
  assert.deepEqual(shelfCounts(lib), { all: 8, docs: 4, people: 2, tables: 1, media: 1 });
  assert.equal(folderCount(lib, "loc"), 2, "a folder counts what its subfolders hold");
  assert.equal(folderCount(lib, "lore"), 2);
});

test("lists: a folder lists what's directly in it; shelves and tags list from every folder", () => {
  const names = (l: [string, LibraryEntry][]) => l.map(([, x]) => x.name);
  assert.deepEqual(names(entriesAt(lib, { at: "folder", id: "loc" })), ["Districts"]);
  assert.deepEqual(names(entriesAt(lib, { at: "folder", id: "dist" })), ["Cinder Market", "Saltgate Docks"]);
  assert.deepEqual(names(entriesAt(lib, { at: "shelf", shelf: "people" })), ["Ash Syndicate", "Mara Vell"]);
  assert.deepEqual(names(entriesAt(lib, { at: "tag", tag: "CLUE" })), ["Cinder Market", "Mara Vell"]);
  assert.deepEqual(names(entriesAt(lib, { at: "pinned" }, {}, "name", ["salt", "gone", "mara"])), ["Mara Vell", "Saltgate Docks"]);
  // Filters: kind, who can read it, tag and words; folders drop out while filtering.
  assert.deepEqual(names(entriesAt(lib, { at: "shelf", shelf: "all" }, { shared: "all" })), ["Saltgate Docks"]);
  assert.deepEqual(names(entriesAt(lib, { at: "shelf", shelf: "all" }, { kind: "image" })), ["Map of the city"]);
  assert.deepEqual(names(entriesAt(lib, { at: "folder", id: "loc" }, { query: "x" })), []);
  assert.deepEqual(names(entriesAt(lib, { at: "shelf", shelf: "docs" }, { query: "saltgate" })), ["Saltgate Docks", "Session 2 recap"], "name matches first");
});

test("sorting keeps folders first: by name, newest edit, or kind", () => {
  const list = Object.entries(lib).filter(([id]) => ["lore", "syn", "rum", "cinder"].includes(id));
  assert.deepEqual(sortEntries(list, "name").map(([id]) => id), ["lore", "syn", "cinder", "rum"]);
  assert.deepEqual(sortEntries(list, "edited").map(([id]) => id), ["lore", "rum", "syn", "cinder"]);
  assert.deepEqual(sortEntries(list, "kind").map(([id]) => id), ["lore", "cinder", "syn", "rum"]);
  assert.deepEqual(recentEntries(lib, 2).map(([id]) => id), ["map", "rum"]);
});

test("links in are counted once per document, and snippets drop the Markdown", () => {
  assert.deepEqual(inboundCounts(lib), { mara: 1, cinder: 2 });
  assert.equal(snippet("# Market\nAsk for [[Mara Vell]]. **Ash** falls. [site](https://x) ![p](https://x/p.png)"), "Market Ask for Mara Vell. Ash falls. site");
  assert.equal(snippet("x".repeat(200), 10), "xxxxxxxxx…");
  assert.match(matchContext("We chased Quill across the Saltgate bridge.", "saltgate", 20)!, /^….*Saltgate bri.*…$/);
  assert.equal(matchContext("nothing here", "salt"), undefined);
  assert.equal(ageLabel(undefined), "");
  assert.equal(ageLabel(1_000_000, 1_000_000 + 30_000), "just now");
  assert.equal(ageLabel(1, 1 + 3 * 3_600_000), "3h");
  assert.equal(ageLabel(1, 1 + 3 * 86_400_000), "3d");
  assert.equal(ageLabel(1, 1 + 21 * 86_400_000), "3w");
});

test("Quick find: filters come out of the words; a quoted value keeps its spaces", () => {
  assert.deepEqual(parseFind('kind:person in:"Act I" salt  bread'), { words: "salt bread", kind: "person", folder: "Act I" });
  assert.deepEqual(parseFind("tag:#clue shared:everyone edited:week"), { words: "", tag: "clue", shared: "all", days: 7 });
  assert.deepEqual(parseFind("kind:weapon edited:3d"), { words: "", kind: "equipment", days: 3 });
  assert.deepEqual(parseFind("kind:spaceship lamp"), { words: "kind:spaceship lamp" }, "unknown filters stay as words");
  assert.deepEqual(parseFind("kind:"), { words: "" }, "a filter still being typed");
});

test("Quick find: library entries by name, text, folder path, tag, sharing and age", () => {
  const ids = (q: string, now?: number) => findEntries(lib, parseFind(q), now).map((f) => f.id);
  assert.deepEqual(ids("salt"), ["salt", "recap"]);
  assert.deepEqual(ids("in:Locations"), ["salt", "cinder"], "any folder on the path");
  assert.deepEqual(ids("kind:person in:lore"), ["mara"]);
  assert.deepEqual(ids("tag:clue"), ["mara", "cinder"]);
  assert.deepEqual(ids("shared:some"), ["map"]);
  assert.deepEqual(ids("edited:1", 1000 + 86_400_000 + 85), ["map", "rum", "syn"]);
  assert.deepEqual(ids("districts"), ["dist"], "folders by name");
  assert.deepEqual(ids("").slice(0, 2), ["map", "rum"], "nothing typed: recently edited");
  const recap = findEntries(lib, parseFind("bridge"))[0];
  assert.equal(recap.id, "recap");
  assert.match(recap.context!, /Saltgate bridge/);
  assert.equal(findEntries(lib, parseFind("salt"))[0].path, "Locations / Districts");
});

test("Quick find: game assets by kind and words only", () => {
  const rows = [
    ...assetRows("g", "item", { items: { bread: { name: "Salted bread", kind: "consumable" } as never } }),
    ...assetRows("g", "page", { pages: { cut: { id: "cut", name: "Saltwater Cut", kind: "basic", cost: 1, type: "melee", dice: [], effect: "", updatedAt: 1 } } }),
  ];
  assert.deepEqual(findAssets(rows, parseFind("salt")).map((r) => r.name), ["Salted bread", "Saltwater Cut"]);
  assert.deepEqual(findAssets(rows, parseFind("kind:page")).map((r) => r.name), ["Saltwater Cut"]);
  assert.deepEqual(findAssets(rows, parseFind("kind:person salt")), [], "a library kind finds no assets");
  assert.deepEqual(findAssets(rows, parseFind("tag:clue salt")), [], "assets have no tags");
  assert.deepEqual(findAssets(rows, parseFind("")), [], "nothing typed: no assets");
});

test("Weapons & Armor and Pages join the library's game assets", () => {
  const equipment = {
    coat: { id: "coat", kind: "armor", name: "Patched Coat", rank: 8, description: "Smells of smoke", passives: [], pages: [], resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1 },
    blade: { id: "blade", kind: "weapon", name: "Cinder Blade", hands: 1, description: "", passives: [], pages: [{ id: "p" }], updatedAt: 1 },
  } as never;
  const rows = assetRows("g1", "equipment", { equipment });
  assert.deepEqual(rows.map((r) => [r.name, r.group, r.detail]), [
    ["Patched Coat", "Armor", "Armor · Rank 8 · 0 Pages"],
    ["Cinder Blade", "Weapons", "Weapon · 1 Page"],
  ]);
  assert.equal(rows[0].text, "Smells of smoke");
  assert.equal(assetHref("g1", "equipment", "coat"), "/games/g1/equipment?open=lib%3Acoat");
  const pages = assetRows("g1", "page", { pages: { cut: { id: "cut", name: "Searing Cut", kind: "special", cost: 2, type: "melee", dice: [{ id: "d" } as never], effect: "Burns", image: "https://x/a.png", updatedAt: 1 } } });
  assert.deepEqual(pages.map((r) => [r.name, r.group, r.detail, r.text, r.image]), [["Searing Cut", "Special Pages", "Special · 2 Light · 1 die", "Burns", "https://x/a.png"]]);
  assert.equal(pages[0].href, "/games/g1/pages?open=cut");
});
