// The Campaign library: the GM's folders of documents, images, PDFs and audio links for the campaign
// (lore, locations, handouts, session notes). Each entry is its own document in
// games/{gameId}/library/{entryId}, so lists load one small document per entry and an edit
// rewrites only that entry.
//
// Every entry is the GM's alone until they share it: with everyone, or with chosen players. Players
// read shared entries only while "Players can read shared library entries" is on in Game settings
// (firestore.rules enforces both). Folders are never shared: they're how the GM files things, and
// their names can give away what's coming.
//
// Documents are written in a small Markdown (headings, bold, italics, lists, quotes, links,
// images and [[links]] to other entries), parsed here into blocks the screens draw as React
// elements. Nothing is ever put on the page as HTML, so a document can't carry a script.

import type { PublicCard } from "./people.ts";
import { newRollTable, type RollTable } from "./randomTables.ts";
import { newEncounter, type Encounter } from "./encounters.ts";

export type LibraryKind = "folder" | "doc" | "image" | "pdf" | "audio" | "person" | "faction" | "table" | "encounter";
/** Who can read an entry: the GM only, every player, or the players in `sharedWith`. */
export type LibraryVisibility = "gm" | "all" | "some";

export interface LibraryEntry {
  /** "From the Workshop, by …" on a copy added from the Workshop (shared/credit.ts). */
  credit?: string;
  kind: LibraryKind;
  name: string;
  /** The folder it's in; missing or empty at the top level. */
  parent?: string;
  visibility: LibraryVisibility;
  /** The players it's shared with when `visibility` is "some" (uids). */
  sharedWith: string[];
  /** A document's text, in the library's Markdown (also a person's or faction's description). */
  body?: string;
  /** What players may read about a person or faction beyond its description (shared/people.ts). */
  card?: PublicCard;
  /** A random table's die and rows (shared/randomTables.ts). */
  rolls?: RollTable;
  /** A prepared encounter's plan (shared/encounters.ts). Encounters are never shared with players. */
  encounter?: Encounter;
  /**
   * Words that group entries across folders, like "clue" or "Act II" (shared/libraryBrowse.ts
   * cleanTags). Only the GM adds them. Optional: entries saved before tags existed have none.
   */
  tags?: string[];
  /** Who made it (uid): the GM, or a player while "Players can add and edit shared notes" is on. */
  createdBy?: string;
  /** Who saved it last (uid). */
  editedBy?: string;
  /**
   * A session recap (shared/sessions.ts): a document made when the GM ended a session. With
   * "Players can read session recaps" on, players read it from the game page once it's shared with everyone.
   */
  recap?: boolean;
  sessionId?: string;
  /** An uploaded file's download URL (images, PDFs), or an audio entry's link (shared/sound.ts audioLink). */
  url?: string;
  /** The uploaded file's type, e.g. "application/pdf". */
  contentType?: string;
  /** The uploaded file's size in bytes. */
  size?: number;
  createdAt: number;
  updatedAt: number;
}

export const LIBRARY_KINDS: { key: Exclude<LibraryKind, "folder">; label: string; plural: string }[] = [
  { key: "doc", label: "Document", plural: "Documents" },
  { key: "image", label: "Image", plural: "Images" },
  { key: "pdf", label: "PDF", plural: "PDFs" },
  { key: "audio", label: "Audio", plural: "Audio" },
  { key: "person", label: "Person", plural: "People" },
  { key: "faction", label: "Faction", plural: "Factions" },
  { key: "table", label: "Random table", plural: "Random tables" },
  { key: "encounter", label: "Encounter", plural: "Encounters" },
];

/** Kinds that stay the GM's: never shared with players (folders, and encounters, which hold the GM's plans). */
export function gmOnlyKind(kind: LibraryKind): boolean {
  return kind === "folder" || kind === "encounter";
}

/** Entries written in the library's Markdown: documents, and people's and factions' descriptions. */
export function hasBody(kind: LibraryKind): boolean {
  return kind === "doc" || kind === "person" || kind === "faction";
}

