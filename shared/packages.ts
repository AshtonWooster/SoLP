// Packages (.solp files): one versioned format for moving anything a GM made between games, or
// sharing it. A package is a zip holding package.json (this module's SolpPackage) and the images and
// audio it uses, under files/. It can hold any mix of maps, characters (NPC templates), items,
// effects, VFX, Campaign library entries (documents, people, factions, random tables, encounters),
// scenes and playlists.
//
// Exporting: the GM ticks what to take; anything those point at comes along too (an encounter
// brings its characters and their effects, a scene its map and playlists). References are ids, so
// a "pointer" is any string in a picked thing that is the id of something else in the game.
//
// Importing: what's inside is listed with what clashes with the game already (same kind, same
// name), and the GM picks Keep both, Replace or Skip for each clash. Every id is remapped, so two
// imports of the same package never collide. Maps, scenes and playlists live in the table, which the
// GM screen owns while it hosts, so they go through games/{id}/inbox for the host to merge.
//
// Left out on purpose: player accounts, invite codes, the table log and tokens on maps. A player's
// own character goes in a package only when they publish it to the Workshop (shared/workshop.ts);
// the GM's export never takes one.
import { cleanEffect, PRESET_EFFECTS, type EffectDef } from "./effects.ts";
import type { Character, ItemTemplate, NpcTemplate } from "./character.ts";
import { cleanCredit } from "./credit.ts";
import type { LibraryEntry } from "./library.ts";
import { cleanGmDoc, type LibraryGmDoc } from "./people.ts";
import { cleanTemplate, normalizeNpc } from "./ruleset.ts";
import { cleanLibraryEquipment, type LibraryEquipment } from "./equipmentLibrary.ts";
import { cleanScene, type Scene } from "./scenes.ts";
import { audioLink, cleanPlaylist, type Playlist } from "./sound.ts";
import type { SavedMap } from "./types.ts";
import { cleanVfx, type VfxDef } from "./vfx.ts";
import { cleanImportedMap } from "./maps.ts";
import { DEDUPE_KINDS, fingerprints, isOriginKey, type DedupeKind, type Ledger } from "./dedupe.ts";

export const PACKAGE_FORMAT = "solp-package";
export const PACKAGE_VERSION = 1;
/** Biggest package a browser builds or opens (the zip, files included). */
export const PACKAGE_MAX_BYTES = 200 * 1024 * 1024;

export type PackageKind = "maps" | "npcs" | "items" | "equipment" | "effects" | "vfx" | "library" | "scenes" | "playlists" | "characters";

export const PACKAGE_KINDS: { key: PackageKind; label: string; one: string; many: string }[] = [
  { key: "maps", label: "Maps", one: "map", many: "maps" },
  { key: "npcs", label: "Characters", one: "character", many: "characters" },
  { key: "items", label: "Items", one: "item", many: "items" },
  { key: "equipment", label: "Weapons and Armor", one: "weapon or armor", many: "weapons and armor" },
  { key: "effects", label: "Effects", one: "effect", many: "effects" },
  { key: "vfx", label: "VFX", one: "VFX", many: "VFX" },
  { key: "library", label: "Campaign library", one: "library entry", many: "library entries" },
  { key: "scenes", label: "Scenes", one: "scene", many: "scenes" },
  { key: "playlists", label: "Playlists", one: "playlist", many: "playlists" },
  { key: "characters", label: "Player characters", one: "player character", many: "player characters" },
];

export interface PackageContents {
  maps?: Record<string, SavedMap>;
  npcs?: Record<string, NpcTemplate>;
  items?: Record<string, ItemTemplate>;
  /** The Equipment library's Weapons and Armor (shared/equipmentLibrary.ts), games/{id}/equipment. */
  equipment?: Record<string, LibraryEquipment>;
  effects?: Record<string, EffectDef>;
  vfx?: Record<string, VfxDef>;
  library?: Record<string, LibraryEntry>;
  /** The GM's half of people and factions in `library` (shared/people.ts). */
  libraryGm?: Record<string, LibraryGmDoc>;
  scenes?: Record<string, Scene>;
  playlists?: Record<string, Playlist>;
  /** A player's own character, published by them to the Workshop. Never in the GM's export. */
  characters?: Record<string, Character>;
}

