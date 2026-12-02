// Random tables: tables the GM writes in the Campaign library and rolls on during play (loot,
// rumors, names, street events, weather in the City). A table is a library entry of kind "table"
// (shared/library.ts), so it gets folders, search and sharing like any other entry, with its rows
// in the entry's `rolls`.
//
// A table rolls one die (d4 to d100), each row covering a range of it, or picks a row by weight.
// A row's result is any mix of text, an item from the item library with a count, Ahn, a library
// entry to open, and a roll on another table (nested rolls stop at MAX_ROLL_DEPTH).
//
// Rolling privately happens in the GM's browser and goes nowhere. Rolling for the table sends the
// finished roll to the host (the `tableRoll` action), which writes it in the log and shows it on the
// board. Players roll on shared tables only while "Players can roll on shared tables" is on, and
// only on tables the GM lets them; the host rolls for them (src/net/host.ts), so they can't pick
// their result.
import { rollDie } from "./id.ts";
import { newId } from "./id.ts";
import { log } from "./core.ts";
import { ActionError } from "./core.ts";
import { MAX_AHN, MAX_DEAL_COUNT } from "./rewards.ts";
import type { TableState } from "./types.ts";

export const TABLE_DICE = [4, 6, 8, 10, 12, 20, 100] as const;
export type TableDie = (typeof TABLE_DICE)[number] | "weighted";

export interface RollRow {
  id: string;
  /** The die results this row covers, from..to (dice tables). */
  from: number;
  to: number;
  /** How likely this row is against the others (weighted tables). */
  weight: number;
  /** What happens, in words. */
  text: string;
  /** An item from the item library, with its name as written (the library item may change). */
  itemId?: string;
  itemName?: string;
  count?: number;
  ahn?: number;
  /** A library entry the result points to (a handout, a person). */
  entryId?: string;
  /** Another table to roll on as well. */
  tableId?: string;
}

export interface RollTable {
  die: TableDie;
  rows: RollRow[];
  /** Players may roll on it from their phone (with the Game setting on and the table shared with them). */
  playersRoll?: boolean;
}

/** One roll on one table, with any rolls it led to on other tables. */
export interface RollResult {
  tableId: string;
  tableName: string;
  die: TableDie;
  /** The die result (weighted: the number picked out of the total weight). */
  roll: number;
  /** The row it landed on; missing when no row covers the roll. */
  row?: RollRow;
  nested: RollResult[];
  /** A table it should have rolled on was gone, or the rolls went too deep. */
  stopped?: "missing" | "depth";
}

/** What a roll for the table leaves on the table, for the board to show (and the log to hold). */
export interface TableRoll {
  id: string;
  /** Who rolled: the GM, or the player's name. */
  by: string;
  /** The player who rolled (missing: the GM). */
  uid?: string;
  /** "Loot (d20): 14 → 2 Bandage", then a line for each nested roll. */
  lines: string[];
  at: number;
}

export const MAX_ROWS = 100;
export const MAX_ROLL_DEPTH = 5;
export const ROW_TEXT_MAX = 300;
export const MAX_ROLL_LINES = MAX_ROLL_DEPTH * 4;

const whole = (n: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(n) || 0)));
const idOf = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "");

export function dieLabel(die: TableDie): string {
  return die === "weighted" ? "weighted" : `d${die}`;
}

/** The highest number on the die (weighted tables: the total weight). */
export function dieMax(t: Pick<RollTable, "die" | "rows">): number {
  return t.die === "weighted" ? t.rows.reduce((n, r) => n + Math.max(0, r.weight), 0) : t.die;
}

export function newRow(over: Partial<RollRow> = {}): RollRow {
  return { id: newId(), from: 1, to: 1, weight: 1, text: "", ...over };
}

export function newRollTable(die: TableDie = 6): RollTable {
  return { die, rows: spreadRows(die, Array.from({ length: die === "weighted" ? 3 : Math.min(die, 6) }, () => newRow())) };
}

export function cleanRow(raw: unknown): RollRow {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const from = whole(r.from, 1, 100);
  const out: RollRow = {
    id: idOf(r.id) || newId(),
    from,
    to: whole(r.to ?? from, from, 100),
    weight: whole(r.weight ?? 1, 0, 1000),
    text: String(r.text ?? "").slice(0, ROW_TEXT_MAX),
  };
  if (idOf(r.itemId)) Object.assign(out, { itemId: idOf(r.itemId), itemName: String(r.itemName ?? "Item").slice(0, 60) || "Item", count: whole(r.count ?? 1, 1, MAX_DEAL_COUNT) });
  const ahn = whole(r.ahn, 0, MAX_AHN);
  if (ahn) out.ahn = ahn;
  if (idOf(r.entryId)) out.entryId = idOf(r.entryId);
  if (idOf(r.tableId)) out.tableId = idOf(r.tableId);
  return out;
}

