// Loading gear onto a player's sheet: a Weapon, Armor, Augment or Page from the game's Equipment
// and Page libraries (in the browser), or a Weapon, Armor or Augment from a Workshop listing
// (functions/src/workshop.ts addToGame with `gear`).
//
// From the Workshop only the picked piece comes along, with the effects and items it points at;
// the rest of the listing (its other gear, characters, maps…) stays out. Everything lands as a copy
// with fresh ids, so loading the same thing twice makes two separate pieces.

import type { Armor, Character, Page, Weapon } from "./character.ts";
import { cleanEquipment, equipmentSummary, isWeapon, type LibraryEquipment } from "./equipmentLibrary.ts";
import { FILE_REF, type PackageKind, type SolpPackage } from "./packages.ts";
import { cloneAugment, cloneEquipment, clonePage } from "./ruleset.ts";

export type GearPieceKind = "weapon" | "armor" | "augment";

/** Workshop listing types that can hold Weapons, Armor or Augments to load onto a sheet. */
export const GEAR_LISTING_TYPES: readonly string[] = ["equipment", "character", "npc", "encounter", "campaign"];

/** One piece of gear a Workshop listing holds, as the picker lists it. */
export interface GearPiece {
  /** Where it is in the package: "equipment:<id>", or "<npcs|characters>:<id>:weapon:<id>", ":armor" or ":augment". */
  key: string;
  kind: GearPieceKind;
  name: string;
  /** The character it's on, or the listing's name. */
  from: string;
  /** "2-handed · Rank 7 · 3 Pages · 1 Passive". */
  summary: string;
  passives: string[];
  pages: string[];
  /** A Weapon's hands. */
  hands?: number;
}

/** What a picked piece is, ready to put on a sheet. */
export type GearValue = { kind: "weapon"; value: Weapon } | { kind: "armor"; value: Armor } | { kind: "augment"; value: Character["augment"] };

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined);
const named = (s: unknown, fallback: string) => (typeof s === "string" && s.trim() ? s.trim().slice(0, 120) : fallback);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** An Augment worth loading: it has a name or Passives. */
const realAugment = (a: unknown): a is Character["augment"] => {
  const r = obj(a);
  return !!r && ((typeof r.name === "string" && !!r.name.trim()) || (Array.isArray(r.passives) && r.passives.length > 0));
};

function cleanAugment(raw: unknown): Character["augment"] {
  const r = obj(raw) ?? {};
  // cleanEquipment checks Passives the same way for any piece; an Augment is its name, text and Passives.
  const e = cleanEquipment({ name: r.name, description: r.description, passives: r.passives, pages: [], resistances: {} });
  return { name: e.name, description: e.description, passives: e.passives };
}

const piece = (key: string, from: string, g: GearValue): GearPiece => {
  const passives = g.value.passives.map((p) => p.name || "Unnamed");
  if (g.kind === "augment") return { key, kind: g.kind, name: named(g.value.name, "Unnamed Augment"), from, summary: plural(passives.length, "Passive"), passives, pages: [] };
  const out: GearPiece = { key, kind: g.kind, name: named(g.value.name, `Unnamed ${g.kind === "weapon" ? "Weapon" : "Armor"}`), from, summary: equipmentSummary(g.value), passives, pages: g.value.pages.map((p) => p.name || "Unnamed") };
  if (g.kind === "weapon") out.hands = g.value.hands;
  return out;
};

/** Every piece in the package, each with its key (keys stay the same between a look and the load). */
function allPieces(pkg: SolpPackage): { key: string; from: string; value: GearValue }[] {
  const out: { key: string; from: string; value: GearValue }[] = [];
  for (const [id, e] of Object.entries(pkg.contents.equipment ?? {})) {
    if (!obj(e)) continue;
    const clean = cleanEquipment(e, { fileRefs: true });
    out.push({ key: `equipment:${id}`, from: pkg.name, value: isWeapon(clean) ? { kind: "weapon", value: clean } : { kind: "armor", value: clean } });
  }
  for (const where of ["characters", "npcs"] as const) {
    for (const [cid, raw] of Object.entries((pkg.contents[where] ?? {}) as Record<string, unknown>)) {
      const c = obj(raw);
      if (!c) continue;
      const from = named(c.name, pkg.name);
      for (const w of Array.isArray(c.weapons) ? c.weapons : []) {
        if (!obj(w)) continue;
        const clean = cleanEquipment({ hands: 1, ...(w as object) }, { fileRefs: true });
        if (isWeapon(clean)) out.push({ key: `${where}:${cid}:weapon:${clean.id}`, from, value: { kind: "weapon", value: clean } });
      }
      const a = obj(c.armor);
      if (a) {
        const { hands: _h, ...rest } = a;
        const clean = cleanEquipment({ resistances: {}, ...rest }, { fileRefs: true });
        if (!isWeapon(clean)) out.push({ key: `${where}:${cid}:armor`, from, value: { kind: "armor", value: clean } });
      }
      if (realAugment(c.augment)) out.push({ key: `${where}:${cid}:augment`, from, value: { kind: "augment", value: cleanAugment(c.augment) } });
    }
  }
  return out;
}

/** The Weapons, Armor and Augments a package holds, for a player to pick one. */
export function gearInPackage(pkg: SolpPackage): GearPiece[] {
  return allPieces(pkg).map((p) => piece(p.key, p.from, p.value));
}

