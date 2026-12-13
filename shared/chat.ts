// The session chat: everyone at the table (the GM and the players' phones) talks in one stream
// that sits above the log. It lives on the table, which the GM's screen hosts and already saves,
// so a line costs no extra reads or writes; the table keeps only the newest CHAT_KEPT lines.
import { ActionError, type Actor } from "./core.ts";
import type { TableState } from "./types.ts";

export interface ChatLine {
  id: string;
  /** Who said it (user id). */
  by: string;
  /** Their character's name, or their account name; the GM's own name. */
  name: string;
  /** Said by a GM. */
  gm?: boolean;
  /** Their character's token colour, for the name. */
  color?: string;
  text: string;
  at: number;
}

/** Longest line. */
export const CHAT_MAX = 400;
/** Lines the table keeps. */
export const CHAT_KEPT = 100;

/** A line typed in the chat, tidied: spaces collapsed, cut to CHAT_MAX; "" when there's nothing to say. */
export function cleanChatText(raw: unknown): string {
  return String(raw ?? "")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, CHAT_MAX);
}

/** Says something in the session chat. A player speaks as their character (the first one they have on the map). */
export function sayInChat(table: TableState, actor: Actor, text: unknown, now: number, id: string): boolean {
  const said = cleanChatText(text);
  if (!said) throw new ActionError("Write something first.");
  const token = actor.role === "gm" ? undefined : Object.values(table.tokens).find((t) => t.ownerId === actor.uid);
  const line: ChatLine = {
    id,
    by: actor.uid,
    name: String(token?.name || actor.displayName || (actor.role === "gm" ? "GM" : "Someone")).slice(0, 40),
    text: said,
    at: now,
  };
  if (actor.role === "gm") line.gm = true;
  if (token?.color && /^#[0-9a-f]{3,8}$/i.test(token.color)) line.color = token.color;
  table.chat = [...(table.chat ?? []), line].slice(-CHAT_KEPT);
  return true;
}

/** The GM clears the chat. */
export function clearChat(table: TableState): boolean {
  if (!table.chat?.length) return false;
  delete table.chat;
  return true;
}

/** Lines that arrived since `seen` (a line id), for an unread count; all of them if `seen` is gone. */
export function unreadChat(lines: ChatLine[] | undefined, seen: string | undefined, me: string): number {
  const list = lines ?? [];
  const from = seen ? list.findIndex((l) => l.id === seen) + 1 : 0;
  return list.slice(from).filter((l) => l.by !== me).length;
}
