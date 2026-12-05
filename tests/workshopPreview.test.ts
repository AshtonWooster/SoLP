// Workshop card previews (shared/workshopPreview.ts). Run with `npm run test:engine`.
// That publishing stores them is in tests/workshopFn.test.ts.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "../shared/character.ts";
import { cleanEffect } from "../shared/effects.ts";
import { newEntry } from "../shared/library.ts";
import type { SolpPackage } from "../shared/packages.ts";
import { blankDice, blankNpc, blankTemplate, normalizeNpc } from "../shared/ruleset.ts";
import { blankVfx, newLayer } from "../shared/vfx.ts";
import { contentKinds, listingPreview, PREVIEW_MAX_BYTES, readPreview } from "../shared/workshopPreview.ts";

const pkg = (contents: SolpPackage["contents"]): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });
const page = (name: string): Page => ({ id: name, name, kind: "basic", cost: 2, type: "melee", effect: "", image: "solp-file:files/p.png", dice: [{ ...blankDice(), kind: "slash", sides: 4, basePower: 2 }, { ...blankDice(), kind: "block", sides: 6, basePower: 0, counter: true }] });
const size = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

test("an item pack previews its first three cards, with a Usable item's Page and no pictures", () => {
  const items = Object.fromEntries(
    ["Bandage", "Flashbang", "Lucky coin", "Rope"].map((name, i) => [
      `i${i}`,
      { ...blankTemplate(i === 1 ? "tool" : i === 2 ? "trinket" : "item"), name, description: "x".repeat(400), image: "solp-file:files/1.png", ...(i === 1 ? { page: page("Flash") } : {}) },
    ]),
  );
  const p = listingPreview(pkg({ items }), "item");
  assert.equal(p?.kind, "items");
  if (p?.kind !== "items") return;
  assert.deepEqual(p.items.map((i) => i.name), ["Bandage", "Flashbang", "Lucky coin"]);
  assert.deepEqual(p.items.map((i) => i.kind), ["item", "tool", "trinket"]);
  assert.ok(p.items[0].text.length <= 120, "long descriptions are cut");
  assert.deepEqual(p.items[1].page?.dice, [{ kind: "slash", min: 3, max: 6 }, { kind: "block", min: 1, max: 6, counter: true }]);
  assert.equal(JSON.stringify(p).includes("solp-file"), false, "package pictures never go in a preview");
});

test("effects preview their icon, kind and card text, written the same way the effect library writes it", () => {
  const burnish = cleanEffect({ name: "Burnish", kind: "status", note: "Glows faintly." });
  const p = listingPreview(pkg({ effects: { a: burnish, b: cleanEffect({ name: "Iron Will", kind: "passive", cost: 2 }) } }), "effect");
  assert.equal(p?.kind, "effects");
  if (p?.kind !== "effects") return;
  assert.equal(p.effects[0].name, "Burnish");
  assert.match(p.effects[0].text, /Glows faintly\./);
  assert.equal(p.effects[1].cost, 2);
});

test("a VFX preview is the first VFX, ready to play, without its statuses or uploaded particle pictures", () => {
  const vfx = { ...blankVfx("Ember"), statuses: ["eBurn"], layers: [newLayer("aura"), { ...newLayer("particles"), shape: "image" as const, image: "https://firebasestorage.googleapis.com/v0/b/x/o/a.png" }] };
  const p = listingPreview(pkg({ vfx: { v: vfx } }), "vfx");
  assert.equal(p?.kind, "vfx");
  if (p?.kind !== "vfx") return;
  assert.equal(p.vfx.name, "Ember");
  assert.deepEqual(p.vfx.statuses, []);
  assert.equal(p.vfx.layers.length, 2);
  assert.equal(p.vfx.layers[1].shape, "dot");
  assert.equal(p.vfx.layers[1].image, undefined);
});

