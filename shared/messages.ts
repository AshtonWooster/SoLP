// Private messages between the GM and one player, or the GM and a group of players
// (games/{gameId}/messages/{threadId}, with its posts in .../posts/{postId}). Players never message
// each other: every thread has the GM in it. The GM can always start one; a player can start one
// with the GM only while "Players can message the GM" is on. Messages live in Firestore alone and
// never touch the table, so they can't reach the board or the shared log.
export interface MessageThread {
  /** Everyone in it (uids), the GM always included. */
  members: string[];
  /** A name for a group thread; one-to-one threads are named after the other person. */
  title?: string;
  createdBy: string;
  createdAt: number;
  /** The newest message, for the list and unread counts. */
  last?: { by: string; text: string; at: number };
  /** When each member last read it. */
  readAt?: Record<string, number>;
  updatedAt: number;
}

export type Attachment = { kind: "entry"; id: string; name: string } | { kind: "image"; url: string };

export interface MessagePost {
  by: string;
  text: string;
  at: number;
  attachment?: Attachment;
}

export const MESSAGE_MAX = 2000;
export const PREVIEW_MAX = 120;
/** Messages a thread shows (the newest), to keep reads down. */
export const POSTS_SHOWN = 60;

/** A message's text, trimmed and capped. */
export function cleanText(v: unknown): string {
  return String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, MESSAGE_MAX);
}

/** An attachment that's safe to save: a library entry by id, or an http(s) image. */
export function cleanAttachment(v: unknown): Attachment | undefined {
  const a = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  if (a.kind === "entry" && typeof a.id === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(a.id)) {
    return { kind: "entry", id: a.id, name: String(a.name ?? "").trim().slice(0, 80) || "Library entry" };
  }
  if (a.kind === "image" && typeof a.url === "string" && /^https?:\/\//.test(a.url) && a.url.length <= 2048) return { kind: "image", url: a.url };
  return undefined;
}

/**
 * The members of a new thread: the GM plus the picked players who are still in the game. A player
 * starting one gets a thread with the GM only.
 */
export function threadMembers(gmId: string, starter: string, picked: string[], players: string[]): string[] {
  if (starter !== gmId) return players.includes(starter) ? [gmId, starter] : [];
  const valid = [...new Set(picked)].filter((u) => players.includes(u) && u !== gmId);
  return valid.length ? [gmId, ...valid.sort()] : [];
}

/** The existing one-to-one thread between the GM and a player, so a new message goes there. */
export function directThread(threads: Record<string, MessageThread>, gmId: string, player: string): string | undefined {
  return Object.entries(threads).find(([, t]) => !t.title && t.members.length === 2 && t.members.includes(gmId) && t.members.includes(player))?.[0];
}

/** Whether the thread has a message this person hasn't read. */
export function isUnread(t: MessageThread, uid: string): boolean {
  return !!t.last && t.last.by !== uid && t.last.at > (t.readAt?.[uid] ?? 0);
}

export function unreadCount(threads: Record<string, MessageThread> | undefined, uid: string): number {
  return Object.values(threads ?? {}).filter((t) => isUnread(t, uid)).length;
}

/** What the list calls a thread: its title, or the other people in it. */
export function threadName(t: MessageThread, uid: string, names: Record<string, string>): string {
  if (t.title) return t.title;
  const others = t.members.filter((u) => u !== uid).map((u) => names[u] ?? "A former player");
  return others.join(", ") || "Just you";
}

/** The `last` preview saved on the thread for a new message. */
export function lastOf(p: MessagePost): MessageThread["last"] {
  const text = p.text || (p.attachment?.kind === "image" ? "📷 Image" : p.attachment ? `📄 ${p.attachment.name}` : "");
  return { by: p.by, text: text.replace(/\s+/g, " ").slice(0, PREVIEW_MAX), at: p.at };
}

/** Threads newest first. */
export function sortThreads(threads: Record<string, MessageThread>): [string, MessageThread][] {
  return Object.entries(threads).sort(([, a], [, b]) => (b.last?.at ?? b.createdAt) - (a.last?.at ?? a.createdAt));
}
