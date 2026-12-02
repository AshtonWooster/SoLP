// Random tables (shared/randomTables.ts). Run with `npm run test:engine`.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Inventory, InventoryItem, ItemTemplate } from "../shared/character.ts";
import { applyAction, type Actor, type EngineContext } from "../shared/engine.ts";
import { newEntry, searchLibrary, sharedWithPlayer } from "../shared/library.ts";
import { popupsFor } from "../shared/popups.ts";
import {
  cleanRollTable,
  MAX_ROLL_DEPTH,
  newRollTable,
  rangeProblems,
  rollLines,
  rollLoot,
  rollOn,
  rowFor,
  spreadRows,
  STARTER_TABLES,
  starterTable,
  tablesReached,
  type RollTable,
  type TableLookup,
} from "../shared/randomTables.ts";
import type { SheetAccess } from "../shared/rewards.ts";
import { tableForPlayers } from "../shared/secrets.ts";
import { type GameDoc, playersCanRollTables, type TableState } from "../shared/types.ts";

const gm: Actor = { uid: "gm", role: "gm", displayName: "Ashton" };
const ann: Actor = { uid: "ann", role: "player", displayName: "Ann" };

const rows = (spec: [number, number, string, Partial<RollTable["rows"][number]>?][]) => spec.map(([from, to, text, more], i) => ({ id: `r${i}`, from, to, weight: 1, text, ...more }));

/** Always rolls the given numbers in turn. */
const dice = (...ns: number[]) => {
  let i = 0;
  return () => ns[i++ % ns.length];
};

test("the setting is off by default and needs the library open to players", () => {
  assert.equal(playersCanRollTables(undefined), false);
  assert.equal(playersCanRollTables({ settings: {} } as GameDoc), false);
  assert.equal(playersCanRollTables({ settings: { playersRollTables: true } } as GameDoc), false);
  assert.equal(playersCanRollTables({ settings: { playersRollTables: true, playersReadLibrary: true } } as GameDoc), true);
  // And each table is GM-only to roll until the GM ticks it.
  assert.equal(newRollTable().playersRoll, undefined);
});

test("a new table splits its die evenly", () => {
  const t = newRollTable(20);
  assert.equal(t.rows.length, 6);
  assert.deepEqual(rangeProblems(t), []);
  assert.deepEqual(
    spreadRows(10, rows([[1, 1, "a"], [1, 1, "b"], [1, 1, "c"]])).map((r) => [r.from, r.to]),
    [[1, 4], [5, 7], [8, 10]],
  );
  // More rows than faces: the extras share the last face (and the editor warns).
  assert.deepEqual(spreadRows(4, rows([[1, 1, "a"], [1, 1, "b"], [1, 1, "c"], [1, 1, "d"], [1, 1, "e"]])).map((r) => r.to), [1, 2, 3, 4, 4]);
});

test("ranges cover the die with no gaps or overlaps, or the editor says where", () => {
  assert.deepEqual(rangeProblems({ die: 6, rows: rows([[1, 3, "a"], [4, 6, "b"]]) }), []);
  assert.deepEqual(rangeProblems({ die: 6, rows: rows([[1, 2, "a"], [5, 5, "b"]]) }), ["No row for 3–4, 6."]);
  assert.deepEqual(rangeProblems({ die: 6, rows: rows([[1, 4, "a"], [3, 6, "b"]]) }), ["More than one row for 3–4: the first one wins."]);
  assert.deepEqual(rangeProblems({ die: 6, rows: [] }), ["Add a row to roll on."]);
  assert.deepEqual(rangeProblems({ die: "weighted", rows: rows([[1, 1, "a", { weight: 0 }]]) }), ["Give at least one row a weight above 0."]);
  // The starter tables are all whole.
  for (const s of STARTER_TABLES) assert.deepEqual(rangeProblems(s.table), [], s.name);
});

test("a roll lands on the first row that covers it; weighted rows by their share", () => {
  const t: RollTable = { die: 6, rows: rows([[1, 4, "low"], [3, 6, "high"]]) };
  assert.equal(rowFor(t, 3)!.text, "low");
  assert.equal(rowFor(t, 6)!.text, "high");
  const w: RollTable = { die: "weighted", rows: rows([[1, 1, "common", { weight: 3 }], [1, 1, "never", { weight: 0 }], [1, 1, "rare", { weight: 1 }]]) };
  assert.deepEqual([1, 2, 3, 4].map((n) => rowFor(w, n)!.text), ["common", "common", "common", "rare"]);
});

function lookupOf(tables: Record<string, { name: string; table: RollTable }>): TableLookup {
  return (id) => tables[id];
}

test("nested rolls follow other tables and stop at the depth limit", () => {
  const tables = {
    loot: { name: "Loot", table: { die: 6, rows: rows([[1, 6, "A sealed crate", { tableId: "crate" }]]) } as RollTable },
    crate: { name: "Crate", table: { die: 4, rows: rows([[1, 4, "Bandages", { itemId: "bandage", itemName: "Bandage", count: 2, ahn: 30 }]]) } as RollTable },
  };
  const r = rollOn(lookupOf(tables), "loot", dice(5, 2));
  assert.deepEqual(rollLines(r), ["Loot (d6): 5 → A sealed crate", "↳ Crate (d4): 2 → Bandages · 2 Bandage · 30 Ahn"]);
  assert.deepEqual(rollLoot(r), { items: [{ itemId: "bandage", itemName: "Bandage", count: 2 }], ahn: 30 });
  // A table that rolls on itself stops instead of running forever.
  const loop = { a: { name: "A", table: { die: 4, rows: rows([[1, 4, "again", { tableId: "a" }]]) } as RollTable } };
  const deep = rollOn(lookupOf(loop), "a", dice(1));
  let depth = 1;
  for (let x = deep; x.nested.length; x = x.nested[0]) depth++;
  assert.equal(depth, MAX_ROLL_DEPTH);
  assert.equal(rollLines(deep).at(-1), "↳ Stopped: too many tables in a row.");
  assert.deepEqual(tablesReached(lookupOf(loop), "a"), ["a"]);
  // A table that's gone.
  const gone = rollOn(lookupOf({ x: { name: "X", table: { die: 4, rows: rows([[1, 4, "", { tableId: "nope" }]]) } } }), "x", dice(2));
  assert.deepEqual(rollLines(gone), ["X (d4): 2 → Nothing", "↳ The table it points to is gone."]);
});

