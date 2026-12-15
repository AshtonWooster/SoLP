// Telling that something coming in from the Workshop (or a .solp file) is already in the game, so an
// import reuses the game's copy instead of adding a duplicate. Two ways, used together:
//
// - The content fingerprint: a hash of a thing as an import would save it, leaving out what changes
//   with every copy (its id, credit, owner, timestamps, folder). A pointer to something else counts as
//   that thing's own fingerprint, so a Passive matches only if the status it inflicts matches too.
// - The origin record: games/{id}/gm/workshop `origins` maps where a thing first came from (its id in
//   the game it was made in) to the copy in this game and the fingerprint it had when it arrived, and
//   the listing it came with. It recognises a thing after its GM edited it, and tells "the creator
//   changed it since" from "nothing changed".
//
// Packages carry `origins` (for what came from the Workshop) and, for a listing that requires
// another, `external` (what's left out of it and comes from the required listing instead).
import { cleanEffect } from "./effects.ts";
import { cleanLibraryEquipment } from "./equipmentLibrary.ts";
import { cleanTemplate, normalizeNpc } from "./ruleset.ts";
import { cleanVfx } from "./vfx.ts";

/** The kinds an import can reuse. Maps, scenes and playlists go through the host; characters are a player's own. */
export const DEDUPE_KINDS = ["npcs", "items", "equipment", "effects", "vfx", "library"] as const;
export type DedupeKind = (typeof DEDUPE_KINDS)[number];

/** Where a thing in this game came from: the copy here, its fingerprint when it arrived, its listing. */
export interface OriginEntry {
  id: string;
  hash: string;
  /** The Workshop listing it came with (or was first published in, in its creator's game). */
  listing?: string;
}
/** games/{id}/gm/workshop `origins`, by origin key. */
export type Ledger = Record<string, OriginEntry>;

/** An origin key: a thing's id in the game it was made in. Short ids (an old export's "item1") aren't unique enough. */
export const ORIGIN_KEY = /^[A-Za-z0-9_-]{16,64}$/;
export const isOriginKey = (v: unknown): v is string => typeof v === "string" && ORIGIN_KEY.test(v);

/** A short, fast hash (cyrb53, public domain): not for security, only to tell contents apart. */
function cyrb53(next: (i: number) => number, length: number): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < length; i++) {
    const c = next(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
export const hashString = (s: string): string => cyrb53((i) => s.charCodeAt(i), s.length);
export const hashBytes = (b: Uint8Array): string => cyrb53((i) => b[i], b.length);

/** Fields that differ between copies of the same thing, wherever they are (an id is a copy's own). */
const NOISE_ANYWHERE = new Set(["id"]);
/** Fields on the thing itself that an import or the game sets. */
const NOISE_TOP = new Set(["credit", "updatedAt", "createdAt", "createdBy", "editedBy", "approved", "pending", "folder", "sharedWith", "visibility"]);

/** A thing as an import saves it (shared/packages.ts planImport cleans the same way). */
function cleaned(kind: DedupeKind, doc: unknown): unknown {
  switch (kind) {
    case "npcs":
      return normalizeNpc(doc);
    case "items":
      return cleanTemplate(doc) ?? undefined;
    case "equipment":
      return cleanLibraryEquipment(doc, 0, { fileRefs: true });
    case "effects":
      return cleanEffect(doc);
    case "vfx":
      return cleanVfx(doc);
    case "library":
      return doc;
  }
}

/**
 * The fingerprint of every thing of the kinds an import can reuse, by id. `file` swaps a picture's
 * link for something that stays the same between copies (the hash of its bytes), where that's known.
 */
export function fingerprints(
  contents: Partial<Record<string, Record<string, unknown>>>,
  file?: (s: string) => string | undefined,
  /**
   * For the origin record: a pointer to something with an origin counts as that origin, not its
   * contents, so a Passive is "changed" only when it itself changed, not the status it inflicts.
   */
  originOf?: (id: string) => string | undefined,
): Map<string, string> {
  const kindOf = new Map<string, string>();
  for (const [k, all] of Object.entries(contents)) if (all && typeof all === "object" && k !== "libraryGm") for (const id of Object.keys(all)) kindOf.set(id, k);
  const reusable = new Set<string>(DEDUPE_KINDS);
  const done = new Map<string, string>();
  const busy = new Set<string>();
  // A map, scene or playlist only counts by kind: its copy in a game is never quite the package's.
  const ref = (id: string): string => {
    const k = kindOf.get(id)!;
    if (!reusable.has(k)) return `@${k}`;
    const origin = originOf?.(id);
    if (origin) return `@o:${origin}`;
    if (busy.has(id)) return "@~";
    return `@${fp(id) ?? "?"}`;
  };
  const canon = (v: unknown, top: boolean, self: string): unknown => {
    if (typeof v === "string") return v !== self && kindOf.has(v) ? ref(v) : (file?.(v) ?? v);
    if (Array.isArray(v)) return v.map((x) => canon(x, false, self));
    if (v && typeof v === "object") {
      const out: [string, unknown][] = [];
      for (const [k, x] of Object.entries(v)) {
        if (x === undefined || NOISE_ANYWHERE.has(k) || (top && NOISE_TOP.has(k))) continue;
        out.push([kindOf.has(k) && k !== self ? ref(k) : k, canon(x, false, self)]);
      }
      return Object.fromEntries(out.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
    }
    return v;
  };
  const fp = (id: string): string | undefined => {
    if (done.has(id)) return done.get(id);
    const kind = kindOf.get(id) as DedupeKind;
    busy.add(id);
    let hash: string | undefined;
    try {
      const doc = cleaned(kind, (contents[kind] as Record<string, unknown>)[id]);
      if (doc !== undefined) hash = hashString(`${kind}|${JSON.stringify(canon(doc, true, id))}`);
    } catch {
      hash = undefined;
    }
    busy.delete(id);
    if (hash) done.set(id, hash);
    return hash;
  };
  for (const [id, k] of kindOf) if (reusable.has(k)) fp(id);
  return done;
}

/** A package's ledger entries pointed the other way: the game's id to where it came from. */
export function originsById(ledger: Ledger | undefined): Map<string, { key: string; entry: OriginEntry }> {
  const out = new Map<string, { key: string; entry: OriginEntry }>();
  for (const [key, entry] of Object.entries(ledger ?? {})) if (entry && typeof entry.id === "string") out.set(entry.id, { key, entry });
  return out;
}

/** A ledger read from Firestore, with anything malformed left out. */
export function cleanLedger(raw: unknown): Ledger {
  const out: Ledger = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const e = v as Partial<OriginEntry> | undefined;
    if (!isOriginKey(k) || !e || typeof e.id !== "string" || typeof e.hash !== "string") continue;
    out[k] = { id: e.id, hash: e.hash, ...(typeof e.listing === "string" ? { listing: e.listing } : {}) };
  }
  return out;
}
