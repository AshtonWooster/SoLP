// The GM remote: a small GM control view for a phone (/games/{id}/remote). It joins the table like a
// second GM screen (no extra reads or writes beyond a board's connection), while the laptop keeps
// hosting and drives the TV. It sends the same actions as the GM screen: Next turn, Health and
// Stagger changes, sounds, and quick popups.
import type { Resources, TableAction, TableState, Token } from "./types.ts";

export type RemoteResource = "hp" | "stagger";

export const REMOTE_STEPS = [1, 5, 10] as const;

/**
 * The setResources action for a quick change of Health or Stagger by `delta`, kept between 0 and
 * the maximum. Undefined when it would change nothing.
 */
export function nudgeAction(token: Pick<Token, "id" | "resources">, kind: RemoteResource, delta: number): Extract<TableAction, { type: "setResources" }> | undefined {
  const r = token.resources;
  const max = kind === "hp" ? r.maxHp : r.maxStagger;
  const now = r[kind];
  const next = Math.max(0, Math.min(Math.max(max, now), now + Math.round(delta)));
  if (!Number.isFinite(next) || next === now) return undefined;
  return { type: "setResources", tokenId: token.id, patch: { [kind]: next } as Partial<Resources> };
}

/** The tokens the remote lists: in combat, the turn order first (from whoever's turn it is); then the rest, players first, by name. */
export function remoteTokens(table: TableState): Token[] {
  const all = Object.values(table.tokens);
  const combat = table.combat;
  const order: Token[] = [];
  if (combat) {
    const n = combat.order.length;
    for (let i = 0; i < n; i++) {
      const t = table.tokens[combat.order[(combat.turn + i) % n]?.tokenId];
      if (t && !order.includes(t)) order.push(t);
    }
  }
  const side = (t: Token) => (t.side === "player" ? 0 : 1);
  const rest = all.filter((t) => !order.includes(t)).sort((a, b) => side(a) - side(b) || a.name.localeCompare(b.name));
  return [...order, ...rest];
}

export const QUICK_POPUP_MAX = 500;

/** A quick popup to every player, from the remote: a title and a line of text. */
export function quickPopup(title: string, text: string): Extract<TableAction, { type: "sendPopup" }> | undefined {
  const t = title.replace(/\s+/g, " ").trim().slice(0, 80);
  const body = text.trim().slice(0, QUICK_POPUP_MAX);
  if (!t && !body) return undefined;
  return { type: "sendPopup", ...(t ? { title: t } : {}), ...(body ? { text: body } : {}) };
}