export const LIBRARY_NAME_MAX = 80;
/** A document's longest text. Firestore holds 1 MiB per document; this keeps well under it. */
export const LIBRARY_BODY_MAX = 100_000;
/** Most entries (folders included) one game's library can hold. */
export const MAX_LIBRARY_ENTRIES = 2000;
/** Most players one entry can be shared with by name. */
export const MAX_SHARED_WITH = 50;
/** Deepest a folder can sit, so the tree stays readable on a phone. */
export const MAX_FOLDER_DEPTH = 8;

/** The upload limits, matched by storage.rules. Images go through the image resizer first. */
export const LIBRARY_FILE_LIMITS: Record<"pdf", { types: string[]; maxBytes: number; label: string }> = {
  pdf: { types: ["application/pdf"], maxBytes: 20 * 1024 * 1024, label: "PDFs must be under 20 MB." },
};

/**
 * Audio goes in the library as a link (YouTube, SoundCloud or an audio file hosted elsewhere), never
 * as an upload: every screen that plays a track downloads it, and Storage downloads are the game's
 * main hosting cost. Audio files are recognized only to say so.
 */
export const AUDIO_BY_LINK = "Audio goes in the library as a link (YouTube, SoundCloud, or an audio file's own link), not as an upload. Use + Audio link.";

/** Folders a new library starts with, so the GM has somewhere to put things. */
export const STARTER_FOLDERS = ["Lore", "Locations", "Handouts", "Session notes"];

/** The kind of upload a file is, by its type, or undefined if the library can't hold it. */
export function fileKind(contentType: string): "image" | "pdf" | "audio" | undefined {
  if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(contentType)) return "image";
  if (LIBRARY_FILE_LIMITS.pdf.types.includes(contentType)) return "pdf";
  if (contentType.startsWith("audio/")) return "audio";
  return undefined;
}

/** Why a file can't be uploaded, or "" if it can (audio never can: it's added by link). */
export function fileProblem(contentType: string, size: number): string {
  const kind = fileKind(contentType);
  if (!kind) return "The library holds documents, images (PNG, JPEG, GIF, WebP) and PDFs. Audio goes in as a link.";
  if (kind === "image") return "";
  if (kind === "audio") return AUDIO_BY_LINK;
  return size > LIBRARY_FILE_LIMITS[kind].maxBytes ? LIBRARY_FILE_LIMITS[kind].label : "";
}

export function cleanName(name: unknown, fallback: string): string {
  return (
    String(name ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, LIBRARY_NAME_MAX) || fallback
  );
}

/** A new entry, ready to save. */
export function newEntry(
  kind: LibraryKind,
  a: { name?: string; parent?: string; now: number; by?: string } & Partial<Pick<LibraryEntry, "url" | "contentType" | "size" | "body" | "visibility" | "rolls" | "encounter">>,
): LibraryEntry {
  const fallback = kind === "folder" ? "New folder" : kind === "doc" ? "Untitled document" : kind === "person" ? "New person" : kind === "faction" ? "New faction" : kind === "table" ? "New table" : kind === "encounter" ? "New encounter" : "Untitled";
  return {
    kind,
    name: cleanName(a.name, fallback),
    ...(a.parent ? { parent: a.parent } : {}),
    visibility: a.visibility === "all" && !gmOnlyKind(kind) ? "all" : "gm",
    sharedWith: [],
    ...(a.by ? { createdBy: a.by, editedBy: a.by } : {}),
    ...(hasBody(kind) ? { body: String(a.body ?? "").slice(0, LIBRARY_BODY_MAX) } : {}),
    ...(kind === "person" || kind === "faction" ? { card: {} } : {}),
    ...(kind === "table" ? { rolls: a.rolls ?? newRollTable() } : {}),
    ...(kind === "encounter" ? { encounter: a.encounter ?? newEncounter() } : {}),
    ...(a.url ? { url: a.url } : {}),
    ...(a.contentType ? { contentType: a.contentType } : {}),
    ...(a.size !== undefined ? { size: a.size } : {}),
    createdAt: a.now,
    updatedAt: a.now,
  };
}

// ---- Sharing ----