export function cleanRollTable(raw: unknown): RollTable {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const die: TableDie = r.die === "weighted" ? "weighted" : (TABLE_DICE as readonly number[]).includes(Number(r.die)) ? (Number(r.die) as TableDie) : 6;
  const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, MAX_ROWS).map(cleanRow);
  if (die !== "weighted") for (const row of rows) row.to = Math.min(row.to, die), (row.from = Math.min(row.from, row.to));
  return { die, rows, ...(r.playersRoll === true ? { playersRoll: true } : {}) };
}

/** Splits the die between the rows as evenly as it goes, in order (weighted tables: every weight 1). */
export function spreadRows(die: TableDie, rows: RollRow[]): RollRow[] {
  if (die === "weighted") return rows.map((r) => ({ ...r, weight: r.weight > 0 ? r.weight : 1 }));
  const n = rows.length;
  let at = 1;
  return rows.map((r, i) => {
    const size = Math.floor(die / n) + (i < die % n ? 1 : 0);
    const from = Math.min(at, die);
    const to = Math.max(from, Math.min(die, at + size - 1));
    at += size;
    return { ...r, from, to };
  });
}

/**
 * What's wrong with a table's ranges: numbers no row covers, numbers two rows cover, rows past the
 * die. Empty when every number on the die leads to exactly one row.
 */
export function rangeProblems(t: RollTable): string[] {
  if (!t.rows.length) return ["Add a row to roll on."];
  if (t.die === "weighted") return dieMax(t) > 0 ? [] : ["Give at least one row a weight above 0."];
  const die = t.die;
  const counts = new Array<number>(die + 1).fill(0);
  const out: string[] = [];
  for (const r of t.rows) {
    if (r.from > r.to) out.push(`A row runs backwards (${r.from}–${r.to}).`);
    for (let n = Math.max(1, r.from); n <= Math.min(die, r.to); n++) counts[n]++;
  }
  const runs = (want: (c: number) => boolean) => {
    const found: string[] = [];
    for (let n = 1; n <= die; n++) {
      if (!want(counts[n])) continue;
      let end = n;
      while (end + 1 <= die && want(counts[end + 1])) end++;
      found.push(end > n ? `${n}–${end}` : `${n}`);
      n = end;
    }
    return found;
  };
  const gaps = runs((c) => c === 0);
  const overlaps = runs((c) => c > 1);
  if (gaps.length) out.push(`No row for ${gaps.join(", ")}.`);
  if (overlaps.length) out.push(`More than one row for ${overlaps.join(", ")}: the first one wins.`);
  return out;
}

/** The row a die result lands on: the first that covers it (weighted: by running total). */
export function rowFor(t: RollTable, roll: number): RollRow | undefined {
  if (t.die !== "weighted") return t.rows.find((r) => roll >= r.from && roll <= r.to);
  let total = 0;
  for (const r of t.rows) {
    total += Math.max(0, r.weight);
    if (r.weight > 0 && roll <= total) return r;
  }
  return undefined;
}

export type TableLookup = (tableId: string) => { name: string; table: RollTable } | undefined;

/** Rolls on a table, and on any tables its result points to, up to MAX_ROLL_DEPTH deep. */
export function rollOn(lookup: TableLookup, tableId: string, roll: (sides: number) => number = rollDie, depth = 0): RollResult {
  const found = lookup(tableId);
  if (!found) return { tableId, tableName: "a table that's gone", die: 6, roll: 0, nested: [], stopped: "missing" };
  const t = found.table;
  const max = dieMax(t);
  const n = max > 0 ? roll(max) : 0;
  const row = n ? rowFor(t, n) : undefined;
  const result: RollResult = { tableId, tableName: found.name, die: t.die, roll: n, ...(row ? { row } : {}), nested: [] };
  if (row?.tableId) {
    if (depth + 1 >= MAX_ROLL_DEPTH) result.stopped = "depth";
    else result.nested.push(rollOn(lookup, row.tableId, roll, depth + 1));
  }
  return result;
}

/** Every table a roll on this one could lead to (its own id first), for loading them before rolling. */
export function tablesReached(lookup: TableLookup, tableId: string): string[] {
  const seen: string[] = [];
  const walk = (id: string, depth: number) => {
    if (seen.includes(id) || depth >= MAX_ROLL_DEPTH) return;
    seen.push(id);
    for (const r of lookup(id)?.table.rows ?? []) if (r.tableId) walk(r.tableId, depth + 1);
  };
  walk(tableId, 0);
  return seen;
}

/** A row's result in words: "A crate of tools · 2 Bandage · 50 Ahn". */
export function rowSummary(row: RollRow, entryName?: (id: string) => string | undefined): string {
  const parts = [
    row.text.trim(),
    row.itemId ? `${row.count ?? 1} ${row.itemName ?? "Item"}` : "",
    row.ahn ? `${row.ahn} Ahn` : "",
    row.entryId ? `see ${entryName?.(row.entryId) ?? "an entry"}` : "",
  ].filter(Boolean);
  return parts.join(" · ") || "Nothing";
}

