// The public Workshop: anyone signed in can publish what they made (a package, shared/packages.ts)
// and anyone can add it to a game they run. Everything here is plain data and checks, shared by the
// pages (src/screens/Workshop.tsx) and the Cloud Functions that do all the writing
// (functions/src/workshop.ts). Clients never write Workshop documents themselves.
//
// Firestore: workshop/{listingId} (what browse and the listing page read), its comments,
// workshopRatings/{listingId_uid}, reports/{id}, publicProfiles/{uid} and workshopLimits/{uid}.
// Storage: workshop/{listingId}/{version}/package.solp (read only by the functions) and a thumbnail.
import type { Character, NpcTemplate } from "./character.ts";
import { EFFECT_KINDS, PRESET_EFFECTS, type EffectDef, type EffectKind } from "./effects.ts";
import { libraryFacets, tagCounts } from "./facets.ts";
import type { LibraryEntry } from "./library.ts";
import { assetName, PACKAGE_KINDS, type ClashChoice, type PackageKind, type SolpPackage } from "./packages.ts";
import { proposeEdits } from "./permissions.ts";
import type { ListingPreview } from "./workshopPreview.ts";
import type { GearPiece } from "./loadGear.ts";
import type { PlayerEditKey } from "./types.ts";

/** Every listing is published under this one license; creators can't pick another. */
export const WORKSHOP_LICENSE = "CC BY-NC 4.0";
export const WORKSHOP_LICENSE_URL = "https://creativecommons.org/licenses/by-nc/4.0/";
/** Biggest package that can be published (the zip, images included). */
export const WORKSHOP_MAX_BYTES = 25 * 1024 * 1024;
/** Biggest a published package may grow to once unzipped (keeps a zip bomb out). */
export const WORKSHOP_UNZIPPED_MAX = 60 * 1024 * 1024;
/** Biggest thumbnail. The page makes one about 480 pixels wide, well under this. */
export const THUMB_MAX_BYTES = 512 * 1024;
/** What one account may keep published in Storage, all listings together. */
export const ACCOUNT_STORAGE_CAP = 500 * 1024 * 1024;
/** Versions a listing remembers in its history (the package of only the newest few is kept). */
export const MAX_VERSIONS = 30;
/** Contents lines a listing keeps for its page (titles only). */
export const MAX_CONTENT_LINES = 200;
export const MAX_TAGS = 8;
export const TITLE_MAX = 80;
export const DESCRIPTION_MAX = 4000;
export const CHANGELOG_MAX = 1000;
export const COMMENT_MAX = 1000;
export const PUBLIC_NAME_MAX = 40;

export type WorkshopType = "map" | "character" | "npc" | "encounter" | "item" | "equipment" | "effect" | "vfx" | "table" | "campaign" | "collection";

export const WORKSHOP_TYPES: { key: WorkshopType; label: string; one: string }[] = [
  { key: "map", label: "Maps", one: "Map" },
  { key: "character", label: "Characters", one: "Character" },
  { key: "npc", label: "NPCs", one: "NPC" },
  { key: "encounter", label: "Encounters", one: "Encounter" },
  { key: "item", label: "Items", one: "Item pack" },
  { key: "equipment", label: "Weapons & Armor", one: "Weapons & Armor" },
  { key: "effect", label: "Effects", one: "Effects" },
  { key: "vfx", label: "VFX", one: "VFX" },
  { key: "table", label: "Random tables", one: "Random table" },
  { key: "campaign", label: "Campaigns", one: "Campaign" },
  { key: "collection", label: "Collections", one: "Collection" },
];

/** The kinds a package can be published as: a collection holds other listings, not a package. */
export const PACKAGE_TYPES = WORKSHOP_TYPES.filter((t) => t.key !== "collection");

/** Most listings one collection holds. */
export const COLLECTION_MAX = 30;

/** One listing in a collection, with its title and creator as they were when it was added (for credit). */
export interface CollectionEntry {
  listingId: string;
  title: string;
  creatorName: string;
  type: WorkshopType;
}

/** Where a fork came from: shown as "Forked from {title} by {creatorName}" on the fork. */
export interface ForkSource {
  listingId: string;
  title: string;
  creatorName: string;
}

