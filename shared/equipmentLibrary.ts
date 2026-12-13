// The Equipment library: every Weapon and Armor in the game in one place. Two kinds of entry:
//
// - Library equipment the GM keeps for the game (games/{gameId}/equipment/{id}), made there or
//   imported from a file. Only the GM reads or writes it (firestore.rules). Each is one small doc.
// - Equipment already on a character, the GM's (games/{id}/enemies) or a player's
//   (games/{id}/characters). Editing it there writes straight back to that character, so nothing is
//   copied and nothing is migrated: characters keep their equipment exactly where it was.
//
// Files: the tab's own export ("solp-equipment", plain JSON) and any .solp package or older export
// (shared/packageZip.ts), whose characters' Weapons and Armor are offered to add to the library.
import { cleanSetName } from "./sets.ts";
import type { Armor, Character, Dice, Equipment, NpcTemplate, Page, Passive, ResistanceSet, Weapon, WeaponCategory, WeaponProperty, WeaponStyle } from "./character.ts";
import { resistancesOrNormal } from "./armorRank.ts";
import { keepCredit } from "./credit.ts";
import { newId } from "./id.ts";
import { cleanLibraryPage } from "./pageLibrary.ts";
import { FILE_REF, type SolpPackage } from "./packages.ts";
import { cloneEquipment, MAX_WEAPON_RANGE, RANKS, WEAPON_PROPERTIES, WEAPON_STYLES } from "./ruleset.ts";

export type EquipmentKind = "weapon" | "armor";
export type LibraryEquipment = ((Weapon & { kind: "weapon" }) | (Armor & { kind: "armor" })) & {
  updatedAt: number;
  /** "From the Workshop, by …" on a copy imported from a Workshop package (shared/credit.ts). */
  credit?: string;
};

export const EQUIPMENT_FORMAT = "solp-equipment";
export const EQUIPMENT_NAME_MAX = 120;
export const EQUIPMENT_TEXT_MAX = 4000;
export const MAX_EQUIPMENT_PAGES = 30;
export const MAX_EQUIPMENT_PASSIVES = 20;
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;

const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v));
  return v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const cleanId = (v: unknown) => (typeof v === "string" && ID_RE.test(v) ? v : newId());

/** Whether something read from a file or a character is a Weapon (Armor has resistances instead of hands). */
export const isWeapon = (e: Weapon | Armor): e is Weapon => "hands" in e;

function cleanPassive(raw: unknown): Passive {
  const r = obj(raw);
  const p: Passive = { id: cleanId(r.id), name: str(r.name, EQUIPMENT_NAME_MAX), cost: int(r.cost, 0, 99, 1), description: str(r.description, EQUIPMENT_TEXT_MAX) };
  const effectId = str(r.effectId, 80);
  if (effectId) p.effectId = effectId;
  return p;
}

/** A Page as kept on library equipment: the Page library's checks, without the library's own fields. */
function cleanPage(raw: unknown, fileRefs: boolean): Page {
  const { updatedAt: _u, credit: _c, ...page } = cleanLibraryPage(raw);
  // cleanLibraryPage names an unnamed Page "New Page"; on equipment an empty name stays empty.
  if (!str(obj(raw).name, 1).trim()) page.name = "";
  // Art inside a .solp file, kept while it's listed and swapped for the uploaded copy before saving.
  const image = str(obj(raw).image, 200);
  if (fileRefs && image.startsWith(FILE_REF)) page.image = image;
  return page;
}

function cleanResistances(raw: unknown): ResistanceSet {
  const r = obj(raw);
  const one = (v: unknown) => {
    const n = Number(v);
    return typeof v === "number" && Number.isFinite(n) ? Math.min(10, Math.max(0, Math.round(n * 100) / 100)) : 1;
  };
  return { slash: one(r.slash), pierce: one(r.pierce), blunt: one(r.blunt) };
}

