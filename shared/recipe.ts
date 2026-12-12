// Recipes (Game setting "Crafting", shared/crafting.ts): what one is, and how a saved one is cleaned.
// Kept apart from crafting.ts, with nothing but types imported, so the item library's cleaning
// (cleanTemplate in shared/ruleset.ts) can use it.
import type { Armor, Character, Passive, Weapon } from "./character.ts";
import { newId } from "./id.ts";
import type { GameDoc, TableState } from "./types.ts";

/** How much of the materials a result uses up. "half" is half of each, rounded up. */
export type CraftLoss = "all" | "half" | "none";
export const CRAFT_LOSSES: { key: CraftLoss; label: string }[] = [
  { key: "all", label: "all the materials" },
  { key: "half", label: "half the materials" },
  { key: "none", label: "none of the materials" },
];

/** What a Mixed result makes: the item, its Flawed version, or nothing. */
export type CraftMakes = "item" | "flawed" | "nothing";

/** One material a recipe asks for: a library item, or any item with a tag. */
export interface RecipeMaterial {
  /** A library item (its template id). */
  itemId?: string;
  /** Or any item whose library item has this tag ("Metal"). */
  tag?: string;
  /** The item's name when the GM picked it, or the tag. */
  name: string;
  count: number;
  /** Needed but not used up (a tool, a mould, a catalyst). */
  keep?: boolean;
}

/** What a recipe makes. A Weapon or Armor is copied in from the Equipment library when the GM picks it. */
export type RecipeOutput =
  | { kind: "item"; itemId: string; name: string; count: number }
  | { kind: "weapon"; weapon: Weapon }
  | { kind: "armor"; armor: Armor }
  /** Fixes one of the character's Broken Weapons or Armor (Game setting "Equipment can break"). */
  | { kind: "repair"; what: "weapon" | "armor" | "any" };

export interface Recipe {
  output: RecipeOutput;
  materials: RecipeMaterial[];
  /** Ahn it costs. */
  ahn?: number;
  /** The Stats the player may roll (one or more, primary or secondary). */
  stats: string[];
  /** A Success at this total or higher (the rulebook's 12 by default). */
  need: number;
  /** A Mixed result from this total up to `need − 1`. Missing: anything under `need` fails. */
  mixedFrom?: number;
  /** A Masterwork at this total or higher. Missing: no Masterwork. */
  masterworkFrom?: number;
  /** The recipe's Rank: a character of a weaker Rank rolls with the Contest penalty (Act 7). */
  rank?: number;
  /** On a Fail: how much of the materials is lost, and whether the Ahn is spent. */
  fail: { lose: CraftLoss; ahn: boolean };
  /** On a Mixed result (with mixedFrom set): what's made, how much is lost, and whether the Ahn is spent. */
  mixed?: { makes: CraftMakes; lose: CraftLoss; ahn: boolean };
  /** A Flawed result: an item recipe makes this other item instead; a Weapon or Armor gets this Passive (a Negative Passive). */
  flawed?: { itemId?: string; itemName?: string; passive?: Passive };
  /** A Masterwork: an item recipe makes this other item, or `extra` more; a Weapon or Armor gets this Passive. */
  masterwork?: { itemId?: string; itemName?: string; extra?: number; passive?: Passive };
  /** The Schematic is used up when the craft makes something (a one-off). */
  oneUse?: boolean;
  /** A line for the player ("Needs a forge"). */
  note?: string;
}

export type CraftResult = "fail" | "mixed" | "success" | "masterwork";
export const CRAFT_RESULT_LABELS: Record<CraftResult, string> = { fail: "Fail", mixed: "Mixed", success: "Success", masterwork: "Masterwork" };

/** A player's request to craft, waiting on the table (`table.crafts`). */
export interface CraftRequest {
  id: string;
  /** The player (user id) and their character's name. */
  uid: string;
  who: string;
  /** The Schematic in their inventory (its inventory id) and its library item. */
  schematicId: string;
  templateId: string;
  /** What it makes, by name, when asked. */
  name: string;
  /** A repair: the Weapon or Armor (its id) to fix. */
  repairId?: string;
  /** asked: waiting for the GM. approved: the player may roll. done: rolled and settled. declined: the GM said no. */
  state: "asked" | "approved" | "done" | "declined";
  at: number;
  /** The GM's changes when approving: another target to beat, and a bonus (or penalty) on the roll. */
  need?: number;
  bonus?: number;
  /** The GM's note to the player. */
  note?: string;
  /** Once rolled. */
  stat?: string;
  total?: number;
  result?: CraftResult;
  /** What happened, in a line ("Made Hookline Harpoon (Flawed)"). */
  outcome?: string;
}