/** Whether a listing may be forked: on unless its creator switched it off. Collections aren't forked. */
export const forksAllowed = (l: Pick<Listing, "allowForks" | "type">) => l.type !== "collection" && l.allowForks !== false;

/** The credit a fork's copies carry: its own creator first, then the original's. */
export function forkCreditLine(creatorName: string, source: ForkSource): string {
  return `${creditLine(creatorName)} · forked from ${source.title} by ${source.creatorName}`;
}

/** A collection's listing ids, checked: known ids only, no repeats, at most COLLECTION_MAX. */
export function cleanCollectionIds(raw: unknown): string[] {
  const ids = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === "string" && /^[\w-]{1,64}$/.test(x));
  return [...new Set(ids)].slice(0, COLLECTION_MAX);
}

export const typeLabel = (t: WorkshopType) => WORKSHOP_TYPES.find((x) => x.key === t)?.one ?? "Listing";

/** pending: waiting for an admin; public: approved (or from a trusted publisher); rejected: turned down. */
export type VersionState = "pending" | "public" | "rejected";

/** One line of a listing's contents: what it holds, by name. */
export interface ContentLine {
  kind: PackageKind;
  name: string;
  /** Effects: what kind of effect (shared/effects.ts). Missing on listings published before 13 December. */
  ek?: EffectKind;
  /** Effects: the creator's build tags (shared/facets.ts), so the listing page can sort a big set by build. */
  tags?: string[];
  /** Effects: the names of the statuses it gives, pays off or guards against. */
  st?: string[];
}

/** A listing another one requires, as its page names it. */
export interface RequiredListing {
  listingId: string;
  title: string;
  creatorName: string;
}

export interface ListingVersion {
  n: number;
  at: number;
  changelog: string;
  summary: string;
  size: number;
  state: VersionState;
  /** Why an admin turned it down, shown to the creator. */
  reason?: string;
  contents: ContentLine[];
  rankMin?: number;
  rankMax?: number;
  automated: boolean;
  /** Which of its type's SUBTYPES it holds (passives, weapons…). Missing on versions published before. */
  subtypes?: string[];
  /** The build tags across its effects, most used first (shared/facets.ts). Missing when none. */
  builds?: { tag: string; n: number }[];
  /** Its thumbnail's download URL. */
  thumb?: string;
  /** What its card draws (shared/workshopPreview.ts). Kept only on the versions whose package is kept. */
  preview?: ListingPreview;
  /** A collection's listings in this version. */
  collection?: CollectionEntry[];
  /**
   * Browse sections it also shows under besides its type, picked by the creator: each type ("effect")
   * and each of that type's subtypes it holds ("effect:passive"). Missing when none.
   */
  sections?: string[];
  /** Listings this version needs, added along with it. */
  requires?: RequiredListing[];
}

export interface Listing {
  title: string;
  description: string;
  tags: string[];
  type: WorkshopType;
  creatorUid: string;
  /** The creator's public name (publicProfiles), never their email. */
  creatorName: string;
  /** "Admin" or "Trusted" beside their name, set by the functions (never the client), so names can't fake it. */
  creatorBadge?: CreatorBadge;
  /** Set by an admin: gone from browse, search and its link. Copies already added stay. */
  hidden: boolean;
  /** Set by the creator: left out of browse and search, but its link works. */
  unlisted: boolean;
  commentsOff: boolean;
  /** Approved and not hidden: anyone signed in can open it (the rules read this). */
  visible: boolean;
  /** Visible and not unlisted: it shows in browse and search (the rules read this too). */
  listed: boolean;
  /** Waiting for an admin: a version that isn't public or turned down yet. */
  pending: boolean;
  /** The version people add (0 until one is approved). */
  version: number;
  /** The newest version, which may still be pending. */
  latest: number;
  versions: ListingVersion[];
  /** The public version's contents, summary and Rank range, for cards and filters. */
  contents: ContentLine[];
  summary: string;
  rankMin?: number;
  rankMax?: number;
  /** Has effects that run themselves (not just text the GM reads). */
  automated: boolean;
  /** The public version's subtypes, for browse's narrower filters (array-contains). Missing on older listings. */
  subtypes?: string[];
  /** The public version's other sections (see ListingVersion.sections), for browse (array-contains). */
  sections?: string[];
  /** The public version's build tags with how many effects carry each (shared/facets.ts). Missing when none. */
  builds?: { tag: string; n: number }[];
  /** Thumbnail download URL. */
  thumb?: string;
  /** What the card draws when there's no thumbnail (shared/workshopPreview.ts). Missing on older listings. */
  preview?: ListingPreview;
  /** Lowercase words of the title and tags, for search. */
  words: string[];
  adds: number;
  ratingSum: number;
  ratingCount: number;
  ratingAvg: number;
  comments: number;
  createdAt: number;
  updatedAt: number;
  /** Set by the creator: others may Fork it and publish their own version (missing: allowed). */
  allowForks?: boolean;
  /** A fork: the listing it was made from. */
  forkOf?: ForkSource;
  /** How many listings were forked from this one. */
  forks?: number;
  /** A collection: the listings it bundles (from its public version). */
  collection?: CollectionEntry[];
  /** The title, description, tags and type of a version waiting for approval; they show once it's approved. */
  pendingMeta?: Pick<Listing, "title" | "description" | "tags" | "type" | "creatorName" | "words">;
}

