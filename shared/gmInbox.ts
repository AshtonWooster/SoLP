// The GM screen's "Needs you" tray: everything waiting on the GM in one list, oldest first.
// It's only a view over what the table and the sheets already hold (questions, crafting requests,
// item trades, sheet changes waiting for approval, characters near something hidden), so it costs
// no reads or writes of its own, and it needs no Game setting.
import type { Character } from "./character.ts";
import type { PlayerEditKey, TableState } from "./types.ts";
import { PLAYER_EDIT_OPTIONS } from "./types.ts";
import { describeEdits } from "./permissions.ts";

export type InboxKind = "question" | "craft" | "trade" | "edit" | "notice" | "choice";

export interface InboxItem {
  kind: InboxKind;
  /** Unique in the list, and stable while the item waits. */
  key: string;
  /** When it started waiting (ms). Sheet changes carry the sheet's last save time. */
  at: number;
  /** Who it's from (a character or player name). */
  who: string;
  /** One line: what's waiting. */
  text: string;
  /** More detail on a second line. */
  detail?: string;
  /** What the buttons act on. */
  ref: { questionId?: string; craftId?: string; transferId?: string; uid?: string; editKey?: PlayerEditKey; tokenId?: string; itemId?: string; wallId?: string; choiceId?: string; options?: string[]; fallback?: number };
}

export const INBOX_KIND_LABELS: Record<InboxKind, string> = {
  question: "Questions",
  craft: "Crafting",
  trade: "Trades",
  edit: "Sheet changes",
  notice: "Secrets",
  choice: "Choices",
};

export interface InboxSources {
  table: TableState;
  /** Players' sheets, by user id (for sheet changes waiting for approval). */
  characters?: Record<string, Character>;
  /** A name for a user id: the character's, or the player's. */
  name: (uid: string) => string;
  /** Characters near something hidden that a notice roll could find (shared/mapThings.ts noticeChecks). */
  notices?: { tokenId: string; who: string; label: string; need: number; itemId?: string; wallId?: string }[];
}

/** Everything waiting on the GM, oldest first. */
export function inboxItems(s: InboxSources): InboxItem[] {
  const out: InboxItem[] = [];
  for (const q of s.table.questions ?? []) {
    if (q.answer !== undefined) continue;
    out.push({ kind: "question", key: `q:${q.id}`, at: q.at, who: q.who, text: `asks: “${q.text}”`, ref: { questionId: q.id } });
  }
  for (const c of s.table.crafts ?? []) {
    if (c.state !== "asked") continue;
    out.push({ kind: "craft", key: `c:${c.id}`, at: c.at, who: c.who, text: `wants to craft ${c.name}`, ref: { craftId: c.id } });
  }
  for (const t of s.table.transfers ?? []) {
    out.push({
      kind: "trade",
      key: `t:${t.id}`,
      at: t.at,
      who: t.from === "stash" ? s.name(t.to) : s.name(t.from),
      text: t.from === "stash" ? `takes ${t.count > 1 ? `${t.count} ` : ""}${t.itemName} from the party stash` : `gives ${t.count > 1 ? `${t.count} ` : ""}${t.itemName} to ${s.name(t.to)}`,
      ref: { transferId: t.id },
    });
  }
  for (const [uid, c] of Object.entries(s.characters ?? {})) {
    for (const o of PLAYER_EDIT_OPTIONS) {
      if (!c.pendingEdits?.[o.key]) continue;
      const lines = describeEdits(c, o.key);
      out.push({
        kind: "edit",
        key: `e:${uid}:${o.key}`,
        at: c.updatedAt ?? 0,
        who: c.name || s.name(uid),
        text: `changed ${o.label}`,
        detail: lines.length ? lines.slice(0, 4).join(" · ") + (lines.length > 4 ? ` · ${lines.length - 4} more` : "") : "No difference from the sheet now",
        ref: { uid, editKey: o.key },
      });
    }
  }
  for (const n of s.notices ?? []) {
    out.push({
      kind: "notice",
      key: `n:${n.tokenId}:${n.itemId ?? n.wallId ?? ""}`,
      // Happening now: show it at the bottom, with the newest.
      at: Number.MAX_SAFE_INTEGER,
      who: n.who,
      text: `is near something hidden: ${n.label}`,
      detail: `Insight ${n.need} to notice it`,
      ref: { tokenId: n.tokenId, itemId: n.itemId, wallId: n.wallId },
    });
  }
  // "Let them choose" Effects waiting in combat (shared/choices.ts): the GM can pick for anyone.
  for (const p of s.table.combat?.choices ?? []) {
    const t = s.table.tokens[p.tokenId];
    out.push({
      kind: "choice",
      key: `ch:${p.id}`,
      at: Number.MAX_SAFE_INTEGER,
      who: t?.name ?? "Someone",
      text: `chooses what ${p.name} does`,
      detail: `If nobody picks before the turn ends: ${p.choices[p.fallback]?.label ?? "the first"}`,
      ref: { choiceId: p.id, options: p.choices.map((c) => c.label), fallback: p.fallback },
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** How many of each kind are waiting, for the filter chips. */
export function inboxCounts(items: InboxItem[]): Partial<Record<InboxKind, number>> {
  const out: Partial<Record<InboxKind, number>> = {};
  for (const i of items) out[i.kind] = (out[i.kind] ?? 0) + 1;
  return out;
}

/** "4m", "2h", "now": how long it's been waiting. */
export function waitingFor(at: number, now: number): string {
  if (at >= Number.MAX_SAFE_INTEGER || !at) return "now";
  const m = Math.floor((now - at) / 60000);
  if (m < 1) return "now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
