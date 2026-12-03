// Loot piles: a reward the party splits instead of each player getting the same thing. The GM pays a
// quest or an encounter's spoils as a pile; it reaches the players as a popup (shared/popups.ts)
// listing what's in it, and each of them takes what they want, one item at a time, until it's gone.
// Ahn in a pile is split evenly between the players it's for as soon as it's sent (any remainder
// stays with the GM). Every pick goes in the table log, so the party can see who took what.
//
// The pile lives in the popup on the table, so it costs no database reads or writes of its own: the
// host saves players' sheets through SheetAccess (shared/rewards.ts), as popup rewards do.
import type { EngineContext } from "./combat.ts";
import { ActionError, log, type Actor } from "./core.ts";
import { newId } from "./id.ts";
import { dealRecipients, MAX_AHN, sheetsOf, withItems } from "./rewards.ts";
import type { GmPopup, LootItem, PlayerLoot, TableState } from "./types.ts";

/** Different items a pile can hold. */
export const MAX_LOOT_ITEMS = 20;
/** Of one item, in one pile. */
export const MAX_LOOT_COUNT = 99;

const whole = (n: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(n) || 0)));

/** The pile's items, merged by item and checked against the item library (deleted ones are left out). */
export function cleanLootItems(raw: unknown, ctx: EngineContext | undefined): LootItem[] {
  const sheets = sheetsOf(ctx);
  const out: LootItem[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    const itemId = typeof r?.itemId === "string" ? r.itemId : "";
    const t = itemId ? sheets.item(itemId) : undefined;
    if (!t) continue;
    const count = whole(r.count ?? 1, 1, MAX_LOOT_COUNT);
    const same = out.find((x) => x.itemId === itemId);
    if (same) same.count = same.left = Math.min(MAX_LOOT_COUNT, same.count + count);
    else out.push({ itemId, itemName: t.name || String(r.itemName || "Item").slice(0, 60), count, left: count });
  }
  return out.slice(0, MAX_LOOT_ITEMS);
}

/** "3 Bandage, Sword and 40 Ahn": what's in a pile, in words. */
export function lootSummary(items: { itemName: string; count: number }[], ahn?: number): string {
  const parts = [...items.map((i) => `${i.count > 1 ? `${i.count} ` : ""}${i.itemName}`), ...(ahn ? [`${ahn} Ahn`] : [])];
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "");
}

/**
 * The popup that carries a loot pile, to the players picked (or every player in the game now). Ahn
 * is shared out right away; the items wait for players to take them.
 */
export function lootPopup(
  a: { id?: string; title: string; text?: string; items: unknown; ahn?: unknown; to?: string[] },
  ctx: EngineContext | undefined,
): GmPopup {
  const sheets = sheetsOf(ctx);
  const items = cleanLootItems(a.items, ctx);
  const ahn = whole(a.ahn, 0, MAX_AHN);
  if (!items.length && !ahn) throw new ActionError("The loot pile is empty: add an item or some Ahn.");
  const to = dealRecipients([...new Set((a.to ?? []).map(String).filter(Boolean))], ctx).slice(0, 50);
  if (!to.length) throw new ActionError("There are no players to share the loot with.");
  const ahnEach = Math.floor(ahn / to.length);
  if (ahnEach) {
    for (const uid of to) {
      const sheet = sheets.sheet(uid);
      if (sheet) sheets.save(uid, { ahn: Math.min(MAX_AHN, sheet.ahn + ahnEach) });
    }
  }
  return {
    id: String(a.id || newId()).slice(0, 80),
    title: String(a.title || "Loot").slice(0, 80),
    ...(a.text ? { text: String(a.text).slice(0, 4000) } : {}),
    loot: { items, ...(ahnEach ? { ahnEach } : {}) },
    to,
    sentAt: Date.now(),
  };
}

/** What a player's screen gets of a pile: what's left, their share of Ahn, and what they took. */
export function playerLoot(p: GmPopup, uid: string): PlayerLoot | undefined {
  if (!p.loot) return undefined;
  const mine = p.loot.taken?.[uid];
  return {
    items: p.loot.items.map((i) => ({ itemId: i.itemId, itemName: i.itemName, left: i.left, count: i.count })),
    ...(p.loot.ahnEach ? { ahnEach: p.loot.ahnEach } : {}),
    ...(mine && Object.keys(mine).length ? { mine: { ...mine } } : {}),
  };
}

/** A player takes one of an item from a pile sent to them. It goes in the log. */
export function takeLoot(table: TableState, popup: GmPopup, actor: Actor, itemId: unknown, ctx: EngineContext | undefined): void {
  const pile = popup.loot;
  if (!pile) throw new ActionError("That popup has no loot.");
  const item = pile.items.find((i) => i.itemId === String(itemId));
  if (!item || item.left <= 0) throw new ActionError("Someone already took the last one.");
  const sheets = sheetsOf(ctx);
  const sheet = sheets.sheet(actor.uid);
  if (!sheet) throw new ActionError("Make a character first.");
  const t = sheets.item(item.itemId);
  if (!t) throw new ActionError("That item is no longer in the item library.");
  const added = withItems(sheet.inventory, item.itemId, t, 1);
  if ("error" in added) throw new ActionError(`No room: ${added.error}`);
  sheets.save(actor.uid, { items: added.items });
  item.left -= 1;
  const mine = pile.taken?.[actor.uid] ?? {};
  pile.taken = { ...pile.taken, [actor.uid]: { ...mine, [item.itemId]: (mine[item.itemId] ?? 0) + 1 } };
  const who = Object.values(table.tokens).find((x) => x.ownerId === actor.uid && x.side === "player")?.name || actor.displayName;
  log(table, `${who} takes ${item.itemName} from ${popup.title ?? "the loot"}.`);
}

/** How many items are still in a pile. */
export function lootLeft(p: Pick<GmPopup, "loot">): number {
  return (p.loot?.items ?? []).reduce((n, i) => n + i.left, 0);
}