export interface WorkshopComment {
  by: string;
  name: string;
  text: string;
  at: number;
  /** Written by the listing's creator (shown as a reply from them). */
  creator: boolean;
  /** The writer's badge when they wrote it. */
  badge?: CreatorBadge;
  /** The comment this answers. */
  replyTo?: string;
}

export interface PublicProfile {
  name: string;
  /** Games their listings were added to, all listings together. */
  adds: number;
  /** Their listings and updates go public with no approval. Set only by an admin. */
  trusted: boolean;
  /** Holds the admin claim (scripts/admin.mjs keeps this in step), for the badge on their page. */
  admin?: boolean;
  /** Bytes of packages and thumbnails they keep in Storage (ACCOUNT_STORAGE_CAP). */
  bytes: number;
  updatedAt: number;
}

export const REPORT_REASONS = [
  { key: "copyright", label: "Copyright" },
  { key: "offensive", label: "Offensive" },
  { key: "personal", label: "Personal information" },
  { key: "spam", label: "Spam" },
  { key: "broken", label: "Broken" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["key"];

export interface WorkshopReport {
  listingId: string;
  commentId?: string;
  reason: ReportReason;
  text: string;
  by: string;
  at: number;
  open: boolean;
  /** What the reported thing was called, for the admin's list. */
  title: string;
}

/** Whether a listing shows, from its parts (kept on the doc for the rules and queries). */
export function listingFlags(l: Pick<Listing, "version" | "hidden" | "unlisted">): Pick<Listing, "visible" | "listed"> {
  const visible = l.version > 0 && !l.hidden;
  return { visible, listed: visible && !l.unlisted };
}

/** "From the Workshop, by Ada · CC BY-NC 4.0": what every added copy keeps (shared/credit.ts). */
export function creditLine(creatorName: string): string {
  return `From the Workshop, by ${creatorName.trim() || "someone"} · ${WORKSHOP_LICENSE}`;
}

const oneLine = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim().slice(0, max) : "");

export function cleanTitle(v: unknown): string {
  return oneLine(v, TITLE_MAX);
}
export function cleanDescription(v: unknown): string {
  return text(v, DESCRIPTION_MAX);
}
export function cleanChangelog(v: unknown): string {
  return text(v, CHANGELOG_MAX);
}
export function cleanCommentText(v: unknown): string {
  return text(v, COMMENT_MAX);
}

/**
 * The badge beside a creator's name. Admins hold the admin claim (`npm run admin -- add`); trusted
 * publishers were trusted by an admin. Badges are written by the Cloud Functions only.
 */
export type CreatorBadge = "admin" | "trusted";
export const BADGE_LABEL: Record<CreatorBadge, string> = { admin: "Admin", trusted: "Trusted creator" };

export function badgeFor(who: { admin?: boolean; trusted?: boolean }): CreatorBadge | undefined {
  return who.admin ? "admin" : who.trusted ? "trusted" : undefined;
}

/** Names that pass for the site's own staff. Only admins may publish under one. */
export function soundsLikeStaff(name: string): boolean {
  return /\b(admin|administrator|moderator|mod|staff|official|solp|seed of light)\b/i.test(name.replace(/[_.-]+/g, " "));
}

/** A public name: shown on listings and the creator's page. Never an email address. */
export function cleanPublicName(v: unknown): string {
  const s = oneLine(v, PUBLIC_NAME_MAX);
  return s.includes("@") ? "" : s;
}

/** Tags: lowercase words and dashes, a few of them. */
export function cleanTags(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : [];
  const tags = list
    .map((t) => String(t).toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 24))
    .filter(Boolean);
  return [...new Set(tags)].slice(0, MAX_TAGS);
}

