// Crafting (in every game since 12 December, when its Game setting went): the GM writes a recipe on an item in the item
// library, which makes that item a Schematic. A character holding a Schematic asks the GM to craft
// what it makes. The GM approves the request (and can change the target or add a bonus), then the
// player makes the Story Roll, and the recipe says what each result does: on a Fail, a Mixed result,
// a Success or a Masterwork, what is made and which materials and Ahn are spent.
//
// Costs nothing new in the database: the recipe rides on the Schematic's library item, which every
// phone already reads, and requests wait on the table (`table.crafts`), sent over WebRTC and saved
// with the table's autosave. Settling a craft writes the player's sheet once, like a popup reward.
//
// Equipment can break (also in every game): the GM marks a Weapon or Armor Broken on
// a sheet. Its Passives then do nothing until it's repaired, by the GM or with a repair recipe.
import type { Armor, Inventory, InventoryItem, ItemTemplate, Weapon } from "./character.ts";
import type { EngineContext } from "./combat.ts";
import { contestRankModifier, storyRoll, tokenRank } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { newId } from "./id.ts";
import { statLabel } from "./popups.ts";
import { sheetsOf, withItems, withoutItems } from "./rewards.ts";
import type { TableState } from "./types.ts";
import { activeMaterials, CRAFT_RESULT_LABELS, craftResult, outputName, type CraftLoss, type CraftMakes, type CraftRequest, type CraftResult, type Recipe, type RecipeMaterial } from "./recipe.ts";

export * from "./recipe.ts";

/** Requests kept on the table at once; the oldest finished ones go first. */
export const MAX_CRAFTS = 30;

const whole = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");

/** "Smithing or Engineering". */
export function statsLabel(r: Recipe): string {
  return r.stats.map(statLabel).join(" or ");
}

/** The GM's recipe on a library item: only items the GM made (not a player's) can be Schematics. */
export function recipeOf(t: ItemTemplate | undefined): Recipe | undefined {
  return t && !t.createdBy && t.pending !== true ? t.recipe : undefined;
}

/** How many of a material the inventory holds. `library` gives each item's tags. */
export function materialHeld(items: InventoryItem[], m: RecipeMaterial, library: (id: string) => ItemTemplate | undefined): number {
  return items.filter((i) => matches(i, m, library)).reduce((n, i) => n + i.count, 0);
}

function matches(i: InventoryItem, m: RecipeMaterial, library: (id: string) => ItemTemplate | undefined): boolean {
  if (m.itemId) return i.templateId === m.itemId;
  const tags = (i.templateId ? library(i.templateId)?.tags : undefined) ?? i.tags ?? [];
  return !!m.tag && tags.some((t) => t.toLowerCase() === m.tag!.toLowerCase());
}

/** What's missing to craft, as lines ("Scrap Metal 1/3", "250 Ahn"); empty when everything's there. */
export function missingFor(r: Recipe, sheet: { ahn: number; inventory: Inventory }, library: (id: string) => ItemTemplate | undefined, schematicId?: string): string[] {
  const items = sheet.inventory.items.filter((i) => i.id !== schematicId);
  const out = activeMaterials(r).flatMap((m) => {
    const have = materialHeld(items, m, library);
    return have >= m.count ? [] : [`${m.name || m.tag || "a material"} ${have}/${m.count}`];
  });
  if ((r.ahn ?? 0) > sheet.ahn) out.push(`${r.ahn} Ahn (you have ${sheet.ahn})`);
  return out;
}

/** The inventory with `lose` of each used-up material taken out (kept materials stay). */
export function spendMaterials(items: InventoryItem[], r: Recipe, lose: CraftLoss, library: (id: string) => ItemTemplate | undefined, schematicId?: string): InventoryItem[] {
  if (lose === "none") return items;
  let out = items;
  for (const m of activeMaterials(r)) {
    if (m.keep) continue;
    let left = lose === "half" ? Math.ceil(m.count / 2) : m.count;
    out = out.flatMap((i) => {
      if (left <= 0 || i.id === schematicId || !matches(i, m, library)) return [i];
      const n = Math.min(left, i.count);
      left -= n;
      return i.count > n ? [{ ...i, count: i.count - n }] : [];
    });
  }
  return out;
}

