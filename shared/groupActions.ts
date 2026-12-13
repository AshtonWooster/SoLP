// Acting on several tokens at once from the GM screen (shift-click to pick them): deal Health or
// Stagger damage, heal, give a status, show or hide, or remove. The host runs it as one table action,
// so it's one Undo step; each token's change goes through the same action a single token uses, so
// Knocked Out, Staggered and Panic follow the usual rules.
import { ActionError } from "./core.ts";
import type { Effect, TableAction, TableState } from "./types.ts";

export type GroupOp =
  | { kind: "damage"; hp?: number; stagger?: number }
  | { kind: "heal"; hp?: number; stagger?: number }
  /** Give stacks of a status (an automated effect from the library), or of a note tracked by hand. */
  | { kind: "status"; defId?: string; name: string; description?: string; count: number }
  | { kind: "hide"; hidden: boolean }
  /** Put them on a combat team (shared/teams.ts); "" puts each back on its side's. */
  | { kind: "team"; team: string }
  | { kind: "remove" };

/** Tokens one group action can touch. */
export const MAX_GROUP = 40;

const amount = (v: unknown) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.max(0, Math.min(999, n)) : 0;
};

/** The single-token actions a group action is made of, in token order. Unknown tokens are skipped. */
export function groupActions(table: TableState, tokenIds: unknown, op: GroupOp, makeId: () => string): TableAction[] {
  if (!Array.isArray(tokenIds)) throw new ActionError("Pick some tokens first.");
  const ids = [...new Set(tokenIds.map(String))].filter((id) => table.tokens[id]).slice(0, MAX_GROUP);
  if (!ids.length) throw new ActionError("Pick some tokens first.");
  const out: TableAction[] = [];
  for (const id of ids) {
    const t = table.tokens[id];
    switch (op?.kind) {
      case "damage":
      case "heal": {
        const sign = op.kind === "damage" ? -1 : 1;
        const patch: Record<string, number> = {};
        const hp = amount(op.hp);
        const st = amount(op.stagger);
        // Healing stops at the maximum; damage stops at 0 (the usual floor for an override).
        if (hp) patch.hp = clamp(t.resources.hp + sign * hp, 0, sign > 0 ? Math.max(t.resources.hp, t.resources.maxHp) : Infinity);
        if (st) patch.stagger = clamp(t.resources.stagger + sign * st, 0, sign > 0 ? Math.max(t.resources.stagger, t.resources.maxStagger) : Infinity);
        if (Object.keys(patch).length) out.push({ type: "setResources", tokenId: id, patch });
        break;
      }
      case "status": {
        const count = amount(op.count);
        const name = String(op.name ?? "").slice(0, 60).trim();
        if (!count || !name) throw new ActionError("Pick a status and how many stacks.");
        const effects = t.effects ?? [];
        const have = effects.find((e) => (op.defId ? e.defId === op.defId : !e.defId && e.name === name));
        const next: Effect[] = have
          ? effects.map((e) => (e === have ? { ...e, count: e.count + count } : e))
          : [...effects, { id: makeId(), name, count, description: String(op.description ?? "").slice(0, 500), ...(op.defId ? { defId: String(op.defId) } : {}) }];
        out.push({ type: "setEffects", tokenId: id, effects: next });
        break;
      }
      case "hide":
        // Characters in the turn order can't hide, and players' characters are always shown.
        if (t.side === "player" || table.combat?.order.some((c) => c.tokenId === id)) break;
        if (!!t.hidden !== !!op.hidden) out.push({ type: "setTokenHidden", tokenId: id, hidden: !!op.hidden });
        break;
      case "team":
        if ((t.team ?? "") !== String(op.team ?? "")) out.push({ type: "setTeam", tokenId: id, team: String(op.team ?? "") });
        break;
      case "remove":
        out.push({ type: "removeToken", tokenId: id });
        break;
      default:
        throw new ActionError("Bad request.");
    }
  }
  return out;
}

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}