export const MAX_RECIPE_MATERIALS = 8;
export const MAX_RECIPE_COUNT = 20;

// ---- Cleaning a recipe the GM saved ----

const whole = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const loss = (v: unknown, d: CraftLoss): CraftLoss => (v === "all" || v === "half" || v === "none" ? v : d);

function cleanPassive(raw: unknown): Passive | undefined {
  const r = obj(raw);
  const name = str(r.name, 120).trim();
  if (!name) return undefined;
  const p: Passive = { id: str(r.id, 40) || newId(), name, cost: whole(r.cost, -99, 99, 0), description: str(r.description, 4000) };
  const effectId = str(r.effectId, 80);
  if (effectId) p.effectId = effectId;
  return p;
}

/** Tags on an item: trimmed, distinct, at most 8. */
export function cleanTags(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const tags = [...new Set(raw.map((x) => str(x, 40).trim()).filter(Boolean))].slice(0, 8);
  return tags.length ? tags : undefined;
}

function cleanOutput(raw: unknown): RecipeOutput | undefined {
  const r = obj(raw);
  if (r.kind === "repair") return { kind: "repair", what: r.what === "weapon" || r.what === "armor" ? r.what : "any" };
  if (r.kind === "weapon" || r.kind === "armor") {
    // A copy of the GM's Equipment library entry, as the Equipment library cleaned it. Only the GM
    // writes library items, and only the GM's recipes work, so it's kept as it is, less the library's
    // own fields and any Broken mark.
    const e = obj(r.kind === "weapon" ? r.weapon : r.armor);
    if (!Array.isArray(e.passives) || !Array.isArray(e.pages)) return undefined;
    const { broken: _b, kind: _k, updatedAt: _u, credit: _c, ...gear } = structuredClone(e) as Record<string, unknown>;
    if (typeof gear.id !== "string" || !gear.id) gear.id = newId();
    if (typeof gear.name !== "string") gear.name = "";
    if (typeof gear.description !== "string") gear.description = "";
    return r.kind === "weapon" ? { kind: "weapon", weapon: { hands: 1, ...gear } as unknown as Weapon } : { kind: "armor", armor: gear as unknown as Armor };
  }
  if (r.kind !== "item") return undefined;
  // An item not picked yet is kept for the editor; it can't be crafted until it is.
  const itemId = str(r.itemId, 80);
  return { kind: "item", itemId, name: str(r.name, 120), count: whole(r.count, 1, MAX_RECIPE_COUNT, 1) };
}

/** A recipe with known fields only, each in range; undefined when it makes nothing. */
export function cleanRecipe(raw: unknown): Recipe | undefined {
  const r = obj(raw);
  const output = cleanOutput(r.output);
  if (!output) return undefined;
  const stats = [...new Set((Array.isArray(r.stats) ? r.stats : []).map((s) => String(s).toLowerCase().slice(0, 40)).filter((s) => /^[a-z]+$/.test(s)))].slice(0, 4);
  const need = whole(r.need, 1, 40, 12);
  const out: Recipe = {
    output,
    materials: (Array.isArray(r.materials) ? r.materials : []).slice(0, MAX_RECIPE_MATERIALS).flatMap((m): RecipeMaterial[] => {
      const x = obj(m);
      // A material still being picked (no item or tag yet) is kept for the editor; crafting skips it.
      const byTag = typeof x.tag === "string";
      if (!byTag && typeof x.itemId !== "string") return [];
      const tag = str(x.tag, 40).trim();
      const mat: RecipeMaterial = { ...(byTag ? { tag } : { itemId: str(x.itemId, 80) }), name: str(x.name, 120) || tag, count: whole(x.count, 1, MAX_RECIPE_COUNT, 1) };
      if (x.keep === true) mat.keep = true;
      return [mat];
    }),
    stats: stats.length ? stats : ["smithing"],
    need,
    fail: { lose: loss(obj(r.fail).lose, "all"), ahn: obj(r.fail).ahn === true },
  };
  const ahn = whole(r.ahn, 0, 9_999_999, 0);
  if (ahn) out.ahn = ahn;
  if (r.mixedFrom !== undefined && r.mixedFrom !== null) {
    // A Mixed band needs room under the target: one that starts at or above it is dropped.
    const from = whole(r.mixedFrom, 1, 40, need);
    if (from < need) {
      out.mixedFrom = from;
      const m = obj(r.mixed);
      out.mixed = { makes: m.makes === "flawed" || m.makes === "nothing" ? m.makes : "item", lose: loss(m.lose, "all"), ahn: m.ahn !== false };
    }
  }
  if (r.masterworkFrom !== undefined && r.masterworkFrom !== null) out.masterworkFrom = whole(r.masterworkFrom, need + 1, 60, need + 8);
  const rank = Number(r.rank);
  if (Number.isInteger(rank) && rank >= 1 && rank <= 9) out.rank = rank;
  const fl = obj(r.flawed);
  const flawed: NonNullable<Recipe["flawed"]> = {};
  if (output.kind === "item" && str(fl.itemId, 80)) Object.assign(flawed, { itemId: str(fl.itemId, 80), itemName: str(fl.itemName, 120) });
  const flawedPassive = output.kind === "weapon" || output.kind === "armor" ? cleanPassive(fl.passive) : undefined;
  if (flawedPassive) flawed.passive = flawedPassive;
  if (Object.keys(flawed).length) out.flawed = flawed;
  // A Mixed result that makes the Flawed version needs one; without it, it makes the item.
  if (out.mixed?.makes === "flawed" && !out.flawed) out.mixed.makes = "item";
  if (out.masterworkFrom !== undefined && output.kind !== "repair") {
    const mw = obj(r.masterwork);
    const masterwork: NonNullable<Recipe["masterwork"]> = {};
    if (output.kind === "item") {
      if (str(mw.itemId, 80)) Object.assign(masterwork, { itemId: str(mw.itemId, 80), itemName: str(mw.itemName, 120) });
      const extra = whole(mw.extra, 0, MAX_RECIPE_COUNT, 0);
      if (extra) masterwork.extra = extra;
    } else {
      const p = cleanPassive(mw.passive);
      if (p) masterwork.passive = p;
    }
    if (Object.keys(masterwork).length) out.masterwork = masterwork;
  }
  if (r.oneUse === true) out.oneUse = true;
  const note = str(r.note, 300).trim();
  if (note) out.note = note;
  return out;
}