/** Words to search a listing by: its title's and its tags'. */
export function searchWords(title: string, tags: string[]): string[] {
  const words = `${title} ${tags.join(" ")}`
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  return [...new Set([...words, ...tags])].slice(0, 40);
}

/** The first word of a search, as the query looks it up (Firestore finds one word at a time). */
export function searchWord(q: string): string {
  return q.toLowerCase().split(/[^a-z0-9]+/).find((w) => w.length >= 2) ?? "";
}

// ---- What a package may hold ----

/** Library entries that can be published: random tables and encounters (and the folders they sit in). */
const PUBLISHABLE_LIBRARY = new Set(["folder", "table", "encounter"]);

/** The type a package most likely is, for the publish form to start on. */
export function guessType(pkg: SolpPackage): WorkshopType {
  const c = pkg.contents;
  const n = (k: PackageKind) => Object.keys(c[k] ?? {}).length;
  const library = Object.values(c.library ?? {}).filter((e) => e.kind !== "folder");
  if (n("characters")) return "character";
  if (library.some((e) => e.kind === "encounter")) return library.every((e) => e.kind === "encounter") && !n("items") && !n("vfx") ? "encounter" : "campaign";
  const kinds = PACKAGE_KINDS.map((k) => k.key).filter((k) => n(k) && !(k === "library" && !library.length));
  if (library.length && library.every((e) => e.kind === "table") && kinds.length === 1) return "table";
  if (kinds.length === 1) return ({ maps: "map", npcs: "npc", items: "item", equipment: "equipment", effects: "effect", vfx: "vfx" } as Partial<Record<PackageKind, WorkshopType>>)[kinds[0]] ?? "campaign";
  // An NPC brings its effects; a map brings nothing else. Weapons and Armor bring the effects their Passives and dice use.
  if (n("npcs") && kinds.every((k) => k === "npcs" || k === "effects" || k === "items" || k === "equipment")) return "npc";
  if (n("equipment") && kinds.every((k) => k === "equipment" || k === "effects")) return "equipment";
  return "campaign";
}

/** Whether a package holds what its listing's type says. */
export function typeFits(type: WorkshopType, pkg: SolpPackage): boolean {
  const c = pkg.contents;
  const has = (k: PackageKind) => Object.keys(c[k] ?? {}).length > 0;
  const library = Object.values(c.library ?? {});
  switch (type) {
    case "character":
      return Object.keys(c.characters ?? {}).length === 1;
    case "map":
      return has("maps");
    case "npc":
      return has("npcs");
    case "encounter":
      return library.some((e) => e.kind === "encounter");
    case "item":
      return has("items");
    case "equipment":
      return has("equipment");
    case "effect":
      return has("effects");
    case "vfx":
      return has("vfx");
    case "table":
      return library.some((e) => e.kind === "table");
    case "campaign":
      return PACKAGE_KINDS.some((k) => has(k.key));
    case "collection":
      return false;
  }
}

/**
 * Reasons a package can't be published, for the creator to read; empty when it can. Library
 * documents, handouts, people, scenes and music wait for a later update (the highest copyright
 * risk), and the GM's private notes never leave the game.
 */
/**
 * Strings that are links to other sites (the whole string is the link): in a package these are
 * pictures every player's browser would load from someone else's server, telling it who's playing.
 * Links written inside text (a description, a table row) are left alone.
 */