/** Whether this player may read an entry, with the Game setting on. The GM reads everything. */
export function sharedWithPlayer(e: Pick<LibraryEntry, "kind" | "visibility" | "sharedWith">, uid: string): boolean {
  if (gmOnlyKind(e.kind)) return false;
  return e.visibility === "all" || (e.visibility === "some" && (e.sharedWith ?? []).includes(uid));
}

/** Who an entry is shared with, in words: "Only you", "Everyone", "Ann and Ben". */
export function sharingLabel(e: Pick<LibraryEntry, "visibility" | "sharedWith">, names: Record<string, string>): string {
  if (e.visibility === "all") return "Everyone";
  if (e.visibility === "some") {
    const who = (e.sharedWith ?? []).map((uid) => names[uid] ?? "a player who left");
    if (!who.length) return "Only you";
    return who.length === 1 ? who[0] : `${who.slice(0, -1).join(", ")} and ${who[who.length - 1]}`;
  }
  return "Only you";
}

/** The sharing to save: "some" with nobody picked is the same as GM only. */
export function cleanSharing(visibility: LibraryVisibility, sharedWith: string[]): Pick<LibraryEntry, "visibility" | "sharedWith"> {
  const who = [...new Set(sharedWith.filter((u) => typeof u === "string" && u))].slice(0, MAX_SHARED_WITH);
  if (visibility === "some" && who.length) return { visibility, sharedWith: who };
  return { visibility: visibility === "all" ? "all" : "gm", sharedWith: [] };
}

// ---- Folders ----

/** A folder's ancestors' ids, nearest first. Stops at a missing folder or a loop. */
export function ancestors(entries: Record<string, LibraryEntry>, id: string | undefined): string[] {
  const out: string[] = [];
  let at = id ? entries[id]?.parent : undefined;
  while (at && entries[at]?.kind === "folder" && !out.includes(at) && at !== id) {
    out.push(at);
    at = entries[at].parent;
  }
  return out;
}

/** The names from the top level down to this folder, for a breadcrumb. */
export function folderPath(entries: Record<string, LibraryEntry>, folderId: string | undefined): { id: string; name: string }[] {
  if (!folderId || entries[folderId]?.kind !== "folder") return [];
  return [folderId, ...ancestors(entries, folderId)].reverse().map((id) => ({ id, name: entries[id].name }));
}

/** Where an entry really sits: its folder if that folder still exists, else the top level (""). */
export function parentOf(entries: Record<string, LibraryEntry>, e: Pick<LibraryEntry, "parent">): string {
  return e.parent && entries[e.parent]?.kind === "folder" ? e.parent : "";
}

/** Why `id` can't move into `folderId` ("" = top level), or "" if it can. */
export function moveProblem(entries: Record<string, LibraryEntry>, id: string, folderId: string): string {
  const e = entries[id];
  if (!e) return "That entry is gone.";
  if (!folderId) return "";
  const target = entries[folderId];
  if (!target || target.kind !== "folder") return "That folder is gone.";
  if (e.kind !== "folder") return "";
  if (folderId === id || ancestors(entries, folderId).includes(id)) return "A folder can't go inside itself.";
  if (folderDepth(entries, folderId) + 1 + subtreeDepth(entries, id) > MAX_FOLDER_DEPTH) return `Folders can go ${MAX_FOLDER_DEPTH} deep.`;
  return "";
}

/** How deep a folder sits: 1 at the top level. */
export function folderDepth(entries: Record<string, LibraryEntry>, folderId: string): number {
  return ancestors(entries, folderId).length + 1;
}

/** How many folder levels sit below this folder (0 if none). */
function subtreeDepth(entries: Record<string, LibraryEntry>, folderId: string, seen = new Set<string>()): number {
  if (seen.has(folderId)) return 0;
  seen.add(folderId);
  let deepest = 0;
  for (const [id, e] of Object.entries(entries)) {
    if (e.kind === "folder" && e.parent === folderId) deepest = Math.max(deepest, 1 + subtreeDepth(entries, id, seen));
  }
  return deepest;
}