export interface SolpPackage {
  format: typeof PACKAGE_FORMAT;
  version: number;
  name: string;
  createdAt: number;
  /** The game it came from, by name. */
  game?: string;
  /** Who made what's in it, carried along by imports ("From the Workshop, by …"). */
  credit?: string;
  contents: PackageContents;
  /**
   * Where things in it first came from, by their id in it, when that isn't their own id: what the
   * publisher added from the Workshop keeps its first creator's key (shared/dedupe.ts).
   */
  origins?: Record<string, string>;
  /** Workshop listings it needs, by id: what it uses from them is left out (`external`). */
  requires?: string[];
  /** Ids it points at that aren't in it, each with its origin key in a required listing. */
  external?: Record<string, string>;
}

/** Everything a game has that can go in a package, by kind and id (also what an import clashes with). */
export type GameAssets = PackageContents;

export interface Pick {
  kind: PackageKind;
  id: string;
}

const kindsOf = (c: PackageContents) => PACKAGE_KINDS.map((k) => k.key).filter((k) => Object.keys(c[k] ?? {}).length);

/** What the GM sees a thing called. */
export function assetName(kind: PackageKind, doc: unknown): string {
  const d = (doc ?? {}) as { name?: unknown };
  return String(d.name ?? "").trim() || `Unnamed ${PACKAGE_KINDS.find((k) => k.key === kind)?.one ?? "thing"}`;
}

/** Every id in the game, to look pointers up by. */
function idIndex(assets: GameAssets): Map<string, PackageKind> {
  const index = new Map<string, PackageKind>();
  for (const { key } of PACKAGE_KINDS) for (const id of Object.keys(assets[key] ?? {})) index.set(id, key);
  return index;
}

/** Ids of other things in the game that a value points at. */
export function pointersIn(value: unknown, index: Map<string, PackageKind>, self?: string): Pick[] {
  const out = new Map<string, Pick>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      const kind = index.get(v);
      if (kind && v !== self) out.set(v, { kind, id: v });
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(value);
  return [...out.values()];
}

/** A map as it goes in a package: its look, without the tokens standing on it. */
function mapForPackage(m: SavedMap): SavedMap {
  return { ...structuredClone(m), tokens: {}, positions: {} };
}

/**
 * A package of the picked things and everything they point at. `added` lists what came along
 * without being picked, for the GM to see.
 */
export function buildPackage(assets: GameAssets, picks: Pick[], meta: { name: string; now: number; game?: string; credit?: string }): { pkg: SolpPackage; added: Pick[] } {
  const index = idIndex(assets);
  const picked = new Set(picks.map((p) => p.id));
  const taken = new Map<string, Pick>();
  const queue = picks.filter((p) => assets[p.kind]?.[p.id] !== undefined);
  while (queue.length) {
    const p = queue.shift()!;
    if (taken.has(p.id)) continue;
    taken.set(p.id, p);
    const doc = assets[p.kind]![p.id];
    // A map's tokens don't come along, so neither does anything only they point at.
    const looked = p.kind === "maps" ? mapForPackage(doc as SavedMap) : doc;
    const extra = p.kind === "library" ? assets.libraryGm?.[p.id] : undefined;
    for (const ref of pointersIn([looked, extra], index, p.id)) if (!taken.has(ref.id)) queue.push(ref);
  }
  const contents: PackageContents = {};
  for (const { kind, id } of taken.values()) {
    const doc = structuredClone(assets[kind]![id]);
    ((contents[kind] ??= {}) as Record<string, unknown>)[id] = kind === "maps" ? mapForPackage(doc as SavedMap) : doc;
    if (kind === "library" && assets.libraryGm?.[id]) (contents.libraryGm ??= {})[id] = structuredClone(assets.libraryGm[id]);
  }
  const pkg: SolpPackage = {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    name: meta.name.trim().slice(0, 80) || "Package",
    createdAt: meta.now,
    ...(meta.game ? { game: meta.game } : {}),
    ...(meta.credit ? { credit: meta.credit } : {}),
    contents,
  };
  return { pkg, added: [...taken.values()].filter((p) => !picked.has(p.id)) };
}

/** How many of each kind a package holds, e.g. "2 maps, 5 characters". */
export function packageSummary(pkg: SolpPackage): string {
  return kindsOf(pkg.contents)
    .map((k) => {
      const n = Object.keys(pkg.contents[k] ?? {}).length;
      const one = PACKAGE_KINDS.find((x) => x.key === k)!;
      return `${n} ${n === 1 ? one.one : one.many}`;
    })
    .join(", ");
}

