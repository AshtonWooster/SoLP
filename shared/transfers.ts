// Item trades between players: a player gives an item (or some of a stack) from their inventory to
// another player in the game. The host moves it between the two character sheets through
// SheetAccess (shared/rewards.ts), the way rewards are paid, and the trade goes in the table log.
//
// With the Game setting "Approve item trades" on, a trade waits on the table (`table.transfers`,
// which only the GM's screens get) until the GM approves or declines it. The item stays with the
// giver until then, and is checked again when the GM approves.
import { settleStashTake, STASH_FROM } from "./stash.ts";
import type { InventoryItem } from "./character.ts";
import type { EngineContext } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { newId } from "./id.ts";
import { sheetsOf, withItems } from "./rewards.ts";
import type { PendingTransfer, TableState } from "./types.ts";

/** Trades waiting for the GM at once; the oldest goes first when there are more. */
export const MAX_PENDING_TRANSFERS = 20;

/** A player's name in the log: their character's, from their token, or their account's. */
function nameOf(table: TableState, uid: string, fallback: string): string {
  return Object.values(table.tokens).find((t) => t.ownerId === uid && t.side === "player")?.name || fallback;
}

const what = (name: string, count: number) => `${count > 1 ? `${count} ` : ""}${name || "an item"}`;

/**
 * The receiver's inventory items with `count` of the item added: onto their stack of the same
 * library item where it stacks, in free Slots otherwise. A copy keeps the giver's details (uses
 * left included), so an item not from the library moves too.
 */
export function addCopies(items: InventoryItem[], slotCount: number, item: InventoryItem, count: number): { items: InventoryItem[] } | { error: string } {
  let out = items;
  for (let i = 0; i < count; i++) {
    const stack = item.templateId && item.stacking ? out.find((x) => x.templateId === item.templateId && x.count < Math.max(1, x.maxStack)) : undefined;
    if (stack) {
      out = out.map((x) => (x === stack ? { ...x, count: x.count + 1 } : x));
      continue;
    }
    if (out.length >= slotCount) return { error: `All ${slotCount} Slots are full.` };
    out = [...out, { ...item, id: newId(), count: 1 }];
  }
  return { items: out };
}

/** Checks a trade and works out both players' new inventories, or says why it can't happen. */
function plan(from: string, to: string, itemId: string, count: number, ctx: EngineContext | undefined) {
  const sheets = sheetsOf(ctx);
  if (from === to) throw new ActionError("Pick another player to give it to.");
  if (!sheets.players().includes(to)) throw new ActionError("That player isn't in the game.");
  const giver = sheets.sheet(from);
  if (!giver) throw new ActionError("Make a character first.");
  const receiver = sheets.sheet(to);
  if (!receiver) throw new ActionError("That player has no character yet.");
  const item = giver.inventory.items.find((i) => i.id === itemId);
  if (!item) throw new ActionError("That item isn't in the inventory any more.");
  if (count < 1 || count > item.count) throw new ActionError(`There ${item.count === 1 ? "is" : "are"} only ${item.count} to give.`);
  // A library item that still stacks joins the receiver's stack the library way; others are copied as they are.
  const t = item.templateId ? sheets.item(item.templateId) : undefined;
  const added = t && item.templateId && t.stacking ? withItems(receiver.inventory, item.templateId, t, count) : addCopies(receiver.inventory.items, receiver.inventory.slotCount, item, count);
  if ("error" in added) throw new ActionError(`They have no room: ${added.error}`);
  const left = giver.inventory.items.flatMap((i) => (i.id !== itemId ? [i] : i.count > count ? [{ ...i, count: i.count - count }] : []));
  return { item, giverItems: left, receiverItems: added.items };
}

function move(from: string, to: string, itemId: string, count: number, ctx: EngineContext | undefined): InventoryItem {
  const p = plan(from, to, itemId, count, ctx);
  const sheets = sheetsOf(ctx);
  sheets.save(from, { items: p.giverItems });
  sheets.save(to, { items: p.receiverItems });
  return p.item;
}

/**
 * A player gives another player an item from their inventory: right away, or, when the GM approves
 * trades, once the GM says yes. Either way it goes in the log.
 */
export function giveItem(table: TableState, actor: Actor, a: { itemId: unknown; to: unknown; count?: unknown }, ctx: EngineContext | undefined, needsApproval: boolean): void {
  const itemId = String(a.itemId ?? "");
  const to = String(a.to ?? "");
  const count = Math.round(Number(a.count ?? 1) || 0);
  const giver = nameOf(table, actor.uid, actor.displayName);
  const receiver = nameOf(table, to, "another player");
  if (needsApproval) {
    // Checked now so the player hears at once if it can't happen; checked again when approved.
    const { item } = plan(actor.uid, to, itemId, count, ctx);
    const pending: PendingTransfer = { id: newId(), from: actor.uid, to, itemId, itemName: item.name || "Item", count, at: ctx?.now?.() ?? Date.now() };
    table.transfers = [...(table.transfers ?? []), pending].slice(-MAX_PENDING_TRANSFERS);
    log(table, `${giver} offers ${what(pending.itemName, count)} to ${receiver}; it waits for the GM's approval.`);
    return;
  }
  const item = move(actor.uid, to, itemId, count, ctx);
  log(table, `${giver} gives ${what(item.name, count)} to ${receiver}.`);
}

/** The GM approves a waiting trade (the item moves now, if the giver still has it) or declines it. */
export function settleTransfer(table: TableState, transferId: unknown, approve: boolean, ctx: EngineContext | undefined): void {
  const t = table.transfers?.find((x) => x.id === String(transferId));
  if (!t) throw new ActionError("That trade was already settled.");
  const receiver = nameOf(table, t.to, "another player");
  if (t.from === STASH_FROM) {
    // Taking from the party stash (shared/stash.ts).
    if (approve) settleStashTake(table, t, ctx);
    table.transfers = table.transfers!.filter((x) => x !== t);
    if (!table.transfers.length) delete table.transfers;
    log(table, approve ? `The GM approves: ${receiver} takes ${what(t.itemName, t.count)} from the party stash.` : `The GM declines ${receiver}'s take of ${what(t.itemName, t.count)} from the party stash.`);
    return;
  }
  const giver = nameOf(table, t.from, "A player");
  if (approve) move(t.from, t.to, t.itemId, t.count, ctx);
  table.transfers = table.transfers!.filter((x) => x !== t);
  if (!table.transfers.length) delete table.transfers;
  log(table, approve ? `The GM approves: ${giver} gives ${what(t.itemName, t.count)} to ${receiver}.` : `The GM declines ${giver}'s offer of ${what(t.itemName, t.count)} to ${receiver}.`);
}
