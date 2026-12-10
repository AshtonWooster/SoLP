// Bulk import from a spreadsheet: paste a table (or open a .csv) of enemies, items or Pages and get
// them all at once. Columns are matched by name, in any order and any case; unknown columns are
// ignored and missing ones take the usual defaults. Every row is checked here, so the page can show
// what will be made, and which rows have problems, before anything is written.
import type { Dice, InventoryItem, ItemTemplate, NpcTemplate, Page } from "./character.ts";
import { ARCHETYPES, type Archetype, enemyFromTemplate } from "./enemyTemplates.ts";
import { newId } from "./id.ts";
import { cleanDie, cleanLibraryPage, DICE_KINDS, type LibraryPage, PAGE_TYPES, pageFromLibrary } from "./pageLibrary.ts";
import { blankNpc, cleanTemplate, RANKS, STARTING_RANK } from "./ruleset.ts";

export type CsvKind = "enemies" | "items" | "pages";
export const CSV_KINDS: { key: CsvKind; label: string }[] = [
  { key: "enemies", label: "Characters (enemies)" },
  { key: "items", label: "Items" },
  { key: "pages", label: "Pages" },
];

/** Most rows one import takes. */
export const CSV_MAX_ROWS = 500;
export const CSV_MAX_BYTES = 2 * 1024 * 1024;

/**
 * Split CSV (or tab-separated text pasted from a spreadsheet) into rows of cells. Quotes may wrap a
 * cell holding commas, line breaks or "" for a quote. Blank lines are dropped.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : firstLine.split(";").length > firstLine.split(",").length ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some((x) => x !== ""));
}

/** A header made comparable: "Max HP" → "maxhp", "Light cost" → "lightcost". */
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Each field's accepted column names. */
const COLUMNS: Record<CsvKind, Record<string, string[]>> = {
  pages: {
    name: ["name", "page", "pagename"],
    type: ["type", "pagetype", "range"],
    cost: ["cost", "light", "lightcost"],
    kind: ["kind", "basicorspecial", "rarity"],
    dice: ["dice", "die"],
    effect: ["effect", "text", "description", "onuse"],
    image: ["image", "art", "imageurl"],
  },
  items: {
    name: ["name", "item"],
    kind: ["kind", "type", "itemtype"],
    description: ["description", "text", "effect"],
    stacking: ["stacking", "stacks"],
    maxStack: ["maxstack", "stack", "stacksize"],
    usable: ["usable"],
    consumable: ["consumable"],
    uses: ["uses", "maxuses"],
    ammo: ["ammo"],
    dice: ["dice"],
    cost: ["cost", "light"],
    image: ["image", "art"],
  },
  enemies: {
    name: ["name", "character", "enemy"],
    rank: ["rank", "grade"],
    template: ["template", "archetype", "role"],
    fortitude: ["fortitude", "for"],
    prudence: ["prudence", "pru"],
    justice: ["justice", "jus"],
    temperance: ["temperance", "tem"],
    insight: ["insight"],
    thievery: ["thievery"],
    endurance: ["endurance"],
    intelligence: ["intelligence", "int"],
    charisma: ["charisma", "cha"],
    medicine: ["medicine", "med"],
    smithing: ["smithing"],
    maxHp: ["maxhp", "hp", "health", "maxhealth"],
    maxStagger: ["maxstagger", "stagger", "staggerresist"],
    maxSanity: ["maxsanity", "sanity"],
    maxLight: ["maxlight", "light"],
    slash: ["slash", "slashresist"],
    pierce: ["pierce", "pierceresist"],
    blunt: ["blunt", "bluntresist"],
    pages: ["pages", "deck"],
    color: ["color", "colour"],
    notes: ["notes", "note", "gmnotes"],
  },
};

/** Which column each field comes from, from the header row. Returns the fields found and the columns not used. */
export function mapHeader(kind: CsvKind, header: string[]): { fields: Record<string, number>; unused: string[] } {
  const fields: Record<string, number> = {};
  const unused: string[] = [];
  header.forEach((h, i) => {
    const k = key(h);
    const field = Object.entries(COLUMNS[kind]).find(([, names]) => names.includes(k))?.[0];
    if (field && fields[field] === undefined) fields[field] = i;
    else if (h) unused.push(h);
  });
  return { fields, unused };
}

const yes = (v: string | undefined) => /^(y|yes|true|1|x|✓)$/i.test(v ?? "");
const numOr = (v: string | undefined, d: number) => {
  const n = Number((v ?? "").replace(/[^0-9.+-]/g, ""));
  return v && Number.isFinite(n) ? n : d;
};

/**
 * Dice written the way people write them: "Slash 1d6+2; Block d4", "2 pierce d8+1", "counter evade d6".
 * Separated by ; or | or a new line. Throws with the part it couldn't read.
 */