/** The character's Broken Weapons and Armor a repair recipe can fix. */
export function repairable(r: Recipe, gear: { weapons: Weapon[]; armor: Armor | null }): (Weapon | Armor)[] {
  if (r.output.kind !== "repair") return [];
  const what = r.output.what;
  return [...(what !== "armor" ? gear.weapons : []), ...(what !== "weapon" && gear.armor ? [gear.armor] : [])].filter((e) => e.broken === true);
}

// ---- The table's requests ----

function nameOf(table: TableState, uid: string, fallback: string): string {
  return Object.values(table.tokens).find((t) => t.ownerId === uid && t.side === "player")?.name || fallback;
}

function findCraft(table: TableState, id: unknown): CraftRequest {
  const c = table.crafts?.find((x) => x.id === String(id));
  if (!c) throw new ActionError("That crafting request is gone.");
  return c;
}

/** The Schematic and its recipe, checked against the player's sheet as it is now. */
function schematic(uid: string, schematicId: string, ctx: EngineContext | undefined) {
  const sheets = sheetsOf(ctx);
  const sheet = sheets.sheet(uid);
  if (!sheet) throw new ActionError("Make a character first.");
  const item = sheet.inventory.items.find((i) => i.id === schematicId);
  if (!item) throw new ActionError("That Schematic isn't in the inventory any more.");
  const template = item.templateId ? sheets.item(item.templateId) : undefined;
  const recipe = recipeOf(template);
  if (!template || !recipe) throw new ActionError(`${item.name || "That item"} isn't a Schematic your GM made.`);
  return { sheets, sheet, item, template, recipe };
}

function checkRepair(recipe: Recipe, repairId: string | undefined, gear: { weapons: Weapon[]; armor: Armor | null } | undefined) {
  if (recipe.output.kind !== "repair") return undefined;
  const broken = gear ? repairable(recipe, gear) : [];
  if (!broken.length) throw new ActionError("Nothing of yours that this repairs is Broken.");
  const target = broken.find((e) => e.id === repairId) ?? (broken.length === 1 && !repairId ? broken[0] : undefined);
  if (!target) throw new ActionError("Pick the Weapon or Armor to repair.");
  return target;
}

/** Keeps the newest requests, dropping finished ones first. */
function trim(table: TableState) {
  const all = table.crafts ?? [];
  let over = all.length - MAX_CRAFTS;
  table.crafts = all.filter((c) => !(over > 0 && (c.state === "done" || c.state === "declined") && over--));
  if (table.crafts.length > MAX_CRAFTS) table.crafts = table.crafts.slice(-MAX_CRAFTS);
  if (!table.crafts.length) delete table.crafts;
}

/** A player asks the GM to craft from a Schematic they hold. Nothing is spent yet. */
export function requestCraft(table: TableState, actor: Actor, a: { itemId?: unknown; repairId?: unknown }, ctx: EngineContext | undefined): CraftRequest {
  const schematicId = String(a.itemId ?? "");
  const { sheets, sheet, template, recipe } = schematic(actor.uid, schematicId, ctx);
  if ((table.crafts ?? []).some((c) => c.uid === actor.uid && c.schematicId === schematicId && (c.state === "asked" || c.state === "approved"))) {
    throw new ActionError("You've already asked to craft this.");
  }
  if (recipe.output.kind === "item" && !sheets.item(recipe.output.itemId)) throw new ActionError("Your GM hasn't finished this recipe: what it makes isn't in the item library.");
  const missing = missingFor(recipe, sheet, sheets.item, schematicId);
  if (missing.length) throw new ActionError(`You still need ${missing.join(", ")}.`);
  const target = checkRepair(recipe, a.repairId ? String(a.repairId) : undefined, sheet.gear);
  const who = nameOf(table, actor.uid, actor.displayName);
  const req: CraftRequest = {
    id: newId(),
    uid: actor.uid,
    who,
    schematicId,
    templateId: sheet.inventory.items.find((i) => i.id === schematicId)!.templateId!,
    name: target ? `Repair ${target.name || "gear"}` : outputName(recipe),
    state: "asked",
    at: ctx?.now?.() ?? Date.now(),
  };
  if (target) req.repairId = target.id;
  table.crafts = [...(table.crafts ?? []), req];
  trim(table);
  log(table, `${who} asks to craft ${req.name} from ${template.name || "a Schematic"}.`);
  return req;
}

