// The party stash (Game setting "Party stash", off by default): one shared inventory on the table
// that any player can put items into and take items from. It rides in the table document the host
// already saves, so it adds no reads, and a write only on the usual autosave. Items move between a
// player's sheet and the stash through SheetAccess (shared/rewards.ts), like trades. With "Approve
// item trades" on, taking from the stash waits for the GM like a trade (shared/transfers.ts).
import type { InventoryItem } from "./character.ts";
import type { EngineContext } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { newId } from "./id.ts";
import { sheetsOf, withItems } from "./rewards.ts";
import { addCopies } from "./transfers.ts";
import type { GameDoc, PendingTransfer, TableState } from "./types.ts";

/** Slots in the stash. */
export const STASH_SLOTS = 20;
/** A trade's `from` when a player takes from the stash. */
export const STASH_FROM = "stash";

export function partyStashOn(game: GameDoc | undefined): boolean {
  return game?.settings?.partyStash === true;
}

const what = (name: string, count: number) => `${count > 1 ? `${count} ` : ""}${name || "an item"}`;
const nameOf = (table: TableState, uid: string, fallback: string) => Object.values(table.tokens).find((t) => t.ownerId === uid && t.side === "player")?.name || fallback;

/** A player puts some of an item from their inventory into the stash. */
export function stashPut(table: TableState, actor: Actor, a: { itemId?: unknown; count?: unknown }, ctx: EngineContext | undefined): void {
  const sheets = sheetsOf(ctx);
  const sheet = sheets.sheet(actor.uid);
  if (!sheet) throw new ActionError("Make a character first.");
  const item = sheet.inventory.items.find((i) => i.id === String(a.itemId ?? ""));
  if (!item) throw new ActionError("That item isn't in your inventory any more.");
  const count = Math.round(Number(a.count ?? 1) || 0);
  if (count < 1 || count > item.count) throw new ActionError(`You have only ${item.count}.`);
  const added = addCopies(table.stash ?? [], STASH_SLOTS, item, count);
  if ("error" in added) throw new ActionError(`The stash is full: ${added.error}`);
  table.stash = added.items;
  sheets.save(actor.uid, { items: sheet.inventory.items.flatMap((i) => (i.id !== item.id ? [i] : i.count > count ? [{ ...i, count: i.count - count }] : [])) });
  log(table, `${nameOf(table, actor.uid, actor.displayName)} puts ${what(item.name, count)} in the party stash.`);
}

/** Moves items from the stash into a player's inventory now (checked again when the GM approves). */
function takeNow(table: TableState, uid: string, stashId: string, count: number, ctx: EngineContext | undefined): InventoryItem {
  const sheets = sheetsOf(ctx);
  const sheet = sheets.sheet(uid);
  if (!sheet) throw new ActionError("Make a character first.");
  const item = (table.stash ?? []).find((i) => i.id === stashId);
  if (!item) throw new ActionError("That item isn't in the stash any more.");
  if (count < 1 || count > item.count) throw new ActionError(`The stash has only ${item.count}.`);
  const t = item.templateId ? sheets.item(item.templateId) : undefined;
  const added = t && item.templateId && t.stacking ? withItems(sheet.inventory, item.templateId, t, count) : addCopies(sheet.inventory.items, sheet.inventory.slotCount, item, count);
  if ("error" in added) throw new ActionError(`No room: ${added.error}`);
  sheets.save(uid, { items: added.items });
  table.stash = table.stash!.flatMap((i) => (i.id !== stashId ? [i] : i.count > count ? [{ ...i, count: i.count - count }] : []));
  if (!table.stash.length) delete table.stash;
  return item;
}

/** A player takes some of an item from the stash: now, or once the GM approves when trades need approval. */
export function stashTake(table: TableState, actor: Actor, a: { stashId?: unknown; count?: unknown }, ctx: EngineContext | undefined, needsApproval: boolean): void {
  const stashId = String(a.stashId ?? "");
  const count = Math.round(Number(a.count ?? 1) || 0);
  const name = nameOf(table, actor.uid, actor.displayName);
  const item = (table.stash ?? []).find((i) => i.id === stashId);
  if (!item) throw new ActionError("That item isn't in the stash any more.");
  if (count < 1 || count > item.count) throw new ActionError(`The stash has only ${item.count}.`);
  if (needsApproval) {
    const pending: PendingTransfer = { id: newId(), from: STASH_FROM, to: actor.uid, itemId: stashId, itemName: item.name || "Item", count, at: ctx?.now?.() ?? Date.now() };
    table.transfers = [...(table.transfers ?? []), pending].slice(-20);
    log(table, `${name} asks to take ${what(item.name, count)} from the party stash; it waits for the GM's approval.`);
    return;
  }
  takeNow(table, actor.uid, stashId, count, ctx);
  log(table, `${name} takes ${what(item.name, count)} from the party stash.`);
}

/** The GM approves a waiting take from the stash (shared/transfers.ts settleTransfer). */
export function settleStashTake(table: TableState, t: PendingTransfer, ctx: EngineContext | undefined): void {
  takeNow(table, t.to, t.itemId, t.count, ctx);
}