/** The kinds a piece's pointers can lead to: what it uses from the effect, item and VFX libraries. */
const USED_KINDS: PackageKind[] = ["effects", "items", "vfx"];

/**
 * A package of just the picked piece, carried on a stand-in character (so the usual import remaps
 * its pointers and swaps its pictures), and the effects, items and VFX it points at, followed
 * through what those point at in turn. Null when there's no such piece.
 */
export function gearPackage(pkg: SolpPackage, key: string): { pkg: SolpPackage; kind: GearPieceKind } | null {
  const found = allPieces(pkg).find((p) => p.key === key);
  if (!found) return null;
  const g = found.value;
  const holder = (g.kind === "weapon" ? { weapons: [g.value] } : g.kind === "armor" ? { armor: g.value } : { augment: g.value }) as unknown as Character;
  const index = new Map<string, PackageKind>();
  for (const k of USED_KINDS) for (const id of Object.keys(pkg.contents[k] ?? {})) index.set(id, k);
  const taken = new Map<string, PackageKind>();
  const queue: unknown[] = [holder];
  while (queue.length) {
    const walk = (v: unknown) => {
      if (typeof v === "string") {
        const k = index.get(v);
        if (k && !taken.has(v)) {
          taken.set(v, k);
          queue.push((pkg.contents[k] as Record<string, unknown>)[v]);
        }
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(queue.shift());
  }
  const contents: SolpPackage["contents"] = { characters: { gear: holder } };
  for (const [id, k] of taken) ((contents[k] ??= {}) as Record<string, unknown>)[id] = (pkg.contents[k] as Record<string, unknown>)[id];
  // Only what it points at from listings it requires, so an unrelated piece doesn't bring those along.
  const text = JSON.stringify(contents);
  const external = Object.fromEntries(Object.entries(pkg.external ?? {}).filter(([id]) => text.includes(JSON.stringify(id))));
  const out: SolpPackage = { ...pkg, contents };
  if (Object.keys(external).length) out.external = external;
  else {
    delete out.external;
    delete out.requires;
  }
  return { pkg: out, kind: g.kind };
}

/** The piece back off the stand-in character after the import planned it: pointers remapped, then fresh ids. */
export function gearFromHolder(holder: Character, kind: GearPieceKind): GearValue | null {
  if (kind === "weapon" && holder.weapons?.[0]) return { kind, value: cloneEquipment(dropFileRefs(holder.weapons[0])) };
  if (kind === "armor" && holder.armor) return { kind, value: cloneEquipment(dropFileRefs(holder.armor)) };
  if (kind === "augment" && holder.augment) return { kind, value: cloneAugment(holder.augment) };
  return null;
}

/** Pictures that didn't come along (a "solp-file:" left over) show nothing rather than a broken link. */
function dropFileRefs<T extends Weapon | Armor>(e: T): T {
  const stray = (s: unknown) => typeof s !== "string" || !s || s.startsWith(FILE_REF);
  const out = { ...e, pages: e.pages.map((p) => (stray(p.image) ? (({ image: _i, ...rest }) => rest as Page)(p) : p)) };
  if (stray(out.image)) delete out.image;
  return out;
}

/** Why a piece can't go on this sheet as it is, if it can't (a Weapon needs free hands). */
export function gearProblem(c: Pick<Character, "weapons">, g: GearValue): string | undefined {
  if (g.kind !== "weapon") return undefined;
  const used = c.weapons.reduce((n, w) => n + w.hands, 0);
  if (used + g.value.hands > 2) return `${g.value.name || "This Weapon"} needs ${g.value.hands === 2 ? "both hands" : "a free hand"}: take a Weapon off first.`;
  return undefined;
}

/**
 * Puts a piece on a sheet (a draft, changed in place): a Weapon joins the others, Armor and an
 * Augment take the place of what's there. Returns what it says to the player.
 */
export function putGear(d: Character, g: GearValue): string {
  if (g.kind === "weapon") {
    d.weapons = [...d.weapons, g.value];
    return `${g.value.name || "The Weapon"} is on your sheet.`;
  }
  if (g.kind === "armor") {
    const was = d.armor?.name;
    d.armor = g.value;
    return `${g.value.name || "The Armor"} is on your sheet${was ? `, in place of ${was}` : ""}.`;
  }
  const was = d.augment?.name;
  d.augment = g.value;
  return `Your Augment is now ${g.value.name || "the new one"}${was && was !== g.value.name ? ` (was ${was})` : ""}.`;
}

/** A library piece of equipment as a sheet piece: a copy with fresh ids. */
export function gearFromLibrary(le: LibraryEquipment): GearValue {
  const { kind: _k, updatedAt: _u, credit: _c, ...rest } = le as LibraryEquipment & Record<string, unknown>;
  const e = cloneEquipment(rest as unknown as Weapon | Armor);
  return isWeapon(e) ? { kind: "weapon", value: e } : { kind: "armor", value: e };
}

/** Adds a copy of a library Page to one of the sheet's Weapons (a draft, changed in place). */
export function putPage(d: Character, weaponId: string, page: Page & { updatedAt?: number; credit?: string }): string | undefined {
  const w = d.weapons.find((x) => x.id === weaponId);
  if (!w) return undefined;
  const { updatedAt: _u, credit: _c, ...p } = page;
  w.pages = [...w.pages, clonePage(p as Page)];
  return `${page.name || "The Page"} is on ${w.name || "your Weapon"}.`;
}
