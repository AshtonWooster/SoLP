// Finding things in the Campaign library (design/library-redesign in the project files): the
// shelves its pages show (what an entry is), filters and sorting, tags (an optional way to group
// entries across folders), and Quick find's search language (`kind:person in:Lore salt`).
//
// Everything here works on what the page has already loaded, in the browser: the library is one
// collection the page reads anyway, and game assets join Quick find only when the GM asks for them.
// Nothing here reads or writes the database.

import type { AssetRow, AssetType } from "./libraryAssets.ts";
import { ancestors, linkNames, parentOf, resolveLink, searchLibrary, type LibraryEntry, type LibraryKind } from "./library.ts";

type Entries = Record<string, LibraryEntry>;

// ---- Tags ----

/** Most tags one entry can carry (firestore.rules checks the same). */
export const MAX_TAGS = 12;
/** Longest tag. */
export const TAG_MAX = 30;

/** One tag, tidied: single spaces, no leading #, at most TAG_MAX characters. "" if nothing is left. */
export function cleanTag(tag: unknown): string {
  if (typeof tag !== "string") return "";
  return tag
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^#+\s*/, "")
    .slice(0, TAG_MAX)
    .trim();
}

/** Tags to save: tidied, each once (ignoring case), at most MAX_TAGS. */
export function cleanTags(tags: unknown): string[] {
  const out: string[] = [];
  for (const t of Array.isArray(tags) ? tags : []) {
    const c = cleanTag(t);
    if (c && !out.some((o) => o.toLowerCase() === c.toLowerCase())) out.push(c);
    if (out.length >= MAX_TAGS) break;
  }
  return out;
}

const hasTag = (e: LibraryEntry, tag: string) => (e.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase());