/** The GM approves a request, with another target or a bonus if they like, so the player can roll. */
export function approveCraft(table: TableState, a: { craftId?: unknown; need?: unknown; bonus?: unknown; note?: unknown }): void {
  const c = findCraft(table, a.craftId);
  if (c.state !== "asked") throw new ActionError("That request isn't waiting for you.");
  c.state = "approved";
  if (a.need !== undefined && a.need !== null && a.need !== "") c.need = whole(a.need, 1, 40, 12);
  const bonus = whole(a.bonus, -20, 20, 0);
  if (bonus) c.bonus = bonus;
  const note = str(a.note, 300).trim();
  if (note) c.note = note;
  log(table, `The GM approves ${c.who}'s crafting: ${c.name}. Roll when ready.`);
}

/** The GM turns a request down, with a note if they like. */
export function declineCraft(table: TableState, a: { craftId?: unknown; note?: unknown }): void {
  const c = findCraft(table, a.craftId);
  if (c.state !== "asked" && c.state !== "approved") throw new ActionError("That request is already settled.");
  c.state = "declined";
  const note = str(a.note, 300).trim();
  if (note) c.note = note;
  log(table, `The GM declines ${c.who}'s crafting: ${c.name}.`);
}

/** Takes a finished request off the table: the player's own, or any for the GM. A waiting one is declined instead. */
export function dismissCraft(table: TableState, actor: Actor, craftId: unknown): boolean {
  const c = findCraft(table, craftId);
  if (actor.role !== "gm" && c.uid !== actor.uid) throw new ActionError("That isn't your request.");
  if (actor.role !== "gm" && c.state === "approved") throw new ActionError("Roll for it first.");
  table.crafts = table.crafts!.filter((x) => x !== c);
  if (!table.crafts.length) delete table.crafts;
  return true;
}

/**
 * The player makes the approved Story Roll, and the recipe settles it on their sheet: materials and
 * Ahn spent as the result says, and what it makes added (a copy of the Weapon or Armor, the item, or
 * the repair). Everything is checked again first, so a roll never happens that can't be settled.
 */
export function rollCraft(table: TableState, actor: Actor, a: { craftId?: unknown; stat?: unknown }, ctx: EngineContext | undefined): CraftResult {
  const c = findCraft(table, a.craftId);
  if (c.uid !== actor.uid) throw new ActionError("That isn't your request.");
  if (c.state !== "approved") throw new ActionError(c.state === "asked" ? "Wait for your GM to approve it." : "You've already rolled for this.");
  const { sheets, sheet, recipe } = schematic(actor.uid, c.schematicId, ctx);
  const stat = String(a.stat ?? recipe.stats[0] ?? "").toLowerCase();
  if (!recipe.stats.includes(stat)) throw new ActionError(`Roll ${statsLabel(recipe)}.`);
  const missing = missingFor(recipe, sheet, sheets.item, c.schematicId);
  if (missing.length) throw new ActionError(`You still need ${missing.join(", ")}.`);
  const target = recipe.output.kind === "repair" ? checkRepair(recipe, c.repairId, sheet.gear) : undefined;
  const token = Object.values(table.tokens).find((t) => t.ownerId === actor.uid && t.side === "player");
  if (!token) throw new ActionError("You need a token on the table to roll.");

  // Work out every result's sheet first, so a full inventory is caught before the dice are rolled.
  const plans = Object.fromEntries((["fail", "mixed", "success", "masterwork"] as CraftResult[]).map((r) => [r, plan(r, recipe, c, sheet, sheets.item, target)]));
  const blocked = Object.values(plans).find((p) => p.error);
  if (blocked?.error) throw new ActionError(blocked.error);

  const rankPenalty = recipe.rank !== undefined ? Math.min(0, contestRankModifier(tokenRank(token, ctx), recipe.rank)) : 0;
  const total = storyRoll(table, actor, token, stat, ctx, (c.bonus ?? 0) + rankPenalty);
  const result = craftResult(recipe, total, c.need ?? recipe.need);
  const p = plans[result];
  sheets.save(actor.uid, p.change);
  Object.assign(c, { state: "done", stat, total, result, outcome: p.line });
  log(table, `${c.who}'s crafting (${CRAFT_RESULT_LABELS[result]}): ${p.line}`);
  return result;
}

