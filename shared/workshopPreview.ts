// Workshop previews: what a listing's card draws in place of a picture, so an item pack shows its
// cards, a VFX plays, a random table shows its first rows. The Cloud Function that publishes a
// version reads the package anyway, so it writes this small summary into the listing document
// (capped at PREVIEW_MAX_BYTES). Browse already reads that document, so a preview costs no extra
// reads, no Storage and no images: the page draws it.
//
// Listings published before previews existed have none. The card falls back to the listing's
// contents (names and kinds, which every listing has), so nothing needs migrating.
import type { Armor, Character, DiceKind, InventoryItem, NpcSide, NpcTemplate, Page, PageType, ResistanceSet, Weapon } from "./character.ts";
import { describeEffect, PRESET_EFFECTS, type EffectDef, type EffectKind } from "./effects.ts";
import type { LibraryEntry } from "./library.ts";
import type { PackageKind, SolpPackage } from "./packages.ts";
import type { TableDie } from "./randomTables.ts";
import { PRIMARY_STATS, SECONDARY_STATS } from "./ruleset.ts";
import type { SavedMap } from "./types.ts";
import { cleanVfx, type VfxDef } from "./vfx.ts";
import type { WorkshopType } from "./workshop.ts";

/** Most a preview may take in the listing document, as JSON. Bigger ones are cut down, then dropped. */
export const PREVIEW_MAX_BYTES = 3000;
const TEXT_MAX = 120;
const NAME_MAX = 40;

export interface PreviewDie {
  kind: DiceKind;
  min: number;
  max: number;
  counter?: true;
}

/** A Page as its card shows it: cost, type and dice. */
export interface PreviewPage {
  name: string;
  kind: Page["kind"];
  cost: number;
  type: PageType;
  dice: PreviewDie[];
}

export interface PreviewItem {
  name: string;
  kind: InventoryItem["kind"];
  text: string;
  page?: PreviewPage;
}

export interface PreviewEffect {
  name: string;
  kind: EffectKind;
  text: string;
  cost?: number;
}

export interface PreviewCharacter {
  name: string;
  rank: number;
  side?: NpcSide;
  color?: string;
  weapons: { name: string; hands: 1 | 2; category?: Weapon["category"] }[];
  armor?: { name: string; resistances: ResistanceSet };
  pages: PreviewPage[];
}

/** A Weapon or Armor (an "equipment" listing): its plate and first Pages. */
export interface PreviewGear {
  name: string;
  kind: "weapon" | "armor";
  rank?: number;
  hands?: 1 | 2;
  category?: Weapon["category"];
  resistances?: ResistanceSet;
  pages: PreviewPage[];
}

export interface PreviewTable {
  name: string;
  die: TableDie;
  rows: { roll: string; text: string }[];
}

export interface PreviewEncounter {
  name: string;
  groups: { name: string; count: number }[];
}

/** A map without a picture of its own: its size and walls, in tiles. */
export interface PreviewMap {
  name: string;
  width: number;
  height: number;
  /** x1, y1, x2, y2 of each wall in turn, rounded to tenths: one flat list, as Firestore can't keep a list of lists. */
  walls: number[];
}

/** One kind of preview per listing, picked by its type. */
export type ListingPreview =
  | { kind: "items"; items: PreviewItem[] }
  | { kind: "effects"; effects: PreviewEffect[] }
  | { kind: "vfx"; vfx: VfxDef }
  | { kind: "characters"; characters: PreviewCharacter[] }
  | { kind: "equipment"; gear: PreviewGear[] }
  | { kind: "table"; table: PreviewTable }
  | { kind: "encounter"; encounter: PreviewEncounter }
  | { kind: "map"; map: PreviewMap };

const cut = (s: unknown, max: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
};
const num = (n: unknown, fallback = 0) => (typeof n === "number" && Number.isFinite(n) ? n : fallback);
const tenth = (n: unknown) => Math.round(num(n) * 10) / 10;

function previewPage(p: Page): PreviewPage {
  return {
    name: cut(p.name, NAME_MAX),
    kind: p.kind === "special" ? "special" : "basic",
    cost: num(p.cost),
    type: p.type,
    dice: (Array.isArray(p.dice) ? p.dice : []).slice(0, 6).map((d) => ({
      kind: d.kind,
      min: num(d.basePower) + 1,
      max: num(d.basePower) + num(d.sides, 1),
      ...(d.counter ? { counter: true as const } : {}),
    })),
  };
}

