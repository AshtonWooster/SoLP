// Reading and hiding GM-only library entries (shared/hiddenLibrary.ts).
import { useMemo } from "react";
import { doc, writeBatch } from "firebase/firestore";
import { hideMove, isHidden, libraryCollection, mergeHidden, withoutMark, type HideableLibrary, type WithHidden } from "../shared/hiddenLibrary.ts";
import { useCollection } from "./api.ts";
import { db } from "./firebase.ts";

/**
 * A game's effect or item library as this person may see it: for the GM, the shared entries plus the
 * hidden ones (marked gmOnly); for players, the shared ones only. Undefined while loading.
 */
export function useLibraryCollection<T extends object>(gameId: string | null | undefined, kind: HideableLibrary, isGm: boolean): Record<string, WithHidden<T>> | undefined {
  const open = useCollection<T>(gameId ? `games/${gameId}/${kind}` : null);
  const hidden = useCollection<T>(gameId && isGm ? `games/${gameId}/${libraryCollection(kind, true)}` : null);
  return useMemo(() => (isGm ? mergeHidden(open, hidden) : open), [isGm, open, hidden]);
}

/** The document an entry is saved in: the GM-only collection if it's hidden. */
export const libraryDocRef = (gameId: string, kind: HideableLibrary, id: string, entry: object | undefined) => doc(db, "games", gameId, libraryCollection(kind, isHidden(entry)), id);

/** Hides an entry from players, or shows it again: moves it across under the same id, in one write. */
export async function setLibraryHidden(gameId: string, kind: HideableLibrary, id: string, entry: object, hide: boolean): Promise<void> {
  const { from, to } = hideMove(kind, hide);
  const batch = writeBatch(db);
  batch.set(doc(db, "games", gameId, to, id), withoutMark(entry as WithHidden<object>));
  batch.delete(doc(db, "games", gameId, from, id));
  await batch.commit();
}
