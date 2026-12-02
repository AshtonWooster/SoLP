// People and factions in the Campaign library: the story's non-combat characters (a fixer, a
// shopkeeper, an Office's director) and its groups (Offices, Associations, Fingers, Syndicates,
// Wings). Each is a library entry ("person" or "faction") with a description in the library's
// Markdown, so it shares folders, sharing, search and [[links]] with every other entry.
//
// What players may learn about a person is the GM's choice, part by part (like a character's
// "Shown to players" in shared/secrets.ts). Hidden parts never reach players: the whole profile and
// the GM's notes live in games/{gameId}/libraryGm/{entryId}, which only the GM can read, and the
// entry players can read carries only `card`, the parts the GM shows (`publicCard`).
//
// A faction's standing with the party is a reputation meter in games/{gameId}/reputation/{entryId},
// from REP_MIN to REP_MAX with a label the GM writes for each step. Players read it only while
// "Players can see faction reputation" is on in Game settings, and only for a faction shared with
// them (firestore.rules).
import { type LibraryEntry, linkNames, resolveLink } from "./library.ts";

/** A person's details, as the GM keeps them. */
export interface PersonProfile {
  /** What they do: "Fixer", "Workshop owner", "Director of the Seven Association". */
  role?: string;
  /** The faction entry they belong to. */
  faction?: string;
  /** Where they're usually found. */
  location?: string;
  /** Where and when the party met them. */
  met?: string;
  /** A picture of them (an uploaded image's URL). */
  portrait?: string;
  /** The GM's character template (games/{gameId}/enemies) they fight as, if it comes to that. */
  npc?: string;
}

export type PersonPart = "portrait" | "role" | "faction" | "location" | "met";
/** For each part, whether players see it once the person is shared with them. */
export type PersonReveal = Partial<Record<PersonPart, boolean>>;

export const PERSON_PARTS: { key: PersonPart; label: string; hint: string; shownByDefault: boolean }[] = [
  { key: "portrait", label: "Portrait", hint: "Their picture", shownByDefault: true },
  { key: "role", label: "Role", hint: "What they do", shownByDefault: true },
  { key: "faction", label: "Faction", hint: "Who they belong to", shownByDefault: false },
  { key: "location", label: "Location", hint: "Where they're found", shownByDefault: false },
  { key: "met", label: "Where you met", hint: "Where and when the party met them", shownByDefault: false },
];

/** What a player reads about a person or faction, on the library entry itself. */
export interface PublicCard {
  role?: string;
  faction?: string;
  location?: string;
  met?: string;
  portrait?: string;
  /** A faction's emblem. */
  emblem?: string;
}

/** The GM-only half of a person or faction: games/{gameId}/libraryGm/{entryId}. */
export interface LibraryGmDoc {
  profile?: PersonProfile;
  reveal?: PersonReveal;
  /** Private notes players never see. */
  notes?: string;
}

/** A faction's standing with the party: games/{gameId}/reputation/{entryId}. */
export interface Reputation {
  value: number;
  /** One label per step, from REP_MIN to REP_MAX. */
  labels: string[];
}

export const PROFILE_TEXT_MAX = 120;
export const GM_NOTES_MAX = 20_000;
export const REP_MIN = -3;
export const REP_MAX = 3;
export const REP_LABEL_MAX = 30;
export const DEFAULT_REP_LABELS = ["Hostile", "Unfriendly", "Wary", "Neutral", "Friendly", "Trusted", "Allied"];

const text = (v: unknown, max = PROFILE_TEXT_MAX) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const url = (v: unknown) => (typeof v === "string" && /^https?:\/\/\S+$/.test(v) && v.length <= 2048 ? v : "");
const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v) ? v : "");

/** Keeps the known fields, trimmed; drops blanks. */
export function cleanProfile(raw: unknown): PersonProfile {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: PersonProfile = {};
  for (const k of ["role", "location", "met"] as const) if (text(r[k])) out[k] = text(r[k]);
  if (id(r.faction)) out.faction = id(r.faction);
  if (id(r.npc)) out.npc = id(r.npc);
  if (url(r.portrait)) out.portrait = url(r.portrait);
  return out;
}

/** Keeps known parts set to true or false. */
export function cleanReveal(raw: unknown): PersonReveal {
  const out: PersonReveal = {};
  if (!raw || typeof raw !== "object") return out;
  for (const p of PERSON_PARTS) {
    const v = (raw as Record<string, unknown>)[p.key];
    if (typeof v === "boolean") out[p.key] = v;
  }
  return out;
}

export function isRevealed(reveal: PersonReveal | undefined, part: PersonPart): boolean {
  return reveal?.[part] ?? PERSON_PARTS.find((p) => p.key === part)!.shownByDefault;
}

/**
 * What players may read about a person: only the parts the GM shows, and never the notes or the
 * character template. This is all that's written to the entry players can read.
 */