interface Plan {
  change: { ahn?: number; items?: InventoryItem[]; weapons?: Weapon[]; armor?: Armor | null };
  line: string;
  error?: string;
}

/** What one result does to the sheet, without saving it. */
function plan(
  result: CraftResult,
  r: Recipe,
  c: CraftRequest,
  sheet: NonNullable<ReturnType<NonNullable<EngineContext["sheets"]>["sheet"]>>,
  library: (id: string) => ItemTemplate | undefined,
  repairTarget: Weapon | Armor | undefined,
): Plan {
  if (result === "mixed" && !r.mixed) result = "fail";
  if (result === "masterwork" && r.masterworkFrom === undefined) result = "success";
  const spec =
    result === "fail" ? { makes: "nothing" as CraftMakes, lose: r.fail.lose, ahn: r.fail.ahn } : result === "mixed" ? r.mixed! : { makes: "item" as CraftMakes, lose: "all" as CraftLoss, ahn: true };
  const quality = spec.makes === "flawed" ? "flawed" : result === "masterwork" ? "masterwork" : "plain";
  let items = spendMaterials(sheet.inventory.items, r, spec.lose, library, c.schematicId);
  const change: Plan["change"] = {};
  const spent: string[] = [];
  if (spec.lose !== "none" && activeMaterials(r).some((m) => !m.keep)) spent.push(spec.lose === "half" ? "half the materials" : "the materials");
  if (spec.ahn && r.ahn) {
    change.ahn = Math.max(0, sheet.ahn - r.ahn);
    spent.push(`${r.ahn} Ahn`);
  }
  let made = "";
  if (spec.makes !== "nothing") {
    if (r.oneUse) items = items.flatMap((i) => (i.id !== c.schematicId ? [i] : i.count > 1 ? [{ ...i, count: i.count - 1 }] : []));
    const o = r.output;
    if (o.kind === "item") {
      const alt = quality === "flawed" ? r.flawed : quality === "masterwork" ? r.masterwork : undefined;
      const itemId = alt?.itemId || o.itemId;
      const count = o.count + (quality === "masterwork" ? (r.masterwork?.extra ?? 0) : 0);
      const t = library(itemId);
      if (!t) return { change, line: "", error: `${alt?.itemName || o.name || "What it makes"} is no longer in the item library.` };
      const added = withItems({ ...sheet.inventory, items }, itemId, t, count);
      if ("error" in added) return { change, line: "", error: `No room for what it makes: ${added.error}` };
      items = added.items;
      made = `${count > 1 ? `${count} ` : ""}${t.name || "an item"}`;
    } else if (o.kind === "weapon" || o.kind === "armor") {
      const passive = quality === "flawed" ? r.flawed?.passive : quality === "masterwork" ? r.masterwork?.passive : undefined;
      const base = o.kind === "weapon" ? o.weapon : o.armor;
      const suffix = quality === "flawed" ? " (Flawed)" : quality === "masterwork" ? " (Masterwork)" : "";
      const copy = { ...structuredClone(base), id: newId(), name: `${base.name || (o.kind === "weapon" ? "Weapon" : "Armor")}${suffix}` };
      copy.passives = [...copy.passives.map((x) => ({ ...x, id: newId() })), ...(passive ? [{ ...passive, id: newId() }] : [])];
      copy.pages = copy.pages.map((pg) => ({ ...pg, id: newId(), dice: pg.dice.map((d) => ({ ...d, id: newId() })) }));
      const gear = sheet.gear ?? { weapons: [], armor: null };
      if (o.kind === "weapon") change.weapons = [...gear.weapons, copy as Weapon];
      else change.armor = copy as Armor;
      made = copy.name + (o.kind === "armor" && gear.armor ? ` (in place of ${gear.armor.name || "their Armor"})` : "");
    } else if (repairTarget) {
      const gear = sheet.gear ?? { weapons: [], armor: null };
      if (gear.armor?.id === repairTarget.id) change.armor = { ...gear.armor, broken: false };
      else change.weapons = gear.weapons.map((w) => (w.id === repairTarget.id ? { ...w, broken: false } : w));
      made = `${repairTarget.name || "the gear"} is repaired`;
    }
  }
  if (items !== sheet.inventory.items) change.items = items;
  const line = [made ? (r.output.kind === "repair" ? made : `Made ${made}`) : "Nothing is made", spent.length ? `spent ${spent.join(" and ")}` : "nothing is spent"].join("; ") + ".";
  return { change, line };
}