test("rolls cover the whole die and nothing else", () => {
  const t = { name: "T", table: { die: 20, rows: rows([[1, 10, "a"], [11, 20, "b"]]) } as RollTable };
  const seen = new Set<number>();
  for (let i = 0; i < 2000; i++) seen.add(rollOn(() => t, "t").roll);
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
});

test("rolling for the table: GM only, in the log and on the board", () => {
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  assert.throws(() => applyAction(table, { type: "tableRoll", lines: ["Loot (d6): 3 → Coins"] }, ann), /GM only/);
  // A player can't ask the engine to roll for them: only the host does that.
  assert.throws(() => applyAction(table, { type: "rollTable", entryId: "x" }, ann));
  assert.ok(applyAction(table, { type: "tableRoll", lines: ["Loot (d6): 3 → Coins", "↳ Crate (d4): 1 → Bandages"] }, gm));
  assert.deepEqual(table.log, ["🎲 The GM rolled on Loot (d6): 3 → Coins", "  ↳ Crate (d4): 1 → Bandages"]);
  assert.equal(tableForPlayers(table).tableRoll!.lines.length, 2);
  // The host rolls for a player through the same action, under their name.
  const ctx = { rollBy: "Ann's Fixer", rollUid: "ann" } as EngineContext;
  applyAction(table, { type: "tableRoll", lines: ["Rumors (d8): 2 → A Wing is buying land."] }, gm, ctx);
  assert.equal(table.log.at(-1), "🎲 Ann's Fixer rolled on Rumors (d8): 2 → A Wing is buying land.");
  assert.equal(table.tableRoll!.uid, "ann");
  assert.throws(() => applyAction(table, { type: "tableRoll", lines: [] }, gm), /Nothing to roll/);
});

test("a private roll changes nothing on the table", () => {
  const before: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  const copy = structuredClone(before);
  rollOn(() => ({ name: "Secret", table: { die: 6, rows: rows([[1, 6, "The traitor is Ben"]]) } }), "s");
  assert.deepEqual(before, copy);
});

test("loot from a roll pays through popup rewards, once each", () => {
  const library: Record<string, ItemTemplate> = { bandage: { name: "Bandage", description: "", kind: "tool", stacking: true, maxStack: 10 } as ItemTemplate };
  const sheets: Record<string, { ahn: number; inventory: Inventory }> = { ann: { ahn: 0, inventory: { slotCount: 9, items: [], trinket: null } } };
  const access: SheetAccess = {
    players: () => ["ann"],
    sheet: (uid) => sheets[uid],
    item: (id) => library[id],
    save: (uid, change: { ahn?: number; items?: InventoryItem[] }) => {
      if (change.ahn !== undefined) sheets[uid].ahn = change.ahn;
      if (change.items) sheets[uid].inventory.items = change.items;
    },
  };
  const ctx: EngineContext = { loadout: () => undefined, sheets: access };
  const table: TableState = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  const r = rollOn(() => ({ name: "Stash", table: { die: 4, rows: rows([[1, 4, "Bandages", { itemId: "bandage", itemName: "Bandage", count: 2, ahn: 30 }]]) } }), "s");
  const loot = rollLoot(r);
  // What the GM screen sends for it (src/components/library/RollTableParts.tsx).
  applyAction(table, { type: "sendPopup", title: "Stash", text: "Bandages", to: ["ann"], deal: { kind: "reward", when: "now", ...loot.items[0], ahn: loot.ahn } }, gm, ctx);
  assert.equal(sheets.ann.ahn, 30);
  assert.equal(sheets.ann.inventory.items.reduce((n, i) => n + i.count, 0), 2);
  assert.equal(popupsFor(table, "ann")[0].outcome, "gained");
});

test("tables are library entries: saved clean, searchable, and shared like the rest", () => {
  const e = newEntry("table", { now: 1 });
  assert.equal(e.name, "New table");
  assert.equal(e.visibility, "gm");
  assert.deepEqual(rangeProblems(e.rolls!), []);
  assert.equal(sharedWithPlayer(e, "ann"), false);
  const loot = { ...newEntry("table", { name: "Syndicate stash", now: 1, rolls: starterTable("Syndicate stash") }), visibility: "all" as const };
  assert.equal(sharedWithPlayer(loot, "ann"), true);
  assert.deepEqual(searchLibrary({ a: e, b: loot }, "ledger").map(([id]) => id), ["b"]);
  // Bad input is cleaned.
  const c = cleanRollTable({ die: 7, rows: [{ from: 9, to: 2, text: "x".repeat(999), ahn: -5, tableId: "bad id!" }], playersRoll: "yes" });
  assert.equal(c.die, 6);
  assert.deepEqual([c.rows[0].from, c.rows[0].to, c.rows[0].text.length, c.rows[0].ahn, c.rows[0].tableId, c.playersRoll], [6, 6, 300, undefined, undefined, undefined]);
});