/**
 * A file read as a package: this format at this version or an older one, or the item and character
 * export files from before packages. Throws with a message for the GM when it's neither.
 */
export function upgradePackage(raw: unknown): SolpPackage {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const now = typeof r.createdAt === "number" ? r.createdAt : Date.now();
  const byIndex = <T,>(list: unknown[], prefix: string) => Object.fromEntries(list.map((x, i) => [`${prefix}${i + 1}`, x as T]));
  // Before packages: the item library's and the Characters page's export files (version 0).
  if (r.format === "solp-items" && Array.isArray(r.items)) {
    return { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, name: `${String(r.game ?? "Old")} items`, createdAt: now, contents: { items: byIndex<ItemTemplate>(r.items, "item") } };
  }
  if (r.format === "solp-characters" && Array.isArray(r.characters)) {
    return { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, name: `${String(r.game ?? "Old")} characters`, createdAt: now, contents: { npcs: byIndex<NpcTemplate>(r.characters, "npc") } };
  }
  if (r.format !== PACKAGE_FORMAT) throw new Error("That file isn't a SoLP package.");
  const version = Number(r.version);
  if (!Number.isInteger(version) || version < 1) throw new Error("That package is damaged.");
  if (version > PACKAGE_VERSION) throw new Error("That package was made by a newer version of SoLP. Reload the page to update, then try again.");
  const contents = (r.contents && typeof r.contents === "object" ? r.contents : {}) as PackageContents;
  return {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    name: String(r.name ?? "").slice(0, 80) || "Package",
    createdAt: now,
    ...(typeof r.game === "string" ? { game: r.game.slice(0, 80) } : {}),
    ...(typeof r.credit === "string" ? { credit: r.credit.slice(0, 120) } : {}),
    contents,
    ...linksOf(r),
  };
}

/** A package's origins, required listings and external pointers, with anything malformed left out. */
function linksOf(r: Record<string, unknown>): Pick3<SolpPackage, "origins" | "requires" | "external"> {
  const keyed = (v: unknown, max: number): Record<string, string> | undefined => {
    if (!v || typeof v !== "object") return undefined;
    const out = Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .filter(([k, x]) => k.length <= 80 && isOriginKey(x))
        .slice(0, max),
    ) as Record<string, string>;
    return Object.keys(out).length ? out : undefined;
  };
  const origins = keyed(r.origins, 5000);
  const external = keyed(r.external, 5000);
  const requires = Array.isArray(r.requires) ? [...new Set(r.requires.filter((x): x is string => typeof x === "string" && /^[\w-]{1,64}$/.test(x)))].slice(0, MAX_REQUIRES) : [];
  return { ...(origins ? { origins } : {}), ...(external && requires.length ? { external } : {}), ...(requires.length ? { requires } : {}) };
}
type Pick3<T, K extends keyof T> = { [P in K]?: T[P] };

/** The most listings one listing can require. */
export const MAX_REQUIRES = 10;

// ---- Importing ----

export type ClashChoice = "both" | "replace" | "skip";

export interface Clash {
  kind: PackageKind;
  /** Its id in the package. */
  id: string;
  name: string;
  /** What it clashes with in the game. */
  existingId: string;
  /**
   * "update": the game has this very thing (same origin) and the package's is different from when it
   * arrived, so its creator changed it. Otherwise the game has something else by the same name.
   */
  reason?: "update";
  /** What happens without a choice: Keep both for a name clash; for an update, Use yours, or Update when re-adding the listing it came with. */
  suggest: ClashChoice;
}

/** Something in the package the game has already, which an import uses instead of adding it again. */
export interface Reuse {
  kind: PackageKind;
  id: string;
  name: string;
  /** The game's copy, or for a second copy inside the package, the first one's id in the package. */
  existingId: string;
  inPackage?: boolean;
}

export interface PackageMatch {
  clashes: Clash[];
  reused: Reuse[];
  /** Each reusable thing's fingerprint for the origin record (pointers by origin), by its id in the package. */
  hashes: Record<string, string>;
}

const clashKey = (kind: PackageKind, name: string) => `${kind}:${name.trim().toLowerCase()}`;

/** A package entry's origin key: what the package says, or its own id when that's a unique one. */
export const originOf = (pkg: SolpPackage, id: string): string | undefined => pkg.origins?.[id] ?? (isOriginKey(id) ? id : undefined);