/** A new recipe: makes what it's given, rolled with Smithing, a Success on 12 (Act 7), a Mixed result on 10–11. */
export function blankRecipe(output: RecipeOutput): Recipe {
  return { output, materials: [], stats: ["smithing"], need: 12, mixedFrom: 10, mixed: { makes: "item", lose: "all", ahn: true }, fail: { lose: "half", ahn: false } };
}

// ---- Reading a recipe ----

/** What a recipe makes, by name. */
export function outputName(r: Recipe): string {
  const o = r.output;
  if (o.kind === "item") return `${o.count > 1 ? `${o.count} ` : ""}${o.name || "an item"}`;
  if (o.kind === "weapon") return o.weapon.name || "a Weapon";
  if (o.kind === "armor") return o.armor.name || "Armor";
  return o.what === "weapon" ? "Repair a Weapon" : o.what === "armor" ? "Repair Armor" : "Repair a Weapon or Armor";
}

/** The result a total gives on a recipe, with the GM's target if they changed it. */
export function craftResult(r: Recipe, total: number, need = r.need): CraftResult {
  const shift = need - r.need;
  if (r.masterworkFrom !== undefined && total >= r.masterworkFrom + shift) return "masterwork";
  if (total >= need) return "success";
  if (r.mixedFrom !== undefined && total >= r.mixedFrom + shift) return "mixed";
  return "fail";
}


/** A player's phone gets only their own requests. */
export function craftsFor(table: TableState, uid: string | undefined): CraftRequest[] | undefined {
  const mine = uid ? (table.crafts ?? []).filter((c) => c.uid === uid) : [];
  return mine.length ? mine : undefined;
}

// ---- Equipment can break ----

/** The character as combat plays it while "Equipment can break" is on: Broken gear's Passives do nothing. */
export function withoutBrokenPassives<T extends Pick<Character, "weapons" | "armor">>(c: T): T {
  if (!c.weapons?.some((w) => w.broken) && !c.armor?.broken) return c;
  return {
    ...c,
    weapons: (c.weapons ?? []).map((w) => (w.broken ? { ...w, passives: [] } : w)),
    armor: c.armor?.broken ? { ...c.armor, passives: [] } : c.armor,
  };
}


// ---- Settings ----

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function craftingOn(_game?: GameDoc): boolean {
  return true;
}

/** Always on now (shared/gameSettings.ts RETIRED_SETTINGS), whatever a saved game holds. */
export function equipmentBreaksOn(_game?: GameDoc): boolean {
  return true;
}


/** The materials a craft checks: the ones with an item or a tag picked. */
export function activeMaterials(r: Recipe): RecipeMaterial[] {
  return r.materials.filter((m) => !!(m.itemId || m.tag));
}
