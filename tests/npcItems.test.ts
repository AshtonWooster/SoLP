// The GM's characters carry Tools and Usable Items: Tools' Pages make their Auxiliary Deck, and the
// GM uses their items on their turn, as a player does.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { InventoryItem, ItemTemplate, Page } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { PRESET_EFFECTS, type EffectDef } from "../shared/effects.ts";
import { DEFAULT_STAT_FORMULAS } from "../shared/formulas.ts";
import { playerView } from "../shared/maps.ts";
import { blankNpc, cleanTemplate, cleanTokenItems, npcItems, npcSpawnData, usableItems, usesLeft } from "../shared/ruleset.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { TableAction, TableState, Token } from "../shared/types.ts";

const mend: EffectDef = {
  name: "Mend",
  kind: "die",
  decay: "none",
  rules: [{ id: "r1", when: "use", checks: [], actions: [{ kind: "heal", target: { who: "me" }, amount: { kind: "number", n: 10 } }] }],
};

const flarePage: Page = { id: "flare-page", name: "Flare", kind: "basic", cost: 0, type: "instant", instantRange: 6, dice: [], effect: "" };
const flare = (extra: Partial<InventoryItem> = {}): InventoryItem => ({ id: "flare", name: "Flare", description: "", kind: "tool", stacking: true, count: 2, maxStack: 5, page: flarePage, consumable: true, maxUses: 1, uses: 1, ...extra });
const kit = (extra: Partial<InventoryItem> = {}): InventoryItem => ({ id: "kit", name: "Medkit", description: "Heals", kind: "item", stacking: true, count: 2, maxStack: 5, usable: true, consumable: true, maxUses: 1, uses: 1, effectIds: ["mend"], ...extra });
const rock: InventoryItem = { id: "rock", name: "Rock", description: "", kind: "item", stacking: false, count: 1, maxStack: 1 };

const bite: Page = { id: "bite", name: "Bite", kind: "basic", cost: 0, type: "melee", dice: [{ id: "b1", kind: "pierce", counter: false, sides: 1, basePower: 0 }], effect: "" };

/** A Rat placed from a template carrying a Flare (Tool), a Medkit and a Rock, next to Roland. */
function ratTable(items: InventoryItem[] = [flare(), kit(), rock], library: Record<string, ItemTemplate> = {}) {
  const ctx: EngineContext = {
    loadout: (id) => (id === "roland" ? { pages: { bite }, deck: Array(12).fill("bite"), aux: [] } : undefined),
    effectDef: (id) => ({ ...PRESET_EFFECTS, mend })[id],
    sheets: { players: () => [], sheet: () => undefined, item: (id) => library[id], save: () => {} },
  };
  const table: TableState = {
    map: { name: "m", width: 16, height: 10 },
    tokens: {
      roland: { id: "roland", name: "Roland", side: "player", x: 2, y: 2, color: "#fff", ownerId: "p1", justice: -100, resources: { hp: 30, maxHp: 30, stagger: 20, maxStagger: 20, light: 3, maxLight: 5, sanity: 0, maxSanity: 15 } },
    },
    log: [],
  };
  const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
  const p1: Actor = { uid: "p1", role: "player", displayName: "P1" };
  const t = { ...blankNpc(), name: "Rat", side: "enemy" as const, pages: [bite], deck: [{ pageId: "bite", copies: 9 }] };
  t.inventory = { ...t.inventory, items };
  const act = (a: TableAction, who: Actor = gm) => applyAction(table, a, who, ctx);
  act({ type: "spawnEnemy", templateId: "rat", template: npcSpawnData(t, DEFAULT_STAT_FORMULAS), x: 3, y: 2 });
  const rat = Object.values(table.tokens).find((x) => x.templateId === "rat")!;
  rat.justice = 100;
  rat.resources.hp = 5;
  return { table, rat, gm, p1, act };
}

test("a placed GM character carries only its Tools and Usable Items", () => {
  const s = ratTable();
  assert.deepEqual(s.rat.items?.map((i) => i.id), ["flare", "kit"]);
  assert.deepEqual(npcItems({ inventory: { slotCount: 3, items: [rock], trinket: null } }), []);
  const none = ratTable([rock]);
  assert.equal(none.rat.items, undefined, "nothing usable: no items on the token");
});

test("items sent with a spawn are cleaned: junk, Trinkets and plain Items are dropped", () => {
  const items = cleanTokenItems([kit({ count: 99 }), { kind: "trinket", name: "Ring" }, rock, "junk", null, flare({ uses: 7 })]);
  assert.deepEqual(items.map((i) => i.id), ["kit", "flare"]);
  assert.equal(items[0].count, 5, "no more than the stack holds");
  assert.equal(items[1].uses, 1, "no more uses than the most");
  assert.deepEqual(cleanTokenItems(Array(40).fill(kit())).length, 20);
});