// ---- Schematic fragments ----

/** A player's fragments of each Schematic they're collecting: how many they have and need, by the Schematic's library id. */
export function fragmentProgress(items: InventoryItem[], library: (id: string) => ItemTemplate | undefined): { schematicId: string; have: number; need: number; name: string }[] {
  const out = new Map<string, { schematicId: string; have: number; need: number; name: string }>();
  for (const i of items) {
    const t = i.templateId ? library(i.templateId) : undefined;
    if (!t?.fragmentOf || t.createdBy) continue;
    const row = out.get(t.fragmentOf) ?? { schematicId: t.fragmentOf, have: 0, need: t.fragments ?? 3, name: t.name };
    row.have += i.count;
    row.need = Math.max(row.need, t.fragments ?? 3);
    out.set(t.fragmentOf, row);
  }
  return [...out.values()];
}

/** A player combines enough fragments into their Schematic: the fragments go, the Schematic arrives. */
export function combineFragments(table: TableState, actor: Actor, a: { templateId?: unknown }, ctx: EngineContext | undefined): void {
  const sheets = sheetsOf(ctx);
  const sheet = sheets.sheet(actor.uid);
  if (!sheet) throw new ActionError("Make a character first.");
  const schematicId = String(a.templateId ?? "");
  const schematic = sheets.item(schematicId);
  if (!schematic) throw new ActionError("That Schematic isn't in the item library any more.");
  const row = fragmentProgress(sheet.inventory.items, (id) => sheets.item(id)).find((r) => r.schematicId === schematicId);
  if (!row || row.have < row.need) throw new ActionError(`You need ${row?.need ?? 3} fragments and have ${row?.have ?? 0}.`);
  let items = sheet.inventory.items;
  let left = row.need;
  for (const i of sheet.inventory.items) {
    const t = i.templateId ? sheets.item(i.templateId) : undefined;
    if (left <= 0 || t?.fragmentOf !== schematicId) continue;
    const r = withoutItems(items, i.templateId!, left);
    items = r.items;
    left -= r.taken;
  }
  const added = withItems({ ...sheet.inventory, items }, schematicId, schematic, 1);
  if ("error" in added) throw new ActionError(added.error);
  sheets.save(actor.uid, { items: added.items });
  const who = Object.values(table.tokens).find((t) => t.ownerId === actor.uid && t.side === "player")?.name || actor.displayName;
  log(table, `${who} pieces together ${schematic.name || "a Schematic"} from ${row.need} fragments.`);
}
