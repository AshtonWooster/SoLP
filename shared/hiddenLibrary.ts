// Effect and item library entries the GM hides from players: boss Passives, loot not found yet.
// A hidden entry lives in a GM-only collection (effectsGm, itemsGm; firestore.rules), not with a flag
// in the shared one, because Firestore rules can't filter a collection players read whole. Hiding
// moves the entry across under the same id, so everything that points at it keeps working for the GM
// and the table (the host reads both). Nothing is hidden unless the GM hides it, so existing games
// look the same.

export type HideableLibrary = "effects" | "items";

/** Where an entry is kept: the shared collection, or the GM-only one when it's hidden. */
export function libraryCollection(kind: HideableLibrary, hidden: boolean): string {
  return hidden ? `${kind}Gm` : kind;
}

/** An entry as GM screens see it: hidden ones are marked (the mark is never saved). */
export type WithHidden<T> = T & { gmOnly?: true };

/**
 * The shared entries and the GM-only ones as one library, the hidden ones marked. If an id is in both
 * (a move that was cut off halfway), the hidden copy wins, so nothing meant to be secret shows as open.
 * Undefined until both have loaded, so a screen never shows a library with the hidden part missing.
 */
export function mergeHidden<T extends object>(open: Record<string, T> | undefined, hidden: Record<string, T> | undefined): Record<string, WithHidden<T>> | undefined {
  if (!open || !hidden) return undefined;
  const out: Record<string, WithHidden<T>> = { ...open };
  for (const [id, entry] of Object.entries(hidden)) out[id] = { ...entry, gmOnly: true };
  return out;
}

/** An entry without the screen-only mark, ready to save. */
export function withoutMark<T extends object>(entry: WithHidden<T>): T {
  const { gmOnly: _gmOnly, ...rest } = entry as T & { gmOnly?: true };
  return rest as T;
}

/** Whether an entry is hidden from players. */
export const isHidden = (entry: object | undefined): boolean => (entry as { gmOnly?: unknown } | undefined)?.gmOnly === true;

/**
 * Moving an entry between the two: where to write it and which copy to delete. Players' own entries
 * can't be hidden (they'd lose them), so the caller checks `mayHide` first.
 */
export function hideMove(kind: HideableLibrary, hide: boolean): { from: string; to: string } {
  return { from: libraryCollection(kind, !hide), to: libraryCollection(kind, hide) };
}

/** Only the GM's own entries can be hidden: a player's entry would vanish from its maker. */
export const mayHide = (entry: { createdBy?: string } | undefined): boolean => !!entry && !entry.createdBy;