/** Every tag in the library with how many entries carry it, most used first. */
export function allTags(entries: Entries): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const e of Object.values(entries)) {
    for (const t of cleanTags(e.tags)) {
      const k = t.toLowerCase();
      const c = counts.get(k);
      if (c) c.count++;
      else counts.set(k, { tag: t, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

// ---- Shelves ----

/** The library's own shelves: each a set of entry kinds. Quests live in their own collection. */
export type CampaignShelf = "all" | "docs" | "people" | "tables" | "media";
export const CAMPAIGN_SHELVES: { key: CampaignShelf; label: string; kinds: LibraryKind[] }[] = [
  { key: "all", label: "Everything", kinds: ["doc", "image", "pdf", "audio", "person", "faction", "table", "encounter"] },
  { key: "docs", label: "Documents", kinds: ["doc"] },
  { key: "people", label: "People & factions", kinds: ["person", "faction"] },
  { key: "tables", label: "Tables & encounters", kinds: ["table", "encounter"] },
  { key: "media", label: "Handouts & media", kinds: ["image", "pdf", "audio"] },
];

/**
 * Where the page is: a shelf of the library, a folder, a tag, the pinned entries, quests, the
 * relationship board, or one kind of game asset. It's kept in the address (?in=…), so Back works
 * and a link opens the same place.
 */
export type LibraryPlace =
  | { at: "shelf"; shelf: CampaignShelf }
  | { at: "folder"; id: string }
  | { at: "tag"; tag: string }
  | { at: "pinned" }
  | { at: "quests" }
  | { at: "board" }
  | { at: "asset"; type: AssetType };

const ASSET_KEYS: AssetType[] = ["map", "character", "item", "equipment", "page", "effect", "vfx"];

/** Reads ?in=… ; anything unknown is the whole library. Also takes the old ?section=… links. */
export function placeOf(value: string | null, oldSection?: string | null): LibraryPlace {
  const v = value ?? "";
  if (v.startsWith("folder:")) return { at: "folder", id: v.slice(7) };
  if (v.startsWith("tag:")) return { at: "tag", tag: v.slice(4) };
  if (v === "pinned" || v === "quests" || v === "board") return { at: v };
  if (CAMPAIGN_SHELVES.some((s) => s.key === v)) return { at: "shelf", shelf: v as CampaignShelf };
  if (ASSET_KEYS.includes(v as AssetType)) return { at: "asset", type: v as AssetType };
  // Links from before the redesign: ?section=people|quests|map|…
  if (oldSection === "people") return { at: "shelf", shelf: "people" };
  if (oldSection === "quests") return { at: "quests" };
  if (ASSET_KEYS.includes(oldSection as AssetType)) return { at: "asset", type: oldSection as AssetType };
  return { at: "shelf", shelf: "all" };
}

/** The ?in=… value for a place ("" for the whole library). */
export function placeKey(p: LibraryPlace): string {
  switch (p.at) {
    case "shelf":
      return p.shelf;
    case "folder":
      return `folder:${p.id}`;
    case "tag":
      return `tag:${p.tag}`;
    case "asset":
      return p.type;
    default:
      return p.at;
  }
}

/** How many entries each shelf holds (free: the library is already loaded). */
export function shelfCounts(entries: Entries): Record<CampaignShelf, number> {
  const out = { all: 0, docs: 0, people: 0, tables: 0, media: 0 } as Record<CampaignShelf, number>;
  for (const e of Object.values(entries)) for (const s of CAMPAIGN_SHELVES) if (s.kinds.includes(e.kind)) out[s.key]++;
  return out;
}

/** How many entries sit anywhere inside a folder (its subfolders' too), not counting folders. */
export function folderCount(entries: Entries, folderId: string): number {
  let n = 0;
  for (const [id, e] of Object.entries(entries)) if (e.kind !== "folder" && (e.parent === folderId || ancestors(entries, id).includes(folderId))) n++;
  return n;
}

// ---- Filtering and sorting ----

export type SharedFilter = "" | "gm" | "all" | "some";
export type LibrarySort = "edited" | "name" | "kind";
export interface EntryFilter {
  kind?: LibraryKind | "";
  shared?: SharedFilter;
  tag?: string;
  /** Words to find in names and text. */
  query?: string;
}

const byName = (a: [string, LibraryEntry], b: [string, LibraryEntry]) => a[1].name.localeCompare(b[1].name, undefined, { numeric: true, sensitivity: "base" }) || a[0].localeCompare(b[0]);

/** Sorts a list: folders always first; then newest edit, name, or kind then name. */
export function sortEntries(list: [string, LibraryEntry][], sort: LibrarySort): [string, LibraryEntry][] {
  return [...list].sort((a, b) => {
    const folders = Number(b[1].kind === "folder") - Number(a[1].kind === "folder");
    if (folders) return folders;
    if (sort === "edited") return (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0) || byName(a, b);
    if (sort === "kind") return a[1].kind.localeCompare(b[1].kind) || byName(a, b);
    return byName(a, b);
  });
}

/** Whether an entry passes the Kind, Shared and Tag filters. */
export function passes(e: LibraryEntry, f: EntryFilter): boolean {
  if (f.kind && e.kind !== f.kind) return false;
  if (f.shared && (e.visibility ?? "gm") !== f.shared) return false;
  if (f.tag && !hasTag(e, f.tag)) return false;
  return true;
}

/**
 * What a place lists, filtered. A folder lists what's directly in it (its folders too); a shelf or
 * tag lists every entry that fits, wherever it's filed. With words to find, every place lists only
 * matches, best first.
 */
export function entriesAt(entries: Entries, place: LibraryPlace, f: EntryFilter = {}, sort: LibrarySort = "name", pins: string[] = []): [string, LibraryEntry][] {
  let list: [string, LibraryEntry][];
  if (place.at === "folder") list = Object.entries(entries).filter(([, e]) => parentOf(entries, e) === place.id);
  else if (place.at === "tag") list = Object.entries(entries).filter(([, e]) => e.kind !== "folder" && hasTag(e, place.tag));
  else if (place.at === "pinned") list = pins.filter((id) => entries[id]).map((id) => [id, entries[id]]);
  else if (place.at === "shelf") {
    const kinds = CAMPAIGN_SHELVES.find((s) => s.key === place.shelf)!.kinds;
    list = Object.entries(entries).filter(([, e]) => kinds.includes(e.kind));
  } else list = [];
  list = list.filter(([, e]) => e.kind === "folder" ? !f.kind && !f.shared && !f.tag && !f.query?.trim() : passes(e, f));
  if (f.query?.trim()) {
    const order = new Map(searchLibrary(Object.fromEntries(list), f.query).map(([id], i) => [id, i]));
    return list.filter(([id]) => order.has(id)).sort((a, b) => order.get(a[0])! - order.get(b[0])!);
  }
  return sortEntries(list, sort);
}

/** How many other documents link to each entry by [[name]], worked out once for the whole list. */
export function inboundCounts(entries: Entries): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, e] of Object.entries(entries)) {
    if (e.kind !== "doc") continue;
    const seen = new Set<string>();
    for (const n of linkNames(e.body ?? "")) {
      const to = resolveLink(entries, n);
      if (to && to !== id && !seen.has(to)) {
        seen.add(to);
        out[to] = (out[to] ?? 0) + 1;
      }
    }
  }
  return out;
}

/** "just now", "5m", "3h", "2d", "3w", or a date, for an edit's age. */
export function ageLabel(at: number | undefined, now = Date.now()): string {
  if (!at) return "";
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  if (d < 60) return `${Math.floor(d / 7)}w`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: d > 300 ? "numeric" : undefined });
}