export function parseDice(text: string): Dice[] {
  const out: Dice[] = [];
  for (const part of text.split(/[;|\n]+/).map((s) => s.trim()).filter(Boolean)) {
    const m = /^(?:(\d+)\s*[x×]?\s+)?(counter\s+)?([a-z]+)\s+(?:(\d+)?d(\d+))\s*([+-]\s*\d+)?$/i.exec(part);
    const kind = m?.[3].toLowerCase();
    if (!m || !DICE_KINDS.includes(kind as Dice["kind"])) throw new Error(`Couldn't read the dice "${part}". Write them like "Slash d6+2; Block d4".`);
    // "2 Pierce d8" and "Pierce 2d8" both mean two dice.
    const copies = Math.min(8, Math.max(1, Number(m[1] ?? m[4] ?? 1)));
    for (let i = 0; i < copies; i++) out.push(cleanDie({ kind, counter: !!m[2], sides: Number(m[5]), basePower: m[6] ? Number(m[6].replace(/\s/g, "")) : 0 }));
  }
  return out;
}

function pageType(v: string | undefined): Page["type"] {
  const k = key(v ?? "");
  if (!k) return "melee";
  const found = PAGE_TYPES.find((t) => key(t) === k) ?? (k.startsWith("mass") ? (k.includes("indiv") ? "massIndividual" : "massSummation") : undefined);
  if (!found) throw new Error(`"${v}" isn't a Page type (Melee, Ranged, Mass Summation, Mass Individual or Instant).`);
  return found;
}

export interface CsvRow<T> {
  /** The row's number in the sheet (the header is row 1). */
  line: number;
  value?: T;
  problem?: string;
}

export interface CsvResult<T> {
  rows: CsvRow<T>[];
  unused: string[];
  /** A sentence when the whole sheet can't be used (no name column, too many rows). */
  error?: string;
}

/** Library Pages by lowercase name, for an enemies sheet's "Pages" column. */
export type PagesByName = Map<string, LibraryPage>;

export function readCsv(kind: "pages", text: string): CsvResult<LibraryPage>;
export function readCsv(kind: "items", text: string): CsvResult<ItemTemplate>;
export function readCsv(kind: "enemies", text: string, pages?: PagesByName): CsvResult<NpcTemplate>;
export function readCsv(kind: CsvKind, text: string, pages?: PagesByName): CsvResult<LibraryPage | ItemTemplate | NpcTemplate>;
export function readCsv(kind: CsvKind, text: string, pages: PagesByName = new Map()): CsvResult<LibraryPage | ItemTemplate | NpcTemplate> {
  const [header, ...body] = parseCsv(text);
  if (!header) return { rows: [], unused: [], error: "The sheet is empty." };
  const { fields, unused } = mapHeader(kind, header);
  if (fields.name === undefined) return { rows: [], unused, error: 'The first row needs a "Name" column (and the other column names, like the template).' };
  if (body.length > CSV_MAX_ROWS) return { rows: [], unused, error: `That's ${body.length} rows; import up to ${CSV_MAX_ROWS} at a time.` };
  const rows = body.map((cells, i): CsvRow<LibraryPage | ItemTemplate | NpcTemplate> => {
    const get = (f: string) => (fields[f] === undefined ? undefined : cells[fields[f]]);
    const line = i + 2;
    try {
      if (!get("name")) throw new Error("It has no name.");
      if (kind === "pages") return { line, value: pageRow(get) };
      if (kind === "items") return { line, value: itemRow(get) };
      return { line, value: enemyRow(get, pages) };
    } catch (e) {
      return { line, problem: (e as Error).message };
    }
  });
  return { rows, unused };
}

type Get = (field: string) => string | undefined;

function pageRow(get: Get): LibraryPage {
  const kind = key(get("kind") ?? "");
  return cleanLibraryPage({
    name: get("name"),
    type: pageType(get("type")),
    cost: numOr(get("cost"), 0),
    kind: kind === "special" ? "special" : "basic",
    dice: parseDice(get("dice") ?? ""),
    effect: get("effect") ?? "",
    image: get("image"),
  });
}

function itemRow(get: Get): ItemTemplate {
  const k = key(get("kind") ?? "");
  const kind: InventoryItem["kind"] = k === "tool" || k === "usable" ? "tool" : k === "trinket" ? "trinket" : "item";
  const raw: Record<string, unknown> = {
    name: get("name"),
    kind,
    description: get("description") ?? "",
    stacking: yes(get("stacking")) || numOr(get("maxStack"), 1) > 1,
    maxStack: numOr(get("maxStack"), 1),
    usable: yes(get("usable")),
    ammo: yes(get("ammo")),
    image: get("image"),
  };
  const uses = numOr(get("uses"), 0);
  if (yes(get("consumable")) || uses > 0) Object.assign(raw, { consumable: true, maxUses: Math.max(1, uses) });
  if (kind === "tool") raw.page = { cost: numOr(get("cost"), 0), dice: parseDice(get("dice") ?? ""), effect: get("description") ?? "" };
  return cleanTemplate(raw)!;
}

