// Quick emotes: a player floats a reaction over their character's token (a cheer for a crit, a
// groan at a miss), and the GM over any token. Like map pings (shared/pings.ts) they go over the
// table connection and are never part of the table, so they cost no reads, writes or storage.
// Anyone who finds them distracting hides them with the "Show emotes" preference.
import type { TableState } from "./types.ts";

export const EMOTES = [
  { key: "cheer", emoji: "🎉", label: "Cheer" },
  { key: "yes", emoji: "👍", label: "Thumbs up" },
  { key: "laugh", emoji: "😂", label: "Laugh" },
  { key: "wow", emoji: "😮", label: "Wow" },
  { key: "fear", emoji: "😱", label: "Scared" },
  { key: "sad", emoji: "😢", label: "Sad" },
  { key: "angry", emoji: "😠", label: "Angry" },
  { key: "heart", emoji: "❤️", label: "Love it" },
] as const;
export type EmoteKey = (typeof EMOTES)[number]["key"];

export interface Emote {
  id: string;
  tokenId: string;
  emote: EmoteKey;
  /** When the host sent it; screens put their own clock here when it arrives. */
  at: number;
}

/** How long an emote floats. */
export const EMOTE_MS = 2600;
/** A person's emotes at least this far apart; quicker ones are dropped. */
export const EMOTE_GAP_MS = 600;
/** At most this many float at once (the newest). */
export const EMOTES_SHOWN = 12;

export const emoteOf = (key: string) => EMOTES.find((e) => e.key === key);

/** Whether an emote now is far enough after this person's last one. */
export function emoteAllowed(last: number | undefined, now: number): boolean {
  return last === undefined || now - last >= EMOTE_GAP_MS;
}

/**
 * An emote from someone at the table, or null when they can't send it: players only over their own
 * characters, the GM over any token on the table.
 */
export function makeEmote(table: TableState | undefined, who: { uid: string; role: "gm" | "player" }, tokenId: unknown, emote: unknown, now: number, id: string): Emote | null {
  if (!table || typeof tokenId !== "string" || typeof emote !== "string" || !emoteOf(emote)) return null;
  const token = table.tokens[tokenId];
  if (!token) return null;
  if (who.role !== "gm" && token.ownerId !== who.uid) return null;
  return { id, tokenId, emote: emote as EmoteKey, at: now };
}

/** An emote that arrived from the host, made safe to draw; null if it's broken. */
export function cleanEmote(raw: unknown): Emote | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, unknown>;
  const at = Number(e.at);
  if (typeof e.id !== "string" || typeof e.tokenId !== "string" || typeof e.emote !== "string" || !emoteOf(e.emote) || !Number.isFinite(at)) return null;
  return { id: e.id.slice(0, 40), tokenId: e.tokenId.slice(0, 60), emote: e.emote as EmoteKey, at };
}

/** The emotes still floating at `now`, newest EMOTES_SHOWN, oldest first. */
export function liveEmotes(list: Emote[], now: number): Emote[] {
  return list.filter((e) => now - e.at < EMOTE_MS && e.at <= now + 1000).slice(-EMOTES_SHOWN);
}
