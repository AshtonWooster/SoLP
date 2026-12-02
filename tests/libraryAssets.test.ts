// The Campaign library's lists of the GM's other assets: maps, characters, items, effects and VFX.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { ItemTemplate, NpcTemplate } from "../shared/character.ts";
import type { EffectDef } from "../shared/effects.ts";
import { assetHref, assetRows, groupAssets, searchAssets } from "../shared/libraryAssets.ts";
import type { TableState } from "../shared/types.ts";
import type { VfxDef } from "../shared/vfx.ts";

const table: TableState = {
  map: { id: "lib", name: "Library", width: 16, height: 10, folder: "d23" },
  maps: {
    back: { id: "back", name: "Backstreets", width: 8, height: 8, background: "https://x/bg.png", folder: "gone" },
    smoke: { id: "smoke", name: "Smoke War", width: 12, height: 9, folder: "d23" },
  },
  mapFolders: { d23: { name: "District 23" } },
  tokens: {},
  log: [],
};

test("maps: every map with its folder, size and which one players are on; a missing folder is no folder", () => {
  const rows = assetRows("g1", "map", { table });
  assert.deepEqual(
    rows.map((r) => [r.name, r.group, r.detail]),
    [
      ["Backstreets", "", "8 × 8 tiles"],
      ["Library", "District 23", "16 × 10 tiles · players are here"],
      ["Smoke War", "District 23", "12 × 9 tiles"],
    ],
  );
  assert.equal(rows[0].image, "https://x/bg.png");
  assert.equal(rows[0].href, "/games/g1/gm?tab=maps&map=back");
  assert.deepEqual(assetRows("g1", "map", {}), [], "nothing before the table loads");
});

test("characters: side, Rank, folder and portrait; notes are searchable", () => {
  const characters = {
    rat: { name: "Rat", side: "enemy", rank: 9, folder: "f1", notes: "Hides under the noodle shop", portrait: "https://x/rat.png" },
    olivier: { name: "Olivier", side: "ally", rank: 4 },
  } as unknown as Record<string, NpcTemplate>;
  const rows = assetRows("g1", "character", { characters, characterFolders: { f1: { name: "Rats", color: "#d9534f" } } });
  assert.deepEqual(
    rows.map((r) => [r.name, r.group, r.detail]),
    [
      ["Olivier", "", "Ally · Rank 4"],
      ["Rat", "Rats", "Enemy · Rank 9"],
    ],
  );
  assert.equal(rows[1].href, "/games/g1/npcs?open=rat");
  assert.deepEqual(
    searchAssets(rows, "noodle").map((r) => r.id),
    ["rat"],
  );
});

test("items group by kind and show what's waiting for approval; effects by kind and open on their tab", () => {
  const items = {
    potion: { name: "Potion", kind: "tool", stacking: true, description: "Heals 5" },
    ring: { name: "Ring", kind: "trinket", stacking: false, pending: true },
  } as unknown as Record<string, ItemTemplate>;
  const rows = assetRows("g1", "item", { items });
  assert.deepEqual(
    rows.map((r) => [r.name, r.group, r.detail]),
    [
      ["Ring", "Trinket", "Trinket · waiting for approval"],
      ["Potion", "Usable", "Usable · stacking"],
    ],
  );
  const effects = { burn2: { name: "Hellfire", kind: "status", note: "Burns hotter" }, slash: { name: "Sharp", kind: "die" } } as unknown as Record<string, EffectDef>;
  const fx = assetRows("g1", "effect", { effects });
  assert.deepEqual(
    fx.map((r) => [r.name, r.group]),
    [
      ["Sharp", "Dice effects"],
      ["Hellfire", "Status effects"],
    ],
  );
  assert.equal(fx[0].href, "/games/g1/effects?kind=die&open=slash");
});

test("VFX list their layers and the status effects they play on", () => {
  const vfx = { flame: { name: "Flame", layers: [{}, {}], statuses: ["burn"], play: "loop" } } as unknown as Record<string, VfxDef>;
  assert.deepEqual(
    assetRows("g1", "vfx", { vfx }).map((r) => r.detail),
    ["2 layers · on 1 status effect"],
  );
});

test("groups list named folders first, by name, and loose assets last", () => {
  const groups = groupAssets(assetRows("g1", "map", { table }));
  assert.deepEqual(
    groups.map((g) => [g.group, g.rows.length]),
    [
      ["District 23", 2],
      ["", 1],
    ],
  );
});

test("links are encoded, so an odd id can't break out of the URL", () => {
  assert.equal(assetHref("g 1", "item", "a&b"), "/games/g%201/items?open=a%26b");
  assert.equal(assetHref("g1", "effect", "x"), "/games/g1/effects?kind=status&open=x");
});

test("search needs every word, in the name or the rest, and puts name matches first", () => {
  const rows = assetRows("g1", "map", { table });
  assert.deepEqual(
    searchAssets(rows, "district").map((r) => r.name),
    ["Library", "Smoke War"],
  );
  assert.deepEqual(
    searchAssets(rows, "smoke 23").map((r) => r.name),
    ["Smoke War"],
  );
  assert.equal(searchAssets(rows, "  ").length, 3, "a blank search lists everything");
});