export function outsideLinks(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === "string") {
    if (/^\s*(https?:)?\/\/\S+\s*$/i.test(value)) into.add(value);
  } else if (Array.isArray(value)) {
    for (const v of value) outsideLinks(v, into);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) outsideLinks(v, into);
  }
  return into;
}

/**
 * A player's own sheet from a Workshop character they add (functions/src/workshop.ts): the same as if
 * they'd typed it in. Rank stays as it was (only the GM changes it), and parts of the sheet the GM
 * approves keep their saved values, with the character's in pendingEdits for the GM to approve.
 */
export function playerSheetFromWorkshop(sheet: Character, saved: Character, needApproval: PlayerEditKey[]): Character {
  const view: Character = { ...sheet, ownerId: saved.ownerId, rank: saved.rank };
  delete view.pendingEdits;
  return proposeEdits(view, saved, needApproval);
}

export function contentProblems(pkg: SolpPackage, type: WorkshopType): string[] {
  const c = pkg.contents;
  const out: string[] = [];
  if (!PACKAGE_KINDS.some((k) => Object.keys(c[k.key] ?? {}).length)) out.push("The package is empty.");
  if (Object.keys(c.scenes ?? {}).length) out.push("Scenes can't be published yet.");
  if (Object.keys(c.playlists ?? {}).length) out.push("Music can't be published yet.");
  if (Object.keys(c.libraryGm ?? {}).length) out.push("The GM's notes on people and factions can't be published.");
  const library = Object.values(c.library ?? {}) as LibraryEntry[];
  if (library.some((e) => !PUBLISHABLE_LIBRARY.has(e?.kind))) out.push("Only random tables and encounters can be published from the Campaign library for now.");
  if (Object.keys(c.characters ?? {}).length > 1) out.push("Publish one player character at a time.");
  if (Object.keys(c.characters ?? {}).length && type !== "character") out.push("A player character is published as a Character listing.");
  if (!out.length && !typeFits(type, pkg)) out.push(`This package doesn't hold a ${typeLabel(type).toLowerCase()}.`);
  // Images must travel inside the package, not as links into someone's game.
  if (/https?:\/\/[^"\s]*\/v0\/b\/[^/"\s]+\/o\//.test(JSON.stringify(c))) out.push("Put the images in the package (some are still links into your game).");
  else if (outsideLinks(c).size) out.push("Put the images in the package (some are links to other websites).");
  return out;
}

/** The narrower kinds browse can filter a type by: an Effects listing's kinds of effect, Weapons & Armor's two. */
export const SUBTYPES: Partial<Record<WorkshopType, { key: string; label: string }[]>> = {
  effect: EFFECT_KINDS.map((k) => ({ key: k.value, label: k.plural })),
  equipment: [
    { key: "weapon", label: "Weapons" },
    { key: "armor", label: "Armor" },
  ],
};

/** Which of its type's SUBTYPES a package holds, for browse to filter by (empty for other types). */
export function subtypesOf(pkg: SolpPackage, type: WorkshopType): string[] {
  const c = pkg.contents;
  const found = new Set<string>();
  if (type === "effect") for (const e of Object.values(c.effects ?? {})) found.add((e as EffectDef)?.kind ?? "status");
  if (type === "equipment") for (const e of Object.values(c.equipment ?? {})) found.add(e?.kind === "armor" ? "armor" : "weapon");
  return (SUBTYPES[type] ?? []).map((t) => t.key).filter((k) => found.has(k));
}

/** The types a package could also show under, besides its own: what it holds enough of. */
export function sectionChoices(pkg: SolpPackage, type: WorkshopType): WorkshopType[] {
  return PACKAGE_TYPES.map((t) => t.key).filter((t) => t !== type && typeFits(t, pkg));
}

/**
 * A version's extra browse sections (ListingVersion.sections) from the types its creator picked:
 * only ones that fit the package, each with the subtypes it holds ("effect", "effect:passive").
 */
export function sectionsOf(pkg: SolpPackage, type: WorkshopType, picked: unknown): string[] {
  const allowed = new Set(sectionChoices(pkg, type));
  const types = PACKAGE_TYPES.map((t) => t.key).filter((t) => Array.isArray(picked) && picked.includes(t) && allowed.has(t));
  return types.flatMap((t) => [t, ...subtypesOf(pkg, t).map((sub) => `${t}:${sub}`)]);
}

/** Whether a listing shows under a browse tab (and subtype), by its type or its extra sections. */
export function inSection(l: Pick<Listing, "type" | "subtypes" | "sections">, tab: WorkshopType, sub = ""): boolean {
  if (l.type === tab) return !sub || !!l.subtypes?.includes(sub);
  return !!l.sections?.includes(sub ? `${tab}:${sub}` : tab);
}

/** The listing page's contents list: names only, things you picked before what they need. */
export function contentLines(pkg: SolpPackage): ContentLine[] {
  const out: ContentLine[] = [];
  // Effects carry their kind, build tags and statuses, read with the built-in statuses' names too.
  const effects = (pkg.contents.effects ?? {}) as Record<string, EffectDef>;
  const library = { ...PRESET_EFFECTS, ...effects };
  const facets = Object.keys(effects).length ? libraryFacets(library) : {};
  for (const { key } of PACKAGE_KINDS) {
    for (const [id, doc] of Object.entries(pkg.contents[key] ?? {})) {
      if (key === "library" && (doc as LibraryEntry).kind === "folder") continue;
      const line: ContentLine = { kind: key, name: assetName(key, doc).slice(0, 80) };
      if (key === "effects") {
        const d = doc as EffectDef;
        line.ek = d.kind ?? "status";
        if (d.tags?.length) line.tags = d.tags.slice(0, 8);
        const st = [...new Set(Object.keys(facets[id]?.statuses ?? {}).map((sid) => library[sid]?.name?.trim()).filter((n): n is string => !!n))].sort().slice(0, 8);
        if (st.length) line.st = st;
      }
      out.push(line);
    }
  }
  return out.slice(0, MAX_CONTENT_LINES);
}

/** The build tags across a package's effects, for its listing (empty when none). */
export function buildsOf(pkg: SolpPackage): { tag: string; n: number }[] {
  return tagCounts(Object.values(pkg.contents.effects ?? {}) as EffectDef[]).slice(0, 20);
}

/** Lowest and highest Rank of the characters in a package, if any. */
export function rankRange(pkg: SolpPackage): { rankMin?: number; rankMax?: number } {
  const ranks = [...Object.values(pkg.contents.npcs ?? {}), ...Object.values(pkg.contents.characters ?? {})]
    .map((c) => (c as NpcTemplate | Character).rank)
    .filter((r): r is number => typeof r === "number" && Number.isFinite(r));
  return ranks.length ? { rankMin: Math.min(...ranks), rankMax: Math.max(...ranks) } : {};
}

/** Whether a package has effects that run themselves ("works with automated effects"). */
export function isAutomated(pkg: SolpPackage): boolean {
  return Object.values(pkg.contents.effects ?? {}).some((e) => Array.isArray((e as EffectDef).rules) && (e as EffectDef).rules.length > 0);
}

// ---- Images ----

const startsWith = (b: Uint8Array, sig: number[], at = 0) => sig.every((x, i) => b[at + i] === x);

/** A PNG, JPEG, GIF or WebP, by its first bytes (an SVG or anything else isn't). */
export function rasterType(b: Uint8Array): string | undefined {
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return undefined;
}

/**
 * The image without what a camera or editor wrote beside the picture (location, camera, comments):
 * a JPEG's APP1 to APP15 and comment segments, a PNG's text, time and EXIF chunks, a WebP's EXIF
 * and XMP chunks. The picture itself is untouched. Anything it can't read is returned as it was.
 */
export function stripImageMetadata(b: Uint8Array): Uint8Array {
  const type = rasterType(b);
  try {
    if (type === "image/jpeg") return stripJpeg(b);
    if (type === "image/png") return stripPng(b);
    if (type === "image/webp") return stripWebp(b);
  } catch {
    // Damaged: leave it, the browser will just fail to draw it.
  }
  return b;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function stripJpeg(b: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) throw new Error("bad marker");
    const marker = b[i + 1];
    // Start of scan: the picture data runs to the end.
    if (marker === 0xda) {
      parts.push(b.subarray(i));
      return concat(parts);
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    const end = i + 2 + len;
    if (end > b.length) throw new Error("short");
    const metadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (!metadata) parts.push(b.subarray(i, end));
    i = end;
  }
  throw new Error("no scan");
}

function stripPng(b: Uint8Array): Uint8Array {
  const drop = new Set(["tEXt", "iTXt", "zTXt", "eXIf", "tIME"]);
  const parts: Uint8Array[] = [b.subarray(0, 8)];
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
    const name = String.fromCharCode(b[i + 4], b[i + 5], b[i + 6], b[i + 7]);
    const end = i + 12 + len;
    if (end > b.length) throw new Error("short");
    if (!drop.has(name)) parts.push(b.subarray(i, end));
    i = end;
    if (name === "IEND") break;
  }
  return concat(parts);
}