function previewCharacter(c: Character | NpcTemplate): PreviewCharacter {
  const npc = c as Partial<NpcTemplate>;
  const weapons = (Array.isArray(c.weapons) ? c.weapons : []).slice(0, 2);
  const armor = c.armor as Armor | null;
  const pages = [...weapons.flatMap((w) => w.pages ?? []), ...(npc.pages ?? []), ...(armor?.pages ?? [])].slice(0, 3);
  return {
    name: cut(c.name, NAME_MAX) || "Unnamed",
    rank: num(c.rank, 9),
    ...(npc.side ? { side: npc.side } : {}),
    ...(typeof npc.color === "string" && /^#[0-9a-f]{3,8}$/i.test(npc.color) ? { color: npc.color } : {}),
    weapons: weapons.map((w) => ({ name: cut(w.name, NAME_MAX) || "Weapon", hands: w.hands === 2 ? 2 : 1, ...(w.category ? { category: w.category } : {}) })),
    ...(armor ? { armor: { name: cut(armor.name, NAME_MAX) || "Armor", resistances: npc.overrides?.resistances ?? armor.resistances } } : {}),
    pages: pages.map(previewPage),
  };
}

function rollLabel(die: TableDie, from: number, to: number): string {
  if (die === "weighted") return "";
  return from === to ? String(from) : `${from}–${to}`;
}

function rowText(r: { text?: string; itemName?: string; count?: number; ahn?: number }): string {
  const parts = [r.text?.trim(), r.itemName ? `${r.count && r.count > 1 ? `${r.count} ` : ""}${r.itemName}` : "", r.ahn ? `${r.ahn} Ahn` : ""].filter(Boolean);
  return cut(parts.join(", ") || "Nothing", 60);
}

const STAT_NAMES = Object.fromEntries([...PRIMARY_STATS, ...SECONDARY_STATS].map((s) => [s.key, s.label]));

function build(pkg: SolpPackage, type: WorkshopType, n: number): ListingPreview | undefined {
  const c = pkg.contents;
  const library = Object.values(c.library ?? {}) as LibraryEntry[];
  switch (type) {
    case "item": {
      const items = Object.values(c.items ?? {}).slice(0, n);
      if (!items.length) return undefined;
      return {
        kind: "items",
        items: items.map((i) => ({
          name: cut(i.name, NAME_MAX) || "Unnamed",
          kind: i.kind === "tool" || i.kind === "trinket" ? i.kind : "item",
          text: cut(i.description, TEXT_MAX),
          ...(i.kind === "tool" && i.page ? { page: previewPage(i.page) } : {}),
        })),
      };
    }
    case "effect": {
      const effects = Object.values(c.effects ?? {});
      if (!effects.length) return undefined;
      const all: Record<string, EffectDef> = { ...PRESET_EFFECTS, ...(c.effects ?? {}) };
      return {
        kind: "effects",
        effects: effects.slice(0, n).map((e) => {
          let text = "";
          try {
            text = describeEffect(e, all, STAT_NAMES);
          } catch {
            text = e.note ?? "";
          }
          return { name: cut(e.name, NAME_MAX) || "Unnamed", kind: e.kind, text: cut(text, TEXT_MAX), ...(e.kind === "passive" && typeof e.cost === "number" ? { cost: e.cost } : {}) };
        }),
      };
    }
    case "equipment": {
      const gear = Object.values(c.equipment ?? {}).slice(0, n);
      if (!gear.length) return undefined;
      return {
        kind: "equipment",
        gear: gear.map((g) => {
          const armor = g.kind === "armor";
          const w = g as Partial<Weapon>;
          const a = g as Partial<Armor>;
          return {
            name: cut(g.name, NAME_MAX) || "Unnamed",
            kind: armor ? "armor" : "weapon",
            ...(typeof g.rank === "number" ? { rank: g.rank } : {}),
            ...(!armor ? { hands: w.hands === 2 ? 2 : 1 } : {}),
            ...(!armor && w.category ? { category: w.category } : {}),
            ...(armor && a.resistances ? { resistances: { slash: num(a.resistances.slash, 1), pierce: num(a.resistances.pierce, 1), blunt: num(a.resistances.blunt, 1) } } : {}),
            pages: (Array.isArray(g.pages) ? g.pages : []).slice(0, 2).map(previewPage),
          } satisfies PreviewGear;
        }),
      };
    }
    case "vfx": {
      const first = Object.values(c.vfx ?? {})[0];
      if (!first) return undefined;
      // The package's own pictures aren't public, so a particle picture becomes a dot.
      const vfx = cleanVfx(first);
      vfx.statuses = [];
      vfx.layers = vfx.layers.map((l) => {
        if (l.shape !== "image") return l;
        const { image: _image, ...rest } = l;
        return { ...rest, shape: "dot" };
      });
      delete vfx.updatedAt;
      delete vfx.credit;
      return { kind: "vfx", vfx };
    }
    case "npc":
    case "character": {
      const chars = [...Object.values(c.characters ?? {}), ...Object.values(c.npcs ?? {})].slice(0, n);
      if (!chars.length) return undefined;
      return { kind: "characters", characters: chars.map(previewCharacter) };
    }
    case "table": {
      const t = library.find((e) => e.kind === "table" && e.rolls);
      if (!t?.rolls) return undefined;
      const die = t.rolls.die;
      return {
        kind: "table",
        table: { name: cut(t.name, NAME_MAX), die, rows: (t.rolls.rows ?? []).slice(0, Math.max(2, n + 2)).map((r) => ({ roll: rollLabel(die, num(r.from), num(r.to)), text: rowText(r) })) },
      };
    }
    case "encounter": {
      const e = library.find((x) => x.kind === "encounter" && x.encounter);
      if (!e?.encounter) return undefined;
      const groups = (e.encounter.groups ?? []).slice(0, n + 1).map((g) => ({ name: cut(g.name, NAME_MAX) || "Enemy", count: Math.max(1, num(g.count, 1)) }));
      return { kind: "encounter", encounter: { name: cut(e.name, NAME_MAX), groups } };
    }
    case "map": {
      const m = Object.values(c.maps ?? {})[0] as SavedMap | undefined;
      if (!m) return undefined;
      // Plenty of walls for a recognizable outline; past that, it's just the grid.
      const walls = (m.walls ?? []).slice(0, n * 40).flatMap((w) => [tenth(w.x1), tenth(w.y1), tenth(w.x2), tenth(w.y2)]);
      return { kind: "map", map: { name: cut(m.name, NAME_MAX), width: Math.max(1, num(m.width, 1)), height: Math.max(1, num(m.height, 1)), walls } };
    }
    default:
      // Campaigns and collections show what they hold from the listing's contents.
      return undefined;
  }
}

/** JSON size in bytes (UTF-8). */
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;

/** The preview a listing of this type keeps, small enough for its document; undefined when there's none. */
export function listingPreview(pkg: SolpPackage, type: WorkshopType): ListingPreview | undefined {
  // Fewer and fewer things until it fits.
  for (const n of [3, 2, 1]) {
    let p: ListingPreview | undefined;
    try {
      p = build(pkg, type, n);
    } catch {
      return undefined;
    }
    if (!p) return undefined;
    if (bytes(p) <= PREVIEW_MAX_BYTES) return p;
  }
  return undefined;
}

/** A preview read back from a listing document: anything not shaped like one is ignored. */
export function readPreview(raw: unknown): ListingPreview | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as Record<string, unknown>;
  const list = (k: string) => Array.isArray(p[k]) && (p[k] as unknown[]).length > 0;
  switch (p.kind) {
    case "items":
      return list("items") ? (raw as ListingPreview) : undefined;
    case "effects":
      return list("effects") ? (raw as ListingPreview) : undefined;
    case "characters":
      return list("characters") ? (raw as ListingPreview) : undefined;
    case "equipment":
      return list("gear") ? (raw as ListingPreview) : undefined;
    case "vfx":
      return p.vfx && typeof p.vfx === "object" ? { kind: "vfx", vfx: cleanVfx(p.vfx) } : undefined;
    case "table":
      return p.table && Array.isArray((p.table as PreviewTable).rows) ? (raw as ListingPreview) : undefined;
    case "encounter":
      return p.encounter && Array.isArray((p.encounter as PreviewEncounter).groups) ? (raw as ListingPreview) : undefined;
    case "map":
      return p.map && Array.isArray((p.map as PreviewMap).walls) ? (raw as ListingPreview) : undefined;
    default:
      return undefined;
  }
}

/** The kinds of things a listing holds, most first, with how many: what a card without a preview shows. */
export function contentKinds(contents: { kind: PackageKind; name: string }[]): { kind: PackageKind; count: number; names: string[] }[] {
  const by = new Map<PackageKind, string[]>();
  for (const line of contents ?? []) {
    if (!line || typeof line.kind !== "string") continue;
    const names = by.get(line.kind) ?? [];
    names.push(String(line.name ?? ""));
    by.set(line.kind, names);
  }
  return [...by.entries()].map(([kind, names]) => ({ kind, count: names.length, names })).sort((a, b) => b.count - a.count);
}