/** What's directly in a folder ("" = top level): folders first, then by name. */
export function childrenOf(entries: Record<string, LibraryEntry>, folderId: string): [string, LibraryEntry][] {
  return Object.entries(entries)
    .filter(([, e]) => parentOf(entries, e) === folderId)
    .sort(byFolderThenName);
}

export function byFolderThenName([aId, a]: [string, LibraryEntry], [bId, b]: [string, LibraryEntry]): number {
  return Number(b.kind === "folder") - Number(a.kind === "folder") || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || aId.localeCompare(bId);
}

/**
 * Deleting a folder never deletes what's in it: its entries and folders move up to the folder it
 * was in. Returns the moves to make (id → new parent, "" = top level).
 */
export function folderDeleteMoves(entries: Record<string, LibraryEntry>, folderId: string): Record<string, string> {
  const up = parentOf(entries, entries[folderId] ?? {});
  const moves: Record<string, string> = {};
  for (const [id, e] of Object.entries(entries)) if (id !== folderId && e.parent === folderId) moves[id] = up;
  return moves;
}

// ---- Search and links ----

/** Entries (not folders) whose name or text has every word of the query, best matches first. */
export function searchLibrary(entries: Record<string, LibraryEntry>, query: string, kind?: LibraryKind): [string, LibraryEntry][] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const hits: { id: string; e: LibraryEntry; score: number }[] = [];
  for (const [id, e] of Object.entries(entries)) {
    if (e.kind === "folder" || (kind && e.kind !== kind)) continue;
    const name = e.name.toLowerCase();
    const c = e.card;
    const rows = (e.rolls?.rows.map((r) => `${r.text} ${r.itemName ?? ""}`).join(" ") ?? "") + (e.encounter ? ` ${e.encounter.groups.map((g) => g.name).join(" ")} ${e.encounter.notes ?? ""}` : "");
    const body = `${e.body ?? ""} ${c ? [c.role, c.location, c.met].filter(Boolean).join(" ") : ""} ${rows}`.toLowerCase();
    if (!words.every((w) => name.includes(w) || body.includes(w))) continue;
    hits.push({ id, e, score: words.filter((w) => name.includes(w)).length });
  }
  return hits.sort((a, b) => b.score - a.score || a.e.name.localeCompare(b.e.name)).map((h) => [h.id, h.e]);
}

/** The entry a [[link]] names: same name, ignoring case; documents first, then the oldest. */
export function resolveLink(entries: Record<string, LibraryEntry>, name: string): string | undefined {
  const want = name.trim().toLowerCase();
  if (!want) return undefined;
  return Object.entries(entries)
    .filter(([, e]) => e.kind !== "folder" && e.name.toLowerCase() === want)
    .sort(([, a], [, b]) => Number(b.kind === "doc") - Number(a.kind === "doc") || a.createdAt - b.createdAt)[0]?.[0];
}

/** Every [[link]] name in a document, once each. */
export function linkNames(body: string): string[] {
  return [...new Set([...body.matchAll(/\[\[([^\]\n]{1,80})\]\]/g)].map((m) => m[1].trim()).filter(Boolean))];
}

/** The documents that link to this entry by name ("What links here"). */
export function backlinks(entries: Record<string, LibraryEntry>, id: string): [string, LibraryEntry][] {
  const target = entries[id];
  if (!target) return [];
  return Object.entries(entries)
    .filter(([otherId, e]) => otherId !== id && e.kind === "doc" && linkNames(e.body ?? "").some((n) => resolveLink(entries, n) === id))
    .sort(byFolderThenName);
}

// ---- The library's Markdown ----

export type Inline =
  | { t: "text"; text: string }
  | { t: "bold"; children: Inline[] }
  | { t: "italic"; children: Inline[] }
  | { t: "code"; text: string }
  | { t: "link"; href: string; children: Inline[] }
  | { t: "entry"; name: string };

export type Block =
  | { t: "heading"; level: 1 | 2 | 3; children: Inline[] }
  | { t: "paragraph"; children: Inline[] }
  | { t: "list"; ordered: boolean; items: Inline[][] }
  | { t: "quote"; children: Inline[] }
  | { t: "image"; src: string; alt: string }
  | { t: "rule" };