test("the GM's item library edits reach a copy placed after them", () => {
  const library: Record<string, ItemTemplate> = { lib: cleanTemplate({ name: "Big Medkit", kind: "item", usable: true, consumable: true, maxUses: 3, effectIds: ["mend"] })! };
  const s = ratTable([kit({ templateId: "lib" })], library);
  assert.equal(s.rat.items?.[0].name, "Big Medkit");
});

test("a GM character's Tools make its Auxiliary Deck, and using one spends it on that copy only", () => {
  const s = ratTable();
  s.act({ type: "spawnEnemy", templateId: "rat", template: npcSpawnData({ ...blankNpc(), name: "Rat", inventory: { slotCount: 3, items: [flare()], trinket: null } }, DEFAULT_STAT_FORMULAS), x: 6, y: 6 });
  const other = Object.values(s.table.tokens).find((x) => x.templateId === "rat" && x.id !== s.rat.id)!;
  s.act({ type: "startCombat", tokenIds: ["roland", s.rat.id] });
  const deck = s.table.combat!.decks[s.rat.id];
  assert.equal(deck.aux.length, 2, "one card per Flare in the stack");
  assert.equal(s.table.combat!.pages["flare-page"].name, "Flare");
  s.act({ type: "aim", source: "aux", cardId: deck.aux[0].id });
  s.act({ type: "slot", targets: ["roland"] });
  assert.equal(s.table.combat!.decks[s.rat.id].aux.length, 1);
  assert.equal(s.rat.items?.find((i) => i.id === "flare")?.count, 1, "one Flare used up");
  assert.equal(other.items?.[0].count, 2, "the other copy keeps its own");
});

test("the GM uses a GM character's Medkit on its turn: it heals that character and counts down", () => {
  const s = ratTable();
  s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id });
  assert.equal(s.rat.resources.hp, 15);
  assert.equal(s.rat.items?.find((i) => i.id === "kit")?.count, 1);
  assert.ok(s.table.log.some((l) => l.includes("Rat uses Medkit.")));
  s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id });
  assert.equal(s.rat.resources.hp, 25);
  assert.equal(s.rat.items?.some((i) => i.id === "kit"), false, "the last one is gone");
  assert.ok(s.table.log.some((l) => l.includes("uses Medkit (the last one)")));
  assert.throws(() => s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id }), /doesn't carry/);
});

test("the GM's character uses items only on its own Combat Actions; never a Tool, never a player's, never by a player", () => {
  const s = ratTable();
  assert.throws(() => s.act({ type: "useItem", itemId: "flare", tokenId: s.rat.id }), /Auxiliary Deck/);
  assert.throws(() => s.act({ type: "useItem", itemId: "kit", tokenId: "roland" }), /Players use their own items/);
  assert.throws(() => s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id }, s.p1), /character sheet/);
  s.act({ type: "startCombat", tokenIds: ["roland", s.rat.id] });
  s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id });
  assert.equal(s.rat.resources.hp, 15);
  s.act({ type: "endTurn" });
  assert.throws(() => s.act({ type: "useItem", itemId: "kit", tokenId: s.rat.id }), /its own Combat Actions/);
});

test("players never see what a GM character carries, nor its Auxiliary Pages before they're played", () => {
  const s = ratTable();
  s.table.tokens[s.rat.id].secret = { deck: false };
  s.act({ type: "startCombat", tokenIds: ["roland", s.rat.id] });
  const theirs = tableForPlayers(playerView(s.table));
  assert.equal(theirs.tokens[s.rat.id].items, undefined);
  assert.ok(theirs.combat!.decks[s.rat.id].aux.every((c) => c.pageId === "hidden"));
  assert.equal(theirs.combat!.pages["flare-page"], undefined);
  assert.ok(theirs.combat!.pages.bite, "its shown Deck still shows");
});

test("a GM character placed before it carried items has no Auxiliary Deck, as before", () => {
  const s = ratTable();
  delete s.rat.items;
  s.act({ type: "startCombat", tokenIds: ["roland", s.rat.id] });
  assert.deepEqual(s.table.combat!.decks[s.rat.id].aux, []);
});

test("the GM's Items list: Usable Items only, with what's left of them", () => {
  const t: Pick<Token, "items"> = { items: [flare(), kit(), kit({ id: "big", maxUses: 3, uses: 2, count: 1 }), kit({ id: "charm", consumable: false })] };
  assert.deepEqual(usableItems(t).map((i) => i.id), ["kit", "big", "charm"]);
  assert.equal(usesLeft(kit()), "×2");
  assert.equal(usesLeft(kit({ count: 1 })), "1 left");
  assert.equal(usesLeft(kit({ id: "big", maxUses: 3, uses: 2, count: 1 })), "2/3 uses");
  assert.equal(usesLeft(kit({ consumable: false })), "");
});