export function publicCard(profile: PersonProfile | undefined, reveal: PersonReveal | undefined): PublicCard {
  const p = cleanProfile(profile);
  const out: PublicCard = {};
  for (const part of PERSON_PARTS) {
    const v = p[part.key];
    if (v && isRevealed(reveal, part.key)) out[part.key] = v;
  }
  return out;
}

/** A faction's card: its emblem, which players see whenever the faction is shared. */
export function factionCard(emblem: unknown): PublicCard {
  return url(emblem) ? { emblem: url(emblem) } : {};
}

/** The card as saved: only known fields, within their limits (matched by firestore.rules). */
export function cleanCard(raw: unknown): PublicCard {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const p = cleanProfile(r);
  const out: PublicCard = {};
  for (const k of ["role", "faction", "location", "met", "portrait"] as const) if (p[k]) out[k] = p[k];
  if (url(r.emblem)) out.emblem = url(r.emblem);
  return out;
}

export function cleanGmDoc(raw: unknown): LibraryGmDoc {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    profile: cleanProfile(r.profile),
    reveal: cleanReveal(r.reveal),
    notes: typeof r.notes === "string" ? r.notes.slice(0, GM_NOTES_MAX) : "",
  };
}

/** A GM half for a person a player made (shared party notes): the card they wrote, all of it shown. */
export function halfFromCard(card: PublicCard): LibraryGmDoc {
  return { profile: cleanProfile(card), reveal: Object.fromEntries(PERSON_PARTS.map((p) => [p.key, true])), notes: "" };
}

// ---- Reputation ----

export function clampRep(n: unknown): number {
  const v = typeof n === "number" && Number.isFinite(n) ? Math.round(n) : 0;
  return Math.min(REP_MAX, Math.max(REP_MIN, v));
}

/** A saved reputation, made whole: the value in range and a label for every step. */
export function cleanRep(raw: unknown): Reputation {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const given = Array.isArray(r.labels) ? r.labels : [];
  return {
    value: clampRep(r.value),
    labels: DEFAULT_REP_LABELS.map((d, i) => text(given[i], REP_LABEL_MAX) || d),
  };
}

/** The label for the reputation's current step: "Friendly". */
export function repLabel(rep: Reputation): string {
  return rep.labels[clampRep(rep.value) - REP_MIN] ?? "";
}

/** The reputation after the GM moves it by `by` steps; it never leaves its range. */
export function shiftRep(rep: Reputation, by: number): Reputation {
  return { ...rep, value: clampRep(rep.value + by) };
}

/** "+2", "0", "−1": the value as the meter shows it. */
export function repNumber(value: number): string {
  const v = clampRep(value);
  return v > 0 ? `+${v}` : v < 0 ? `−${-v}` : "0";
}

// ---- Who belongs where ----

/** Which faction a person is in: from the GM's profile when given, else from the card players read. */
export type FactionOf = (personId: string, e: LibraryEntry) => string | undefined;
export const cardFaction: FactionOf = (_id, e) => e.card?.faction;

/** A faction's members, by name. */
export function membersOf(entries: Record<string, LibraryEntry>, factionId: string, factionOf: FactionOf = cardFaction): [string, LibraryEntry][] {
  return Object.entries(entries)
    .filter(([pid, e]) => e.kind === "person" && factionOf(pid, e) === factionId)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
}

export interface BoardColumn {
  /** The faction's entry id; "" for people in no faction (or one that's gone or not shared). */
  faction: string;
  name: string;
  members: [string, LibraryEntry][];
}

/** The relationship board: each faction with its members, by name, then everyone in no faction. */
export function peopleBoard(entries: Record<string, LibraryEntry>, factionOf: FactionOf = cardFaction): BoardColumn[] {
  const factions = Object.entries(entries)
    .filter(([, e]) => e.kind === "faction")
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  const cols: BoardColumn[] = factions.map(([fid, f]) => ({ faction: fid, name: f.name, members: membersOf(entries, fid, factionOf) }));
  const loose = Object.entries(entries)
    .filter(([pid, e]) => e.kind === "person" && entries[factionOf(pid, e) ?? ""]?.kind !== "faction")
    .sort(([, a], [, b]) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
  if (loose.length) cols.push({ faction: "", name: "No faction", members: loose });
  return cols;
}

/** The people and factions an entry's description links to with [[links]]: who they're tied to. */
export function tiesOf(entries: Record<string, LibraryEntry>, entryId: string): [string, LibraryEntry][] {
  const e = entries[entryId];
  if (!e) return [];
  const out = new Map<string, LibraryEntry>();
  for (const n of linkNames(e.body ?? "")) {
    const to = resolveLink(entries, n);
    if (to && to !== entryId && (entries[to].kind === "person" || entries[to].kind === "faction")) out.set(to, entries[to]);
  }
  return [...out.entries()];
}

/** The character template a person fights as, if it still exists, so the GM can place them on the map. */
export function personNpc(profile: PersonProfile | undefined, templates: Record<string, unknown> | undefined): string | undefined {
  const npc = profile?.npc;
  return npc && templates?.[npc] ? npc : undefined;
}