test("characters preview their Rank, Weapons, Armor and first Pages", () => {
  const npc = normalizeNpc({ ...blankNpc(), name: "Thumb Soldato", rank: 7, side: "enemy", color: "#aa3333", portrait: "solp-file:files/1.png" });
  npc.weapons = [{ id: "w", name: "Rifle", hands: 2, category: "ranged", description: "", passives: [], pages: [page("Fire"), page("Bash")] }];
  npc.armor = { id: "a", name: "Coat", description: "", passives: [], pages: [], resistances: { slash: 1, pierce: 0.5, blunt: 2 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 } };
  const p = listingPreview(pkg({ npcs: { a: npc } }), "npc");
  assert.equal(p?.kind, "characters");
  if (p?.kind !== "characters") return;
  const c = p.characters[0];
  assert.equal(c.name, "Thumb Soldato");
  assert.equal(c.rank, 7);
  assert.equal(c.side, "enemy");
  assert.equal(c.color, "#aa3333");
  assert.deepEqual(c.weapons, [{ name: "Rifle", hands: 2, category: "ranged" }]);
  assert.deepEqual(c.armor, { name: "Coat", resistances: { slash: 1, pierce: 0.5, blunt: 2 } });
  // Its Weapons' Pages first, then its own, three at most.
  assert.deepEqual(c.pages.map((pg) => pg.name), ["Fire", "Bash", "Attack"]);
  assert.equal(JSON.stringify(p).includes("solp-file"), false);
});

test("a random table previews its die and first rows; an encounter its enemies; a map its walls", () => {
  const table = newEntry("table", {
    name: "Loot",
    now: 1,
    rolls: { die: 20, rows: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: `r${n}`, from: n * 2 - 1, to: n * 2, weight: 1, text: `Row ${n}`, ...(n === 2 ? { itemName: "Bandage", count: 2 } : {}) })) },
  });
  const t = listingPreview(pkg({ library: { t: table } }), "table");
  assert.equal(t?.kind, "table");
  if (t?.kind === "table") {
    assert.equal(t.table.die, 20);
    assert.deepEqual(t.table.rows[0], { roll: "1–2", text: "Row 1" });
    assert.equal(t.table.rows[1].text, "Row 2, 2 Bandage");
    assert.ok(t.table.rows.length <= 5);
  }

  const enc = newEntry("encounter", { name: "Alley ambush", now: 1, encounter: { groups: [{ id: "g", templateId: "x", name: "Rat", count: 3, positions: [] }] } });
  const e = listingPreview(pkg({ library: { e: enc } }), "encounter");
  assert.deepEqual(e, { kind: "encounter", encounter: { name: "Alley ambush", groups: [{ name: "Rat", count: 3 }] } });

  const map = { id: "m", name: "Warehouse", width: 20, height: 12, tokens: {}, positions: {}, walls: [{ id: "w", x1: 0, y1: 0, x2: 20.04, y2: 0 }] };
  const m = listingPreview(pkg({ maps: { m: map } }), "map");
  assert.deepEqual(m, { kind: "map", map: { name: "Warehouse", width: 20, height: 12, walls: [0, 0, 20, 0] } });
});

test("a preview always fits its size cap: fewer things, then none", () => {
  const walls = Array.from({ length: 2000 }, (_, i) => ({ id: `w${i}`, x1: i + 0.123, y1: i, x2: i + 1, y2: i + 1 }));
  const big = listingPreview(pkg({ maps: { m: { id: "m", name: "Maze", width: 200, height: 200, tokens: {}, positions: {}, walls } } }), "map");
  assert.ok(big);
  assert.ok(size(big) <= PREVIEW_MAX_BYTES);
  // Firestore can't store a list inside a list, so no preview holds one.
  const nested = (v: unknown): boolean => (Array.isArray(v) ? v.some((x) => Array.isArray(x) || nested(x)) : !!v && typeof v === "object" && Object.values(v).some(nested));
  assert.equal(nested(big), false);
  // Campaigns and collections have none: their cards show their contents.
  assert.equal(listingPreview(pkg({ items: { a: blankTemplate() } }), "campaign"), undefined);
  // A type its package doesn't hold has none either.
  assert.equal(listingPreview(pkg({ items: { a: blankTemplate() } }), "vfx"), undefined);
});

test("a stored preview is read back only when it's shaped like one, so older listings fall back to their contents", () => {
  assert.equal(readPreview(undefined), undefined);
  assert.equal(readPreview({ kind: "items", items: [] }), undefined);
  assert.equal(readPreview({ kind: "nope" }), undefined);
  assert.equal(readPreview("items"), undefined);
  assert.equal(readPreview({ kind: "vfx", vfx: { name: "X", layers: [{ type: "aura" }] } })?.kind, "vfx");
  assert.deepEqual(
    contentKinds([
      { kind: "items", name: "A" },
      { kind: "npcs", name: "B" },
      { kind: "items", name: "C" },
    ]),
    [
      { kind: "items", count: 2, names: ["A", "C"] },
      { kind: "npcs", count: 1, names: ["B"] },
    ],
  );
  assert.deepEqual(contentKinds(undefined as never), []);
});