function stripWebp(b: Uint8Array): Uint8Array {
  const drop = new Set(["EXIF", "XMP "]);
  const parts: Uint8Array[] = [];
  let i = 12;
  let flagsAt = -1;
  while (i + 8 <= b.length) {
    const name = String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
    const len = b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | ((b[i + 7] << 24) >>> 0);
    const end = i + 8 + len + (len % 2);
    if (end > b.length + 1) throw new Error("short");
    if (!drop.has(name)) {
      if (name === "VP8X") flagsAt = parts.reduce((n, p) => n + p.length, 12) + 8;
      parts.push(b.subarray(i, Math.min(end, b.length)));
    }
    i = end;
  }
  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  out.set(body, 12);
  const size = out.length - 8;
  out[4] = size & 0xff;
  out[5] = (size >> 8) & 0xff;
  out[6] = (size >> 16) & 0xff;
  out[7] = (size >>> 24) & 0xff;
  // The extended header says whether EXIF and XMP chunks follow: they no longer do.
  if (flagsAt >= 0) out[flagsAt] &= ~0x0c;
  return out;
}

// ---- Rate limits ----

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * How often one account may do each thing, enforced in the Cloud Functions. Creating games isn't
 * part of the Workshop but uses the same counter, so open sign-up can't make games without end.
 */