/** The roll as lines for the log: the first one, then one per nested roll, indented. */
export function rollLines(result: RollResult, entryName?: (id: string) => string | undefined, depth = 0): string[] {
  const head =
    result.stopped === "missing"
      ? "The table it points to is gone."
      : `${result.tableName} (${dieLabel(result.die)}): ${result.roll} → ${result.row ? rowSummary(result.row, entryName) : "no row for that"}`;
  const lines = [depth ? `↳ ${head}` : head];
  for (const n of result.nested) lines.push(...rollLines(n, entryName, depth + 1));
  if (result.stopped === "depth") lines.push("↳ Stopped: too many tables in a row.");
  return lines.slice(0, MAX_ROLL_LINES);
}

/** The items and Ahn a roll turned up, across nested rolls, to hand out through the rewards code. */
export function rollLoot(result: RollResult): { items: { itemId: string; itemName: string; count: number }[]; ahn: number } {
  const items: { itemId: string; itemName: string; count: number }[] = [];
  let ahn = 0;
  const walk = (r: RollResult) => {
    if (r.row?.itemId) items.push({ itemId: r.row.itemId, itemName: r.row.itemName ?? "Item", count: r.row.count ?? 1 });
    ahn += r.row?.ahn ?? 0;
    r.nested.forEach(walk);
  };
  walk(result);
  return { items, ahn: Math.min(ahn, MAX_AHN) };
}

/**
 * The host writes a roll for the table in the log and leaves it on the table for the board to
 * show. `by`: who rolled. Lines are cleaned and capped: a GM's tab sends them already made.
 */
export function postTableRoll(table: TableState, raw: { lines?: unknown; by?: unknown; uid?: unknown }, now: number): TableRoll {
  const lines = (Array.isArray(raw.lines) ? raw.lines : [])
    .map((l) => String(l ?? "").replace(/\s+/g, " ").trim().slice(0, 400))
    .filter(Boolean)
    .slice(0, MAX_ROLL_LINES);
  if (!lines.length) throw new ActionError("Nothing to roll.");
  const by = String(raw.by ?? "GM").replace(/\s+/g, " ").trim().slice(0, 40) || "GM";
  const roll: TableRoll = { id: newId(), by, ...(typeof raw.uid === "string" && raw.uid ? { uid: raw.uid.slice(0, 128) } : {}), lines, at: now };
  log(table, `🎲 ${by} rolled on ${lines[0]}`);
  for (const l of lines.slice(1)) log(table, `  ${l}`);
  table.tableRoll = roll;
  return roll;
}

// ---- Starter tables ----

/** Example tables the GM can start from and change. */
export const STARTER_TABLES: { name: string; table: RollTable }[] = [
  {
    name: "Backstreets street events",
    table: {
      die: 6,
      rows: [
        "A Rat gang blocks the alley and asks for a toll.",
        "A Fixer office's runner drops a sealed letter and keeps running.",
        "The Night in the Backstreets is close: shutters slam all down the street.",
        "A street vendor sells skewers of something that isn't quite meat.",
        "Two Syndicate members argue loudly over a debt.",
        "Nothing happens. It's too quiet.",
      ].map((text, i) => ({ id: `s${i + 1}`, from: i + 1, to: i + 1, weight: 1, text })),
    },
  },
  {
    name: "Rumors in a bar",
    table: {
      die: 8,
      rows: [
        "A Wing is quietly buying up land in the district.",
        "Someone's been hiring Fixers and never paying them.",
        "The Index has a new Proxy in town.",
        "A Workshop is selling weapons it shouldn't have.",
        "A Finger's collectors were seen two streets over.",
        "Somebody found a door that wasn't there yesterday.",
        "The local Association is short-handed and taking requests cheap.",
        "Nobody remembers who owns this bar.",
      ].map((text, i) => ({ id: `r${i + 1}`, from: i + 1, to: i + 1, weight: 1, text })),
    },
  },
  {
    name: "Syndicate stash",
    table: {
      die: 20,
      rows: [
        { id: "l1", from: 1, to: 6, weight: 1, text: "Loose change and cigarettes.", ahn: 20 },
        { id: "l2", from: 7, to: 12, weight: 1, text: "A cash box, barely locked.", ahn: 80 },
        { id: "l3", from: 13, to: 17, weight: 1, text: "A ledger full of names and debts." },
        { id: "l4", from: 18, to: 19, weight: 1, text: "A bundle of notes wrapped in a Syndicate's colors.", ahn: 250 },
        { id: "l5", from: 20, to: 20, weight: 1, text: "A Workshop-made blade, still in its case." },
      ],
    },
  },
  {
    name: "Weather in the City",
    table: {
      die: "weighted",
      rows: [
        { id: "w1", from: 1, to: 1, weight: 5, text: "Grey and overcast." },
        { id: "w2", from: 1, to: 1, weight: 3, text: "Light rain." },
        { id: "w3", from: 1, to: 1, weight: 1, text: "Thick fog: you can't see past the next streetlight." },
        { id: "w4", from: 1, to: 1, weight: 1, text: "A clear night. The stars look wrong." },
      ],
    },
  },
];

/** A starter table, ready to save as a new entry (fresh row ids). */
export function starterTable(name: string): RollTable | undefined {
  const s = STARTER_TABLES.find((x) => x.name === name);
  return s ? { ...s.table, rows: s.table.rows.map((r) => ({ ...r, id: newId() })) } : undefined;
}