/**
 * What in the package the game has already (reused, no question), and what clashes with something
 * in the game: an older or edited copy of the same thing (by origin), or something else by the same name.
 * `ledger` is the game's origin record; `listing` the Workshop listing being added; `file` maps a
 * package file reference to a stable key (shared/dedupe.ts fingerprints).
 */
export function matchPackage(pkg: SolpPackage, game: GameAssets, opts: { ledger?: Ledger; listing?: string; file?: (s: string) => string | undefined } = {}): PackageMatch {
  const have = new Map<string, string>();
  for (const { key } of PACKAGE_KINDS) for (const [id, doc] of Object.entries(game[key] ?? {})) have.set(clashKey(key, assetName(key, doc)), id);
  const gameHashes = fingerprints(game as Record<string, Record<string, unknown>>);
  const byHash = new Map<string, string>();
  for (const k of DEDUPE_KINDS) for (const id of Object.keys(game[k] ?? {})) {
    const h = gameHashes.get(id);
    if (h && !byHash.has(`${k}:${h}`)) byHash.set(`${k}:${h}`, id);
  }
  const pkgHashes = fingerprints(pkg.contents as Record<string, Record<string, unknown>>, opts.file);
  // What the origin record keeps and compares: a thing's own contents, pointers by origin.
  const pkgOwn = fingerprints(pkg.contents as Record<string, Record<string, unknown>>, opts.file, (id) => originOf(pkg, id));
  const inPkg = new Map<string, string>();
  const reusable = new Set<PackageKind>(DEDUPE_KINDS);
  const clashes: Clash[] = [];
  const reused: Reuse[] = [];
  const hashes: Record<string, string> = {};
  for (const { key } of PACKAGE_KINDS) {
    for (const [id, doc] of Object.entries(pkg.contents[key] ?? {})) {
      // Library folders merge by name: they're only where things are filed. A player character
      // goes to a person, not a list (see ImportPlan.characters).
      if (key === "characters" || (key === "library" && (doc as LibraryEntry).kind === "folder")) continue;
      const name = assetName(key, doc);
      if (reusable.has(key)) {
        const h = pkgHashes.get(id);
        const own = pkgOwn.get(id);
        if (own) hashes[id] = own;
        const origin = originOf(pkg, id);
        const led = origin ? opts.ledger?.[origin] : undefined;
        if (led && game[key]?.[led.id] !== undefined) {
          if (own && led.hash === own) reused.push({ kind: key, id, name, existingId: led.id });
          else clashes.push({ kind: key, id, name, existingId: led.id, reason: "update", suggest: opts.listing && led.listing === opts.listing ? "replace" : "skip" });
          continue;
        }
        const same = h ? byHash.get(`${key}:${h}`) : undefined;
        if (same) {
          reused.push({ kind: key, id, name, existingId: same });
          continue;
        }
        const twin = h ? inPkg.get(`${key}:${h}`) : undefined;
        if (twin) {
          reused.push({ kind: key, id, name, existingId: twin, inPackage: true });
          continue;
        }
        if (h) inPkg.set(`${key}:${h}`, id);
      }
      const existingId = have.get(clashKey(key, name));
      if (existingId) clashes.push({ kind: key, id, name, existingId, suggest: "both" });
    }
  }
  return { clashes, reused, hashes };
}

/** What in the package clashes with something already in the game (see matchPackage). */
export function findClashes(pkg: SolpPackage, game: GameAssets, opts?: Parameters<typeof matchPackage>[2]): Clash[] {
  return matchPackage(pkg, game, opts).clashes;
}

/** One thing to save in the game: a document in one of its collections. */
export interface ImportWrite {
  kind: Exclude<PackageKind, "maps" | "scenes" | "playlists" | "characters"> | "libraryGm";
  id: string;
  doc: Record<string, unknown>;
}

/** The table's part of an import, which the host merges (importTableParts in shared/engine.ts). */
export interface TableParts {
  maps?: SavedMap[];
  scenes?: Scene[];
  playlists?: Playlist[];
}

export interface ImportPlan {
  writes: ImportWrite[];
  table: TableParts;
  /** Old id to new id, for everything in the package (skipped ones point at what's in the game). */
  ids: Record<string, string>;
  counts: { added: number; replaced: number; skipped: number; reused: number };
  /** Player characters, for whoever adds them to take as their sheet (functions/src/workshop.ts). */
  characters: { id: string; doc: Character }[];
  /** What the game's origin record gains (games/{id}/gm/workshop `origins`), by origin key. */
  origins: Ledger;
  /** Origin keys the package points at that the game doesn't have (a required listing that isn't added). */
  missing: string[];
}

