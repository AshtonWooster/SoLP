// Item trades between players (shared/transfers.ts): right away, since "Approve item trades" went.
// Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { newGameSettings, RETIRED_SETTINGS, SWITCHES } from "../shared/gameSettings.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import type { PendingTransfer, TableState, Token } from "../shared/types.ts";
import { undoable } from "../shared/usability.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "GM" };
const ann: Actor = { uid: "ann", role: "player", displayName: "ann1" };
const bo: Actor = { uid: "bo", role: "player", displayName: "bo1" };
const resources = { hp: 10, maxHp: 10, stagger: 5, maxStagger: 5, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 };
const token = (id: string, name: string, ownerId: string): Token => ({ id, name, side: "player", x: 0, y: 0, color: "#fff", resources, ownerId });
const library: Record<string, ItemTemplate> = {
  bandage: { name: "Bandage", description: "", kind: "tool", stacking: true, maxStack: 5 } as ItemTemplate,
};
const bandages = (id: string, count: number): InventoryItem => ({ ...library.bandage, id, templateId: "bandage", count });
const sword: InventoryItem = { id: "s1", name: "Old sword", description: "Notched", kind: "item", stacking: false, maxStack: 1, count: 1 } as InventoryItem;

function world(opts: { boSlots?: number } = {}) {
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = {
    ann: { ahn: 0, inventory: { slotCount: 9, items: [bandages("b1", 4), sword], trinket: null } },
    bo: { ahn: 0, inventory: { slotCount: opts.boSlots ?? 9, items: [bandages("b2", 3)], trinket: null } },
  };
  const ctx: EngineContext = {
    loadout: () => undefined,
    sheets: {
      players: () => ["ann", "bo"],
      sheet: (uid) => sheets[uid],
      item: (id) => library[id],
      save: (uid, change) => {
        if (change.items) sheets[uid].inventory.items = change.items;
      },
    },
  };
  const table: TableState = { map: { name: "m", width: 8, height: 4 }, tokens: { a: token("a", "Roland", "ann"), b: token("b", "Angela", "bo") }, log: [] };
  const act = (a: Parameters<typeof applyAction>[1], who: Actor) => applyAction(table, a, who, ctx);
  const counts = (uid: string) => sheets[uid].inventory.items.map((i) => `${i.name}×${i.count}`);
  return { sheets, table, act, counts };
}

/** A trade a saved table still holds from when "Approve item trades" was a Game setting. */
const waiting = (id: string, itemId: string, count = 1, itemName = "Item"): PendingTransfer => ({ id, from: "ann", to: "bo", itemId, itemName, count, at: 1 });

test("Approve item trades is gone: no switch, and a saved game that had it on trades right away", () => {
  assert.equal(SWITCHES.some((x) => (x.key as string) === "approveTransfers"), false);
  assert.equal(RETIRED_SETTINGS.approveTransfers, false);
  assert.equal("approveTransfers" in newGameSettings(), false);
  // The engine no longer asks the game: a saved approveTransfers: true changes nothing.
  const w = world();
  assert.ok(w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann));
  assert.equal(w.table.transfers, undefined);
  assert.deepEqual(w.counts("bo"), ["Bandage×3", "Old sword×1"]);
});

test("a player gives an item right away and the log says so", () => {
  const w = world();
  assert.ok(w.act({ type: "giveItem", itemId: "b1", to: "bo", count: 2 }, ann));
  assert.deepEqual(w.counts("ann"), ["Bandage×2", "Old sword×1"]);
  // It joins Bo's stack.
  assert.deepEqual(w.counts("bo"), ["Bandage×5"]);
  assert.match(w.table.log.at(-1)!, /^Roland gives 2 Bandage to Angela\.$/);
  // An item not from the library moves as it is, details and all.
  assert.ok(w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann));
  const got = w.sheets.bo.inventory.items.find((i) => i.name === "Old sword")!;
  assert.equal(got.description, "Notched");
  assert.notEqual(got.id, "s1");
  assert.deepEqual(w.counts("ann"), ["Bandage×2"]);
  assert.equal(w.table.transfers, undefined);
});

test("a trade that can't happen is refused and changes nothing", () => {
  const w = world({ boSlots: 1 });
  assert.throws(() => w.act({ type: "giveItem", itemId: "s1", to: "bo" }, ann), /no room/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "bo", count: 9 }, ann), /only 4/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "ann" }, ann), /another player/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "zed" }, ann), /isn't in the game/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "nope", to: "bo" }, ann), /isn't in the inventory/);
  assert.throws(() => w.act({ type: "giveItem", itemId: "b1", to: "bo" }, gm), /sheets instead/);
  assert.deepEqual(w.counts("ann"), ["Bandage×4", "Old sword×1"]);
  assert.equal(w.table.log.length, 0);
});

test("trades a saved table left waiting still go to the GM, who approves or declines them", () => {
  const w = world();
  w.table.transfers = [waiting("t1", "b1", 1, "Bandage"), waiting("t2", "s1", 1, "Old sword")];
  // Waiting trades are the GM's alone.
  assert.equal(tableForPlayers(w.table).transfers, undefined);
  // Only the GM settles them.
  assert.throws(() => w.act({ type: "settleTransfer", transferId: "t1", approve: true }, bo), /GM only/);

  assert.ok(w.act({ type: "settleTransfer", transferId: "t1", approve: true }, gm));
  assert.deepEqual(w.counts("bo"), ["Bandage×4"]);
  assert.match(w.table.log.at(-1)!, /The GM approves: Roland gives Bandage to Angela\./);
  assert.ok(w.act({ type: "settleTransfer", transferId: "t2", approve: false }, gm));
  assert.deepEqual(w.counts("ann"), ["Bandage×3", "Old sword×1"]);
  assert.match(w.table.log.at(-1)!, /The GM declines Roland's offer of Old sword to Angela\./);
  assert.equal(w.table.transfers, undefined);
  assert.throws(() => w.act({ type: "settleTransfer", transferId: "t2", approve: true }, gm), /already settled/);
});

test("a saved waiting trade is checked again: an item used up meanwhile can't move", () => {
  const w = world();
  w.table.transfers = [waiting("t1", "s1")];
  w.sheets.ann.inventory.items = w.sheets.ann.inventory.items.filter((i) => i.id !== "s1");
  assert.throws(() => w.act({ type: "settleTransfer", transferId: "t1", approve: true }, gm), /isn't in the inventory/);
  // Still there to decline.
  assert.ok(w.act({ type: "settleTransfer", transferId: "t1", approve: false }, gm));
});

test("trades change character sheets, so the GM's undo never takes them back", () => {
  assert.equal(undoable("giveItem"), false);
  assert.equal(undoable("settleTransfer"), false);
});