export const LIMITS = {
  publish: { n: 10, ms: DAY },
  createGame: { n: 10, ms: DAY },
  comment: { n: 20, ms: HOUR },
  report: { n: 20, ms: DAY },
  rate: { n: 60, ms: HOUR },
  add: { n: 60, ms: HOUR },
  /** TURN relay credentials (shared/turn.ts): a device asks about once every six hours, so this is plenty. */
  turn: { n: 40, ms: DAY },
} as const;
export type LimitKind = keyof typeof LIMITS;
/** When the account last did each thing, within the limit's window (workshopLimits/{uid}). */
export type Limits = Partial<Record<LimitKind, number[]>>;

/** Takes one turn at `kind` if the account has one left; `next` is what to save. */
export function takeLimit(limits: Limits | undefined, kind: LimitKind, now: number): { ok: true; next: Limits } | { ok: false; minutes: number } {
  const { n, ms } = LIMITS[kind];
  const recent = (limits?.[kind] ?? []).filter((t) => typeof t === "number" && t > now - ms && t <= now).sort((a, b) => a - b);
  if (recent.length >= n) return { ok: false, minutes: Math.max(1, Math.ceil((recent[0] + ms - now) / 60000)) };
  return { ok: true, next: { ...limits, [kind]: [...recent, now] } };
}

// ---- Ratings ----

/** A listing's rating totals after someone changes theirs (0: no rating). */
export function afterRating(l: Pick<Listing, "ratingSum" | "ratingCount">, before: number, after: number): Pick<Listing, "ratingSum" | "ratingCount" | "ratingAvg"> {
  const ratingSum = Math.max(0, l.ratingSum - (before || 0) + (after || 0));
  const ratingCount = Math.max(0, l.ratingCount - (before ? 1 : 0) + (after ? 1 : 0));
  return { ratingSum, ratingCount, ratingAvg: ratingCount ? Math.round((ratingSum / ratingCount) * 100) / 100 : 0 };
}

/** Each account's one upload slot (storage.rules allows no other name), so uploads can't pile up. */
export const UPLOAD_ID = "upload";