/** Only web links and mail links: never javascript:, data: or anything else a browser would run. */
export function safeHref(href: string): string | undefined {
  const h = href.trim();
  return /^(https?:\/\/|mailto:)[^\s<>"]+$/i.test(h) ? h : undefined;
}

/** Turns one line's Markdown into inline pieces. Anything it doesn't understand stays as text. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const flush = () => {
    if (text) out.push({ t: "text", text });
    text = "";
  };
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;
    if ((m = rest.match(/^\[\[([^\]\n]{1,80})\]\]/))) {
      flush();
      out.push({ t: "entry", name: m[1].trim() });
      i += m[0].length;
    } else if ((m = rest.match(/^\[([^\]\n]+)\]\(([^)\s]+)\)/)) && safeHref(m[2])) {
      flush();
      out.push({ t: "link", href: safeHref(m[2])!, children: parseInline(m[1]) });
      i += m[0].length;
    } else if ((m = rest.match(/^`([^`\n]+)`/))) {
      flush();
      out.push({ t: "code", text: m[1] });
      i += m[0].length;
    } else if ((m = rest.match(/^\*\*(?=\S)([\s\S]*?\S)\*\*/))) {
      flush();
      out.push({ t: "bold", children: parseInline(m[1]) });
      i += m[0].length;
    } else if ((m = rest.match(/^\*(?=[^\s*])([\s\S]*?[^\s*])\*/)) || (m = rest.match(/^_(?=\S)([\s\S]*?\S)_(?![A-Za-z0-9])/))) {
      // An underscore inside a word (snake_case) isn't italics: it needs no letter right before it.
      if (rest[0] === "_" && /[A-Za-z0-9]$/.test(src.slice(0, i))) {
        text += rest[0];
        i += 1;
        continue;
      }
      flush();
      out.push({ t: "italic", children: parseInline(m[1]) });
      i += m[0].length;
    } else {
      text += rest[0];
      i += 1;
    }
  }
  flush();
  return out;
}