/** A Weapon or Armor with known fields only, each in range. Kind is read from the shape. */
export function cleanEquipment(raw: unknown, opts: { fileRefs?: boolean } = {}): Weapon | Armor {
  const r = obj(raw);
  const base: Equipment = {
    id: cleanId(r.id),
    name: str(r.name, EQUIPMENT_NAME_MAX),
    description: str(r.description, EQUIPMENT_TEXT_MAX),
    passives: (Array.isArray(r.passives) ? r.passives : []).slice(0, MAX_EQUIPMENT_PASSIVES).map(cleanPassive),
    pages: (Array.isArray(r.pages) ? r.pages : []).slice(0, MAX_EQUIPMENT_PAGES).map((p) => cleanPage(p, !!opts.fileRefs)),
  };
  if (RANKS.includes(Number(r.rank))) base.rank = Number(r.rank);
  const set = cleanSetName(r.set);
  if (set) base.set = set;
  if (typeof r.vfxId === "string" && r.vfxId) base.vfxId = r.vfxId.slice(0, 80);
  // Card art: a download URL, or (inside a .solp file) a file reference swapped for the upload before saving.
  const image = str(r.image, 2000);
  if (/^https:\/\//.test(image) || (opts.fileRefs && image.startsWith(FILE_REF))) base.image = image;
  const kind = r.kind === "armor" || (r.kind !== "weapon" && !("hands" in r) && ("resistances" in r || "staggerResistances" in r)) ? "armor" : "weapon";
  if (kind === "armor") return { ...base, resistances: cleanResistances(r.resistances), staggerResistances: cleanResistances(r.staggerResistances) };
  const w: Weapon = { ...base, hands: r.hands === 2 ? 2 : 1 };
  if (r.category === "melee" || r.category === "ranged") w.category = r.category as WeaponCategory;
  if (typeof r.property === "string" && r.property in WEAPON_PROPERTIES) w.property = r.property as WeaponProperty;
  if (typeof r.style === "string" && r.style in WEAPON_STYLES) w.style = r.style as WeaponStyle;
  if (r.offensiveType === "slash" || r.offensiveType === "pierce" || r.offensiveType === "blunt") w.offensiveType = r.offensiveType;
  if (r.meleeRange !== undefined) w.meleeRange = int(r.meleeRange, 1, MAX_WEAPON_RANGE, 1);
  if (r.rangedRange !== undefined) w.rangedRange = int(r.rangedRange, 1, MAX_WEAPON_RANGE, 6);
  if (r.hybrid === true) w.hybrid = true;
  return w;
}

/** A Weapon or Armor as saved to the library (firestore.rules checks the same shape). */
export function cleanLibraryEquipment(raw: unknown, now = Date.now(), opts: { fileRefs?: boolean } = {}): LibraryEquipment {
  const e = cleanEquipment(raw, opts);
  const out = (isWeapon(e) ? { ...e, kind: "weapon" } : { ...e, kind: "armor" }) as LibraryEquipment;
  out.updatedAt = now;
  return keepCredit(out, raw);
}

/** The Weapon or Armor itself, without the library's own fields. */
export function equipmentOf(le: LibraryEquipment): Weapon | Armor {
  const { kind: _k, updatedAt: _u, credit: _c, ...rest } = le as LibraryEquipment & Record<string, unknown>;
  return rest as unknown as Weapon | Armor;
}

/** A copy of library equipment to put on a character: fresh ids for it, its Passives, Pages and dice. */
export function equipmentFromLibrary(le: LibraryEquipment): Weapon | Armor {
  return cloneEquipment(equipmentOf(le));
}

/** A character's equipment copied into the library under a new id (editing either won't change the other). */
export function equipmentToLibrary(e: Weapon | Armor, now = Date.now()): LibraryEquipment {
  return cleanLibraryEquipment(cloneEquipment(e), now);
}

// ---- Everything in the game, in one list ----

export type EquipmentOwner = { kind: "library" } | { kind: "npc" | "player"; id: string; name: string; rank: number };

export interface EquipmentEntry {
  /** Unique in the list: "lib:<id>", "npc:<char>:<id>" or "player:<uid>:<id>". */
  key: string;
  item: Weapon | Armor;
  kind: EquipmentKind;
  owner: EquipmentOwner;
  credit?: string;
}

type CharacterLike = Pick<Character, "name" | "weapons" | "armor" | "rank">;

/** The library's equipment, then every Weapon and Armor on the GM's characters and the players'. */
export function gameEquipment(
  library: Record<string, LibraryEquipment> | undefined,
  npcs: Record<string, Pick<NpcTemplate, "name" | "weapons" | "armor" | "rank">> | undefined,
  players: Record<string, Partial<CharacterLike>> | undefined,
): EquipmentEntry[] {
  const out: EquipmentEntry[] = [];
  for (const [id, le] of Object.entries(library ?? {})) {
    const item = equipmentOf({ ...le, id });
    out.push({ key: `lib:${id}`, item, kind: isWeapon(item) ? "weapon" : "armor", owner: { kind: "library" }, ...(le.credit ? { credit: le.credit } : {}) });
  }
  const onCharacters = (kind: "npc" | "player", list: Record<string, Partial<CharacterLike>> | undefined) => {
    for (const [cid, c] of Object.entries(list ?? {})) {
      const owner: EquipmentOwner = { kind, id: cid, name: c.name?.trim() || (kind === "npc" ? "Unnamed character" : "A player's character"), rank: typeof c.rank === "number" ? c.rank : 9 };
      for (const w of Array.isArray(c.weapons) ? c.weapons : []) if (w && typeof w === "object") out.push({ key: `${kind}:${cid}:${w.id}`, item: w, kind: "weapon", owner });
      if (c.armor && typeof c.armor === "object") out.push({ key: `${kind}:${cid}:${c.armor.id}`, item: c.armor, kind: "armor", owner });
    }
  };
  onCharacters("npc", npcs);
  onCharacters("player", players);
  return out;
}

export type EquipmentFilter = "all" | "weapon" | "armor";
export type EquipmentWhere = "all" | "library" | "characters";

/** Entries whose name, description, Passives or Pages have every word of the search, sorted by name. */
export function filterEquipment(entries: EquipmentEntry[], search: string, kind: EquipmentFilter = "all", where: EquipmentWhere = "all"): EquipmentEntry[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (e: EquipmentEntry) =>
    [e.item.name, e.item.description, e.owner.kind === "library" ? "" : e.owner.name, ...e.item.passives.map((p) => p.name), ...e.item.pages.map((p) => p.name)].join(" ").toLowerCase();
  return entries
    .filter((e) => kind === "all" || e.kind === kind)
    .filter((e) => where === "all" || (where === "library") === (e.owner.kind === "library"))
    .filter((e) => {
      const t = text(e);
      return words.every((w) => t.includes(w));
    })
    .sort((a, b) => (a.item.name || "~").localeCompare(b.item.name || "~") || a.key.localeCompare(b.key));
}

/**
 * Puts an edited Weapon or Armor back on its character. A Page the edit took away also leaves the
 * Combat Deck, so the deck never points at a Page that's gone. Returns only the fields that changed.
 */
export function replaceOnCharacter(
  c: Pick<Character, "weapons" | "armor" | "deck">,
  next: Weapon | Armor | null,
  id: string,
): Pick<Character, "weapons" | "armor" | "deck"> {
  const before = [...(c.weapons ?? []), ...(c.armor ? [c.armor] : [])].find((e) => e.id === id);
  const weapons = (c.weapons ?? []).flatMap((w) => (w.id !== id ? [w] : next && isWeapon(next) ? [next] : []));
  const armor = c.armor && c.armor.id === id ? (next && !isWeapon(next) ? next : null) : (c.armor ?? null);
  const kept = new Set((next?.pages ?? []).map((p) => p.id));
  const gone = new Set((before?.pages ?? []).map((p) => p.id).filter((pid) => !kept.has(pid)));
  return { weapons, armor, deck: (c.deck ?? []).filter((d) => !gone.has(d.pageId)) };
}

// ---- Files ----

export interface EquipmentFile {
  format: typeof EQUIPMENT_FORMAT;
  version: 1;
  game?: string;
  equipment: LibraryEquipment[];
}

/** The tab's export: the equipment shown, with no character or game ids in it. */
export function equipmentExport(items: (Weapon | Armor)[], game: string, credits: Record<string, string> = {}, now = Date.now()): EquipmentFile {
  return {
    format: EQUIPMENT_FORMAT,
    version: 1,
    game: game.slice(0, 80),
    equipment: items.map((e) => cleanLibraryEquipment({ ...e, ...(credits[e.id] ? { credit: credits[e.id] } : {}) }, now)),
  };
}

/** One piece of equipment found in a file, with where in the file it came from. */
export interface FoundEquipment {
  item: LibraryEquipment;
  from: string;
}

/** Whether parsed JSON is this tab's own export. */
export const isEquipmentFile = (raw: unknown): boolean => obj(raw).format === EQUIPMENT_FORMAT;

/** The equipment in this tab's own export file. Throws with a message for the GM when it's damaged. */
export function readEquipmentFile(raw: unknown, now = Date.now()): FoundEquipment[] {
  const r = obj(raw);
  if (r.format !== EQUIPMENT_FORMAT) throw new Error("That file isn't a SoLP equipment file.");
  if (Number(r.version) > 1) throw new Error("That file was made by a newer version of SoLP. Reload the page to update, then try again.");
  if (!Array.isArray(r.equipment)) throw new Error("That equipment file is damaged.");
  const from = str(r.game, 80) || "Equipment file";
  return r.equipment.slice(0, 500).map((e) => ({ item: cleanLibraryEquipment(e, now), from }));
}

/** Every Weapon and Armor on the characters in a package (the GM's and players'), each once. */
export function equipmentInPackage(pkg: SolpPackage, now = Date.now()): FoundEquipment[] {
  const out: FoundEquipment[] = [];
  const seen = new Set<string>();
  const credit = pkg.credit;
  const characters = [...Object.values(pkg.contents.npcs ?? {}), ...Object.values(pkg.contents.characters ?? {})] as Partial<CharacterLike>[];
  // A package's own Weapons and Armor (from the Equipment library, or a Workshop listing) first.
  add(Object.values(pkg.contents.equipment ?? {}), pkg.name);
  for (const c of characters) {
    if (!c || typeof c !== "object") continue;
    const from = str(c.name, 80).trim() || pkg.name;
    const all = [...(Array.isArray(c.weapons) ? c.weapons : []), ...(c.armor && typeof c.armor === "object" ? [c.armor] : [])];
    add(all, from);
  }
  return out;

  function add(all: unknown[], from: string) {
    for (const e of all) {
      const item = cleanLibraryEquipment({ ...(credit ? { credit } : {}), ...(e as object) }, now, { fileRefs: true });
      // The same thing on two characters counts once: ids don't matter, only what's in it.
      const sig = JSON.stringify(item, (k, x) => (k === "id" || k === "updatedAt" ? undefined : x));
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push({ item, from });
    }
  }
}

/**
 * Ready to save in this game: fresh ids, and links to effects this game doesn't have dropped (the
 * Passive's and die's text stay), since another game's effect ids mean nothing here.
 */
export function prepareImport(found: LibraryEquipment, effectIds: ReadonlySet<string>, now = Date.now()): LibraryEquipment {
  const fresh = cloneEquipment(equipmentOf(found)) as Weapon | Armor;
  fresh.passives = fresh.passives.map((p) => {
    if (!p.effectId || effectIds.has(p.effectId)) return p;
    const { effectId: _e, ...rest } = p;
    return rest;
  });
  fresh.pages = fresh.pages.map(({ effectIds: pageIds, ...p }) => ({
    ...p,
    ...(pageIds?.some((x) => effectIds.has(x)) ? { effectIds: pageIds.filter((x) => effectIds.has(x)) } : {}),
    dice: p.dice.map((d: Dice) => {
      if (!d.effectIds) return d;
      const ids = d.effectIds.filter((x) => effectIds.has(x));
      const { effectIds: _e, ...rest } = d;
      return ids.length ? { ...rest, effectIds: ids } : rest;
    }),
  }));
  return cleanLibraryEquipment({ ...fresh, ...(found.credit ? { credit: found.credit } : {}) }, now);
}

/** "Resist S1 P1.5 B2". Armor saved without resistances reads as Normal. */
export function resistLine(saved: ResistanceSet | undefined): string {
  const r = resistancesOrNormal(saved);
  return `Resist S${r.slash} P${r.pierce} B${r.blunt}`;
}

/** A one-line summary for lists: "2-handed · Rank 7 · 3 Pages · 1 Passive". */
export function equipmentSummary(e: Weapon | Armor): string {
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? "" : "s"}`;
  return [
    isWeapon(e) ? (e.property ? WEAPON_PROPERTIES[e.property].label : `${e.hands}-handed`) : resistLine(e.resistances),
    e.rank ? `Rank ${e.rank}` : "",
    // Armor has no Pages (any saved on it before aren't used).
    isWeapon(e) ? n(e.pages.length, "Page") : "",
    e.passives.length ? n(e.passives.length, "Passive") : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