/** Storage paths (storage.rules): the creator's upload, then where the functions keep it. */
export const uploadPath = (uid: string, uploadId: string, part: "package" | "thumb") => `workshopUploads/${uid}/${uploadId}.${part === "package" ? "solp" : "thumb"}`;
export const packagePath = (listingId: string, n: number) => `workshop/${listingId}/${n}/package.solp`;
export const thumbPath = (listingId: string, n: number) => `workshop/${listingId}/thumb-${n}`;

// ---- What the Cloud Functions take and give back (functions/src/workshop.ts) ----

export interface PublishInput {
  uploadId: string;
  listingId?: string;
  title: string;
  description: string;
  tags: string[] | string;
  type: WorkshopType;
  changelog?: string;
  unlisted?: boolean;
  publicName: string;
  /** The creator confirmed the content rules and the license. */
  agree: boolean;
  /** A thumbnail was uploaded beside the package. */
  thumb?: boolean;
  /** For a player character: the game it's from. */
  gameId?: string;
  /** A new listing forked from this one (shared/workshop.ts forksAllowed). */
  forkOf?: string;
  /**
   * Workshop listings to require instead of bundling copies of what the package uses from them
   * (found through gameId's origin record, shared/dedupe.ts).
   */
  requires?: string[];
  /** Other kinds to show it under in browse, besides `type` (sectionsOf). */
  sections?: string[];
}

export interface CollectionInput {
  /** Leave out for a new collection. */
  listingId?: string;
  title: string;
  description: string;
  tags: string[] | string;
  publicName: string;
  agree: boolean;
  unlisted?: boolean;
  changelog?: string;
  /** The listings it holds, in order. */
  entries: string[];
}

export interface AddInput {
  listingId: string;
  gameId: string;
  /** For each clash (by its id in the package): Keep both, Replace or Skip. */
  choices?: Record<string, ClashChoice>;
  /** Only look: what's inside and what clashes, without adding anything. */
  dryRun?: boolean;
  /** A character listing: the player who gets it (the caller, for a player adding their own). */
  forUid?: string;
  /** Write over that player's sheet. */
  replaceSheet?: boolean;
  /**
   * Load one piece of gear (a key from `gear` in a look) onto a sheet instead of adding the listing:
   * a player's own, or for the GM the sheet of the player in forUid (shared/loadGear.ts). With
   * dryRun and "*", only lists the gear.
   */
  gear?: string;
}

export interface AddResult {
  version: number;
  /** "update": the game's copy of this very thing differs (see shared/packages.ts Clash); `suggest` is what happens without a choice. */
  clashes: { kind: string; id: string; name: string; reason?: "update"; suggest?: ClashChoice }[];
  /** What the game has already, which is used instead of adding a copy. */
  reused?: { kind: string; name: string }[];
  /** Listings it requires that are added first (`again`: in the game already, but something it needs is gone). */
  needs?: { listingId: string; title: string; again: boolean }[];
  /** The player named in forUid already has a sheet in this game. */
  sheetExists: boolean;
  counts?: { added: number; replaced: number; skipped: number; reused?: number };
  /** A look with gear "*": the Weapons, Armor and Augments in it. */
  gear?: GearPiece[];
  /** After loading gear: what happened to the sheet, to tell the player. */
  loaded?: string;
}

export type ModerationInput =
  | { action: "approve"; listingId: string; n: number }
  | { action: "reject"; listingId: string; n: number; reason: string }
  | { action: "hide" | "unhide"; listingId: string }
  | { action: "trust" | "untrust"; uid: string }
  | { action: "closeReport"; reportId: string };

/** Comments a listing shows at first, newest first; "Show older comments" reads this many more (hosting #5). */
export const COMMENT_PAGE = 20;

/**
 * One page of comments, read newest first with one extra to tell whether older ones remain: the page
 * in reading order (oldest first) and whether to offer "Show older comments".
 */
export function commentPage<T>(newestFirst: T[], size = COMMENT_PAGE): { page: T[]; older: boolean } {
  return { page: newestFirst.slice(0, size).reverse(), older: newestFirst.length > size };
}