/**
 * The built-in statuses a package names ("preset:burn" on a Page from an older game), which a game
 * without them needs as effects of its own to show them in its library.
 */
export function builtInsNamed(pkg: SolpPackage): [string, EffectDef][] {
  const found = new Set<string>();
  const walk = (v: unknown): void => {
    if (typeof v === "string") {
      if (Object.prototype.hasOwnProperty.call(PRESET_EFFECTS, v)) found.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(pkg.contents);
  return [...found].sort().map((id) => [id, PRESET_EFFECTS[id]]);
}

/** Swaps every string that is an old id for its new one, anywhere in a value. */
export function remapIds<T>(value: T, ids: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return Object.prototype.hasOwnProperty.call(ids, v) ? ids[v] : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [Object.prototype.hasOwnProperty.call(ids, k) ? ids[k] : k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

const stripOwner = <T extends object>(doc: T, keys: string[]): T => {
  const out = { ...doc } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as T;
};

/** What an import did, e.g. "added 2, 5 already in the game, skipped 1". */
export function countsLine(c: { added: number; replaced: number; skipped: number; reused?: number }): string {
  return [c.added && `added ${c.added}`, c.reused && `${c.reused} already in the game`, c.replaced && `replaced ${c.replaced}`, c.skipped && `skipped ${c.skipped}`].filter(Boolean).join(", ") || "nothing new";
}

/**
 * What importing a package writes, with the GM's choice for each clash (its suggestion when missing).
 * What the game has already (matchPackage) is reused instead of copied.
 * Everything is cleaned the same way the editors clean it, and gets a fresh id unless it replaces or
 * skips something already in the game. `by` is the importer, who becomes the owner of what's added.
 * `builtIns` false is a game without the built-in statuses (shared/effects.ts builtInEffectsOn).
 */
export function planImport(
  pkg: SolpPackage,
  game: GameAssets,
  choices: Record<string, ClashChoice>,
  opts: { newId: () => string; now: number; by: string; builtIns?: boolean; ledger?: Ledger; listing?: string; match?: PackageMatch },
): ImportPlan {
  const match = opts.match ?? matchPackage(pkg, game, { ledger: opts.ledger, listing: opts.listing });
  const clashes = new Map(match.clashes.map((c) => [c.id, c]));
  const reuse = new Map(match.reused.map((r) => [r.id, r]));
  const ids: Record<string, string> = {};
  const skip = new Set<string>();
  const counts = { added: 0, replaced: 0, skipped: 0, reused: 0 };
  // What a required listing brought: the game's copy, through its origin record.
  const missing: string[] = [];
  for (const [id, origin] of Object.entries(pkg.external ?? {})) {
    const there = opts.ledger?.[origin];
    if (there) ids[id] = there.id;
    else missing.push(origin);
  }
  // Folders already in the game, by name: imported entries are filed into them.
  const folders = new Map(Object.entries(game.library ?? {}).filter(([, e]) => e.kind === "folder").map(([id, e]) => [`${e.parent ?? ""}/${e.name.trim().toLowerCase()}`, id]));
  for (const { key } of PACKAGE_KINDS) {
    for (const [id, doc] of Object.entries(pkg.contents[key] ?? {})) {
      const clash = clashes.get(id);
      const choice = clash ? (choices[id] ?? clash.suggest) : "both";
      const folder = key === "library" && (doc as LibraryEntry).kind === "folder" ? folders.get(`${(doc as LibraryEntry).parent ?? ""}/${(doc as LibraryEntry).name.trim().toLowerCase()}`) : undefined;
      const same = reuse.get(id);
      if (folder) {
        ids[id] = folder;
        skip.add(id);
      } else if (same) {
        // A second copy inside the package is pointed at the first, once that has its id (below).
        if (!same.inPackage) ids[id] = same.existingId;
        skip.add(id);
        counts.reused++;
      } else if (clash && choice !== "both") {
        ids[id] = clash.existingId;
        if (choice === "skip") skip.add(id);
        counts[choice === "skip" ? "skipped" : "replaced"]++;
      } else {
        ids[id] = opts.newId();
        counts.added++;
      }
    }
  }
  for (const r of match.reused) if (r.inPackage) ids[r.id] = ids[r.existingId];
  // The origin record: where each reusable thing came from, its copy here and its fingerprint now.
  const origins: Ledger = {};
  for (const k of DEDUPE_KINDS) {
    for (const id of Object.keys(pkg.contents[k] ?? {})) {
      const origin = originOf(pkg, id);
      const hash = match.hashes[id];
      if (!origin || !hash || !ids[id] || (k === "library" && (pkg.contents.library?.[id] as LibraryEntry).kind === "folder")) continue;
      const before = opts.ledger?.[origin];
      // Something the GM made that happens to match came from no listing.
      const theirs = reuse.has(id) && !reuse.get(id)!.inPackage && !before;
      const listing = before && before.id === ids[id] ? (before.listing ?? opts.listing) : theirs ? undefined : opts.listing;
      origins[origin] = { id: ids[id], hash, ...(listing ? { listing } : {}) };
    }
  }
  const writes: ImportWrite[] = [];
  if (opts.builtIns === false) {
    for (const [presetId, def] of builtInsNamed(pkg)) {
      // The status of that name the game or package has (the Workshop's Burn), or else a copy.
      const name = def.name.toLowerCase();
      const same = (all: Record<string, EffectDef> | undefined) => Object.entries(all ?? {}).find(([, d]) => d.kind === "status" && String(d.name ?? "").trim().toLowerCase() === name)?.[0];
      const inPkg = same(pkg.contents.effects);
      const inGame = same(game.effects);
      if (inPkg && !skip.has(inPkg)) ids[presetId] = ids[inPkg];
      else if (inGame) ids[presetId] = inGame;
      else {
        ids[presetId] = opts.newId();
        writes.push({ kind: "effects", id: ids[presetId], doc: cleanEffect({ ...structuredClone(def), updatedAt: opts.now }) as unknown as Record<string, unknown> });
        counts.added++;
      }
    }
  }
  const table: TableParts = {};
  // Each kept thing as [old id, new id, its doc with every pointer remapped].
  // A package with a credit line ("From the Workshop, by …") stamps it on everything that has none.
  const credit = cleanCredit(pkg.credit);
  const credited = <T,>(doc: T): T => (credit && doc && typeof doc === "object" && !cleanCredit((doc as { credit?: unknown }).credit) ? { ...doc, credit } : doc);
  const pairs = <T,>(k: PackageKind): [string, string, T][] =>
    Object.entries((pkg.contents[k] ?? {}) as Record<string, T>)
      .filter(([old]) => !skip.has(old))
      .map(([old, doc]) => [old, ids[old], k === "library" && (doc as LibraryEntry).kind === "folder" ? remapIds(doc, ids) : credited(remapIds(doc, ids))]);
  for (const [, id, d] of pairs("npcs")) {
    const { folder: _f, ...t } = normalizeNpc(d);
    writes.push({ kind: "npcs", id, doc: { ...t, updatedAt: opts.now } as unknown as Record<string, unknown> });
  }
  for (const [, id, d] of pairs("items")) {
    const t = cleanTemplate(d);
    if (t) writes.push({ kind: "items", id, doc: stripOwner(t, ["createdBy", "pending"]) as unknown as Record<string, unknown> });
  }
  for (const [, id, d] of pairs("equipment")) {
    // The new id goes on the doc too (firestore.rules checks it matches).
    writes.push({ kind: "equipment", id, doc: { ...cleanLibraryEquipment({ ...(d as object), id }, opts.now), id } as unknown as Record<string, unknown> });
  }
  for (const [, id, d] of pairs("effects")) {
    writes.push({ kind: "effects", id, doc: stripOwner(cleanEffect(d), ["createdBy", "approved", "pending"]) as unknown as Record<string, unknown> });
  }
  for (const [, id, d] of pairs("vfx")) writes.push({ kind: "vfx", id, doc: { ...cleanVfx(d), updatedAt: opts.now } as unknown as Record<string, unknown> });
  for (const [old, id, d] of pairs("library")) {
    // A picture, PDF or track whose file didn't come along has nothing to show.
    const file = (d as LibraryEntry).kind;
    if ((file === "image" || file === "pdf" || file === "audio") && !(d as LibraryEntry).url) continue;
    if (file === "audio" && !audioLink((d as LibraryEntry).url ?? "")) continue;
    const e = stripOwner(d as LibraryEntry, ["createdBy", "editedBy"]);
    // Shared by name with players of another game: nobody here, so it's the GM's alone again.
    const sharing = e.visibility === "some" ? { visibility: "gm" as const, sharedWith: [] } : { sharedWith: [] };
    writes.push({ kind: "library", id, doc: { ...e, ...sharing, createdBy: opts.by, editedBy: opts.by, updatedAt: opts.now } as unknown as Record<string, unknown> });
    const half = pkg.contents.libraryGm?.[old];
    if (half) writes.push({ kind: "libraryGm", id, doc: cleanGmDoc(remapIds(half, ids)) as unknown as Record<string, unknown> });
  }
  const maps = pairs("maps").map(([, id, d]) => cleanImportedMap({ ...(d as SavedMap), id, folder: undefined })).filter((m): m is SavedMap => !!m);
  if (maps.length) table.maps = maps;
  const scenes = pairs("scenes").map(([, id, d]) => cleanScene({ ...(d as Scene), id }));
  if (scenes.length) table.scenes = scenes;
  const playlists = pairs("playlists").map(([, id, d]) => cleanPlaylist({ ...(d as Playlist), id })).filter((p): p is Playlist => !!p);
  if (playlists.length) table.playlists = playlists;
  const characters = pairs<Character>("characters").map(([, id, d]) => {
    const { pendingEdits: _p, loadedAmmo: _a, ...sheet } = d;
    return { id, doc: { ...sheet, updatedAt: opts.now } as Character };
  });
  return { writes, table, ids, counts, characters, origins, missing };
}

// ---- Files (images and audio) ----

/**
 * Storage download URLs a package uses, which go in the zip so it works on its own. Audio stays a
 * link: games add audio by link only (no uploads), so an older game's uploaded track keeps playing
 * from where it is instead of being packed.
 */
export function packageFiles(pkg: SolpPackage): string[] {
  const out = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (/^https?:\/\/\S+\/v0\/b\/[^/]+\/o\//.test(v) && !isAudioFileUrl(v)) out.add(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(pkg.contents);
  return [...out];
}

/** Puts `to[url]` wherever a package uses `url` (files in the zip, then uploads in the new game). */
export function swapStrings<T>(value: T, to: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return Object.prototype.hasOwnProperty.call(to, v) ? to[v] : v;
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  return walk(value) as T;
}

/** A file in the zip is pointed at as "solp-file:files/3.png" inside package.json. */
export const FILE_REF = "solp-file:";

const EXT: Record<string, string> = {
  "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/avif": "avif", "image/bmp": "bmp",
  "audio/mpeg": "mp3", "audio/ogg": "ogg", "audio/wav": "wav", "audio/x-wav": "wav", "audio/webm": "weba", "audio/mp4": "m4a", "audio/aac": "aac", "audio/flac": "flac", "audio/x-m4a": "m4a",
  "application/pdf": "pdf",
};
const TYPE = Object.fromEntries(Object.entries(EXT).map(([t, e]) => [e, t]));

export function extensionOf(contentType: string): string | undefined {
  return EXT[contentType.split(";")[0].trim().toLowerCase()];
}

/** A packed file's type, from its name; undefined for anything the game can't store. */
export function typeOfFile(name: string): string | undefined {
  return TYPE[name.split(".").pop()?.toLowerCase() ?? ""];
}

/** Whether a Storage download URL is an audio file, by the file's name in it. */
export function isAudioFileUrl(url: string): boolean {
  const m = url.match(/\/o\/([^?#]+)/);
  if (!m) return false;
  let name: string;
  try {
    name = decodeURIComponent(m[1]);
  } catch {
    return false;
  }
  return !!typeOfFile(name)?.startsWith("audio/");
}

/**
 * Where an imported file goes in the new game's Storage (storage.rules): images with the GM's
 * assets, PDFs with the library's files. Audio isn't uploaded (games add audio by link only), so an
 * older package's audio files are left out and what used them is dropped.
 */
export function importPath(gameId: string, name: string, id: string): string | undefined {
  const type = typeOfFile(name);
  if (!type || type.startsWith("audio/")) return undefined;
  const ext = EXT[type];
  return type.startsWith("image/") ? `games/${gameId}/assets/imports/${id}.${ext}` : `games/${gameId}/library/imports/${id}.${ext}`;
}
