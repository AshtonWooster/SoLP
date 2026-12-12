// Deck codes: a character's Weapons (with their Pages and Passives) and Combat Deck as one short
// text a friend pastes into their own character. Made and read in the browser with fflate (MIT):
// no upload, no database. Pasting goes through the usual sheet save, so a game that approves
// player edits to "Weapons, Armor & Decks" still approves it.
import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { Character, DeckEntry, Weapon } from "./character.ts";
import { cleanEquipment } from "./equipmentLibrary.ts";

export const DECK_CODE_PREFIX = "SOLP1-";
/** A code longer than this is refused before it's read (a few Weapons with art links fit easily). */
export const MAX_DECK_CODE = 40_000;
/** Weapons a code carries: a character holds at most two hands' worth, but keep room for spares. */
export const MAX_CODE_WEAPONS = 4;

export interface DeckCodeData {
  /** The character it came from, to show who shared it. */
  from: string;
  weapons: Weapon[];
  deck: DeckEntry[];
}

function toBase64Url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** The code for a character's Weapons and Combat Deck. */
export function encodeDeck(c: Pick<Character, "name" | "weapons" | "deck">): string {
  const pages = new Set(c.weapons.flatMap((w) => w.pages.map((p) => p.id)));
  // Broken marks and the like are the sheet's business, not the build's.
  const weapons = c.weapons.slice(0, MAX_CODE_WEAPONS).map((w) => {
    const { broken: _b, ...rest } = w as Weapon & { broken?: boolean };
    return rest;
  });
  const data: DeckCodeData = { from: c.name.slice(0, 60), weapons, deck: c.deck.filter((e) => e.copies > 0 && pages.has(e.pageId)) };
  return DECK_CODE_PREFIX + toBase64Url(deflateSync(strToU8(JSON.stringify(data)), { level: 9 }));
}

/** Reads a code back, cleaned like any imported Weapon. Throws a friendly error for anything else. */
export function decodeDeck(code: string): DeckCodeData {
  const text = code.trim().replace(/\s+/g, "");
  if (!text.startsWith(DECK_CODE_PREFIX)) throw new Error("That isn't a SoLP deck code. They start with SOLP1-.");
  if (text.length > MAX_DECK_CODE) throw new Error("That deck code is too long.");
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(inflateSync(fromBase64Url(text.slice(DECK_CODE_PREFIX.length)))));
  } catch {
    throw new Error("That deck code is cut off or changed. Copy it again.");
  }
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const weapons = (Array.isArray(r.weapons) ? r.weapons : [])
    .slice(0, MAX_CODE_WEAPONS)
    .map((w) => cleanEquipment({ ...(w as object), kind: "weapon" }) as Weapon);
  if (!weapons.length) throw new Error("That deck code has no Weapons in it.");
  const pages = new Set(weapons.flatMap((w) => w.pages.map((p) => p.id)));
  const deck = (Array.isArray(r.deck) ? r.deck : [])
    .map((e) => e as Record<string, unknown>)
    .filter((e) => typeof e.pageId === "string" && pages.has(e.pageId))
    .map((e) => ({ pageId: e.pageId as string, copies: Math.max(0, Math.min(12, Math.round(Number(e.copies) || 0))) }))
    .filter((e) => e.copies > 0);
  return { from: typeof r.from === "string" ? r.from.slice(0, 60) : "", weapons, deck };
}

/** A character with the code's Weapons and Combat Deck in place of their own (Armor, E.G.O. and the rest stay). */
export function withDeckCode<C extends Pick<Character, "weapons" | "deck">>(c: C, data: DeckCodeData): C {
  return { ...c, weapons: data.weapons, deck: data.deck };
}

/** "Thorn Rapier, 12 Pages": what a code holds, for the confirm step. */
export function deckCodeSummary(data: DeckCodeData): string {
  const pages = data.deck.reduce((n, e) => n + e.copies, 0);
  return `${data.weapons.map((w) => w.name || "Unnamed Weapon").join(", ")} · ${pages} Page${pages === 1 ? "" : "s"} in the Combat Deck`;
}