/** The most recently edited entries (not folders), newest first. */
export function recentEntries(entries: Entries, n = 8): [string, LibraryEntry][] {
  return Object.entries(entries)
    .filter(([, e]) => e.kind !== "folder")
    .sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0) || byName(a, b))
    .slice(0, n);
}

/** A few words from a document to show under its name: its text without Markdown, cut short. */
export function snippet(body: string | undefined, max = 140): string {
  const text = String(body ?? "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

// ---- Quick find ----

/** A Quick find search, split into its filters and its words. */
export interface FindQuery {
  words: string;
  kind?: LibraryKind | AssetType;
  /** A folder's name, matched against every folder on the entry's path. */
  folder?: string;
  tag?: string;
  shared?: Exclude<SharedFilter, "">;
  /** Edited within this many days. */
  days?: number;
}

const KIND_WORDS: Record<string, LibraryKind | AssetType> = {
  doc: "doc", docs: "doc", document: "doc", documents: "doc", note: "doc", notes: "doc",
  person: "person", people: "person", npc: "person", faction: "faction", factions: "faction",
  table: "table", tables: "table", encounter: "encounter", encounters: "encounter",
  image: "image", images: "image", picture: "image", pdf: "pdf", pdfs: "pdf", audio: "audio", music: "audio",
  map: "map", maps: "map", character: "character", characters: "character", enemy: "character", enemies: "character",
  item: "item", items: "item", equipment: "equipment", weapon: "equipment", armor: "equipment", armour: "equipment",
  page: "page", pages: "page", effect: "effect", effects: "effect", vfx: "vfx",
};
const SHARED_WORDS: Record<string, Exclude<SharedFilter, "">> = { everyone: "all", all: "all", players: "all", me: "gm", gm: "gm", private: "gm", some: "some", named: "some" };
const EDITED_DAYS: Record<string, number> = { today: 1, day: 1, week: 7, month: 31, year: 366 };

/** The filters Quick find understands, to suggest under the box. */
export const FIND_HINTS = ["kind:person", "in:Lore", "tag:clue", "shared:everyone", "edited:week"];

/**
 * Splits `kind:person in:"Act I" salt` into filters and words. A value with spaces goes in quotes.
 * Filters it doesn't understand stay in the words.
 */
export function parseFind(text: string): FindQuery {
  const q: FindQuery = { words: "" };
  const words: string[] = [];
  for (const m of text.matchAll(/(\w+):(?:"([^"]*)"?|(\S*))|"([^"]*)"?|(\S+)/g)) {
    const [whole, key, quoted, bare] = m;
    if (key) {
      const value = (quoted ?? bare ?? "").trim();
      const k = key.toLowerCase();
      const v = value.toLowerCase();
      if (k === "kind" && KIND_WORDS[v]) q.kind = KIND_WORDS[v];
      else if ((k === "in" || k === "folder") && value) q.folder = value;
      else if (k === "tag" && cleanTag(value)) q.tag = cleanTag(value);
      else if (k === "shared" && SHARED_WORDS[v]) q.shared = SHARED_WORDS[v];
      else if (k === "edited" && (EDITED_DAYS[v] || /^\d{1,3}d?$/.test(v))) q.days = EDITED_DAYS[v] ?? parseInt(v, 10);
      else if (!value) continue; // "kind:" while still typing
      else words.push(whole);
    } else words.push(m[4] ?? m[5]);
  }
  q.words = words.join(" ").trim();
  return q;
}

export interface FoundEntry {
  id: string;
  entry: LibraryEntry;
  /** Where it's filed, e.g. "Locations / Districts". */
  path: string;
  /** Words around the first match in its text, when the name doesn't match. */
  context?: string;
}

/** The words around the first of `words` in `text`, for a result's second line. */
export function matchContext(text: string, words: string, width = 70): string | undefined {
  const flat = snippet(text, 100_000);
  const lower = flat.toLowerCase();
  const first = words
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => lower.indexOf(w))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b)[0];
  if (first === undefined) return undefined;
  const start = Math.max(0, first - Math.floor(width / 3));
  const end = Math.min(flat.length, start + width);
  return `${start > 0 ? "…" : ""}${flat.slice(start, end).trim()}${end < flat.length ? "…" : ""}`;
}

/** Library entries that fit a Quick find search, best first. Folders are found by name too. */
export function findEntries(entries: Entries, q: FindQuery, now = Date.now(), limit = 30): FoundEntry[] {
  const folderMatch = q.folder?.toLowerCase();
  const ok = (id: string, e: LibraryEntry) => {
    if (q.kind && e.kind !== q.kind) return false;
    if (q.tag && !hasTag(e, q.tag)) return false;
    if (q.shared && (e.visibility ?? "gm") !== q.shared) return false;
    if (q.days && now - (e.updatedAt ?? 0) > q.days * 86_400_000) return false;
    if (folderMatch && !ancestorsOf(entries, id).some((f) => entries[f]?.name.toLowerCase().includes(folderMatch))) return false;
    return true;
  };
  const pool = Object.fromEntries(Object.entries(entries).filter(([id, e]) => ok(id, e)));
  const pathOf = (id: string) => ancestorsOf(entries, id).reverse().map((f) => entries[f].name).join(" / ");
  let hits: [string, LibraryEntry][];
  if (q.words) {
    hits = searchLibrary(pool, q.words);
    if (!q.kind || q.kind === "folder") {
      const words = q.words.toLowerCase().split(/\s+/);
      const folders = Object.entries(pool).filter(([, e]) => e.kind === "folder" && words.every((w) => e.name.toLowerCase().includes(w)));
      hits = [...folders, ...hits];
    }
  } else {
    const anyFilter = q.kind || q.tag || q.shared || q.days || q.folder;
    hits = anyFilter ? sortEntries(Object.entries(pool).filter(([, e]) => e.kind !== "folder"), "edited") : recentEntries(entries);
  }
  return hits.slice(0, limit).map(([id, entry]) => {
    const nameHit = q.words && q.words.toLowerCase().split(/\s+/).every((w) => entry.name.toLowerCase().includes(w));
    const context = q.words && !nameHit ? matchContext(entry.body ?? "", q.words) : undefined;
    return { id, entry, path: pathOf(id), ...(context ? { context } : {}) };
  });
}

/** An entry's folders, nearest first (an entry's own parent included). */
function ancestorsOf(entries: Entries, id: string): string[] {
  const e = entries[id];
  if (!e) return [];
  const parent = parentOf(entries, e);
  return parent ? [parent, ...ancestors(entries, parent)] : [];
}

/** Game assets that fit a Quick find search (kind and words only: they have no folders, tags or sharing here). */
export function findAssets(rows: AssetRow[], q: FindQuery, limit = 20): AssetRow[] {
  if (q.tag || q.shared || q.days) return [];
  const libraryKind = q.kind && !ASSET_KEYS.includes(q.kind as AssetType);
  if (libraryKind) return [];
  const words = q.words.toLowerCase().split(/\s+/).filter(Boolean);
  const folder = q.folder?.toLowerCase();
  return rows
    .filter((r) => (!q.kind || r.type === q.kind) && (!folder || r.group.toLowerCase().includes(folder)))
    .map((r) => {
      const name = r.name.toLowerCase();
      const rest = `${r.detail} ${r.group} ${r.text ?? ""}`.toLowerCase();
      return { r, ok: words.every((w) => name.includes(w) || rest.includes(w)), score: words.filter((w) => name.includes(w)).length };
    })
    .filter((x) => x.ok && (words.length || q.kind))
    .sort((a, b) => b.score - a.score || a.r.name.localeCompare(b.r.name))
    .slice(0, limit)
    .map((x) => x.r);
}