/** Turns a document's text into blocks: headings, paragraphs, lists, quotes, images and rules. */
export function parseMarkdown(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let para: string[] = [];
  const endPara = () => {
    if (para.length) blocks.push({ t: "paragraph", children: parseInline(para.join(" ")) });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpMatchArray | null;
    if (!line.trim()) {
      endPara();
    } else if ((m = line.match(/^(#{1,3})\s+(.*)$/))) {
      endPara();
      blocks.push({ t: "heading", level: m[1].length as 1 | 2 | 3, children: parseInline(m[2].trim()) });
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      endPara();
      blocks.push({ t: "rule" });
    } else if ((m = line.match(/^\s*!\[([^\]\n]*)\]\(([^)\s]+)\)\s*$/)) && /^https?:\/\//i.test(m[2])) {
      endPara();
      blocks.push({ t: "image", alt: m[1], src: m[2] });
    } else if (/^\s*>/.test(line)) {
      endPara();
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      i--;
      blocks.push({ t: "quote", children: parseInline(quote.join(" ")) });
    } else if (/^\s*([-*+]|\d{1,3}[.)])\s+/.test(line)) {
      endPara();
      const ordered = /^\s*\d/.test(line);
      const items: Inline[][] = [];
      const itemRe = ordered ? /^\s*\d{1,3}[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/;
      while (i < lines.length && itemRe.test(lines[i])) items.push(parseInline(lines[i++].match(itemRe)![1]));
      i--;
      blocks.push({ t: "list", ordered, items });
    } else {
      para.push(line.trim());
    }
  }
  endPara();
  return blocks;
}

function inlineText(parts: Inline[]): string {
  return parts.map((p) => (p.t === "text" || p.t === "code" ? p.text : p.t === "entry" ? p.name : inlineText(p.children))).join("");
}

/**
 * A document as plain text, for a popup: no Markdown marks, lists as "• item". Pictures are left
 * out (a popup shows one picture on its own). `title`: a first heading that only repeats it is dropped.
 */
export function markdownToPlain(body: string, title?: string): string {
  const blocks = parseMarkdown(body);
  const first = blocks[0];
  if (title && first?.t === "heading" && inlineText(first.children).trim().toLowerCase() === title.trim().toLowerCase()) blocks.shift();
  return blocks
    .map((b) => {
      switch (b.t) {
        case "heading":
        case "paragraph":
        case "quote":
          return inlineText(b.children);
        case "list":
          return b.items.map((it, n) => `${b.ordered ? `${n + 1}.` : "•"} ${inlineText(it)}`).join("\n");
        case "image":
        case "rule":
          return "";
      }
    })
    .filter(Boolean)
    .join("\n\n");
}

/** The first picture in a document, for its popup. */
export function firstImage(body: string): string | undefined {
  return parseMarkdown(body).find((b): b is Extract<Block, { t: "image" }> => b.t === "image")?.src;
}

/** What a popup shows for an entry: its name, its text (cut to fit) and its picture. */
export function entryPopup(e: LibraryEntry, maxText: number): { title: string; text: string; image?: string } {
  if (e.kind === "image") return { title: e.name, text: "", image: e.url };
  const role = e.kind === "person" && e.card?.role ? `${e.card.role}\n\n` : "";
  const plain = role + markdownToPlain(e.body ?? "", e.name);
  const text = plain.length > maxText ? `${plain.slice(0, maxText - 1).trimEnd()}…` : plain;
  const image = e.card?.portrait ?? e.card?.emblem ?? firstImage(e.body ?? "");
  return { title: e.name, text, ...(image ? { image } : {}) };
}

/** Whether "Show to players" can send this entry as a popup: documents, images, people and factions can. */
export function canPopup(e: Pick<LibraryEntry, "kind">): boolean {
  return hasBody(e.kind) || e.kind === "image";
}

// ---- Shared party notes ----

/** What players can add while "Players can add and edit shared notes" is on: no folders or uploads. */
export const PARTY_KINDS = ["doc", "person", "faction"] as const;

/**
 * Whether a player may edit this entry while "Players can add and edit shared notes" is on: a
 * document, person or faction shared with everyone. They change its name and description; the card
 * of a person or faction only if they made it (the GM's own cards come from their hidden profile).
 */
export function partyCanEdit(e: Pick<LibraryEntry, "kind" | "visibility">): boolean {
  return e.visibility === "all" && (PARTY_KINDS as readonly string[]).includes(e.kind);
}

/** Whether a player may change this entry's card or delete it: only one they made themselves. */
export function partyOwns(e: Pick<LibraryEntry, "kind" | "visibility" | "createdBy">, uid: string): boolean {
  return partyCanEdit(e) && !!uid && e.createdBy === uid;
}

/** "Added by Ann · last edited by Ben", for entries the party works on together. */
export function editedLabel(e: Pick<LibraryEntry, "createdBy" | "editedBy">, names: Record<string, string>): string {
  const who = (uid?: string) => (uid ? (names[uid] ?? "someone who left") : "");
  const made = who(e.createdBy);
  const edited = who(e.editedBy);
  if (!made && !edited) return "";
  if (!edited || e.editedBy === e.createdBy) return made ? `Added by ${made}` : "";
  return made ? `Added by ${made} · last edited by ${edited}` : `Last edited by ${edited}`;
}

/**
 * The sharing change that lets these players read an entry (a quest objective's handout): every
 * player when `to` is empty. Undefined when they can already read it. Never narrows who can.
 */
export function sharingWith(e: Pick<LibraryEntry, "visibility" | "sharedWith">, to: string[]): Pick<LibraryEntry, "visibility" | "sharedWith"> | undefined {
  if (e.visibility === "all") return undefined;
  if (!to.length) return { visibility: "all", sharedWith: [] };
  const had = e.visibility === "some" ? e.sharedWith : [];
  const next = [...new Set([...had, ...to])];
  return e.visibility === "some" && next.length === had.length ? undefined : { visibility: "some", sharedWith: next };
}