function enemyRow(get: Get, pages: PagesByName): NpcTemplate {
  const rank = Math.round(numOr(get("rank"), STARTING_RANK));
  if (!RANKS.includes(rank)) throw new Error(`Rank ${get("rank")} isn't a Rank (9 to 1).`);
  const tmpl = key(get("template") ?? "");
  const arch = ARCHETYPES.find((a) => a.key === tmpl || key(a.label) === tmpl)?.key as Archetype | undefined;
  if (tmpl && !arch) throw new Error(`"${get("template")}" isn't a template (${ARCHETYPES.map((a) => a.label).join(", ")}).`);
  const t = arch ? enemyFromTemplate(rank, arch, get("name")) : { ...blankNpc(), name: (get("name") ?? "").slice(0, 120), rank };
  for (const s of ["fortitude", "prudence", "justice", "temperance"] as const) if (get(s)) t.primary[s] = Math.round(numOr(get(s), t.primary[s]));
  for (const s of ["insight", "thievery", "endurance", "intelligence", "charisma", "medicine", "smithing"] as const) if (get(s)) t.secondary[s] = Math.round(numOr(get(s), 0));
  for (const f of ["maxHp", "maxStagger", "maxSanity", "maxLight"] as const) if (get(f)) t.overrides[f] = Math.max(1, Math.round(numOr(get(f), 1)));
  if (get("slash") || get("pierce") || get("blunt")) {
    t.overrides.resistances = { slash: numOr(get("slash"), 1), pierce: numOr(get("pierce"), 1), blunt: numOr(get("blunt"), 1) };
  }
  const color = get("color") ?? "";
  if (/^#[0-9a-f]{6}$/i.test(color)) t.color = color;
  if (get("notes")) t.notes = `${get("notes")}${t.notes ? `\n\n${t.notes}` : ""}`.slice(0, 4000);
  const names = (get("pages") ?? "").split(/[;|\n]+/).map((s) => s.trim()).filter(Boolean);
  if (names.length) {
    // "Slash ×3; Guard": Pages from the Page library by name, with copies in the deck.
    const own: Page[] = [];
    const deck: NpcTemplate["deck"] = [];
    for (const n of names) {
      const m = /^(.*?)(?:\s*[x×]\s*(\d+))?$/i.exec(n)!;
      const lp = pages.get(m[1].trim().toLowerCase());
      if (!lp) throw new Error(`There's no Page called "${m[1].trim()}" in the Equipment library's saved Pages.`);
      const page = pageFromLibrary(lp);
      own.push(page);
      deck.push({ pageId: page.id, copies: page.kind === "special" ? 1 : Math.max(1, Number(m[2] ?? 1)) });
    }
    if (arch) {
      t.pages = own;
      t.deck = [...t.deck, ...deck];
    } else {
      t.pages = own;
      t.deck = deck;
    }
  }
  t.updatedAt = Date.now();
  return t;
}

/** A sheet to start from: the header and one example row, as CSV. */
export function csvTemplate(kind: CsvKind): string {
  const rows: Record<CsvKind, string[][]> = {
    pages: [
      ["Name", "Type", "Cost", "Kind", "Dice", "Effect"],
      ["Upward Swing", "Melee", "1", "Basic", "Slash d6+2; Block d4+1", "On Use: Gain 1 Strength next Scene"],
      ["Rain of Shots", "Mass Summation", "4", "Special", "Pierce 3d8+2", ""],
    ],
    items: [
      ["Name", "Kind", "Description", "Stacking", "Max stack", "Usable", "Consumable", "Uses", "Ammo", "Dice", "Cost"],
      ["Bandage", "Item", "Restore 5 Health.", "yes", "5", "yes", "yes", "1", "", "", ""],
      ["Throwing Knife", "Tool", "A quick throw.", "", "", "", "", "", "", "Pierce d4+1", "0"],
      ["9mm Rounds", "Item", "Ammo for pistols.", "yes", "30", "", "", "", "yes", "", ""],
    ],
    enemies: [
      ["Name", "Rank", "Template", "Fortitude", "Prudence", "Justice", "Temperance", "Max HP", "Slash", "Pierce", "Blunt", "Pages", "Notes"],
      ["Rat Gang Thug", "9", "Brute", "", "", "", "", "", "", "", "", "", "Hangs around the Backstreets."],
      ["Gate Warden", "6", "", "4", "2", "2", "4", "60", "1", "0.5", "1.5", "Upward Swing x4; Rain of Shots", ""],
    ],
  };
  return rows[kind].map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n") + "\n";
}

/** A fresh id for a new document (the page writes Pages under their own ids). */
export const csvDocId = () => newId();
