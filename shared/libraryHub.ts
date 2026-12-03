// The Library in the top bar: one place for every game's Campaign library, with a switcher between
// them. Each library still lives in its own game (games/{gameId}/library), so nothing moves; this
// only picks which one to open.
//
// To keep reads low, the top bar's Library opens the library you used last on this device without
// reading anything first. The list of your games is read once, only when you open the switcher or
// have no library to go back to.

import type { GameDoc } from "./types.ts";
import { isGameGm } from "./gms.ts";

export interface LibraryGame {
  id: string;
  name: string;
  /** "gm" for the games you run. */
  role: "gm" | "player";
  createdAt: number;
}

export const LAST_LIBRARY_KEY = "solp.lastLibrary";

/** The games a user is in, as switcher rows: the games they run first, then the rest, newest first in each. */
export function libraryGames(docs: { id: string; data: GameDoc }[], uid: string): LibraryGame[] {
  return docs
    .filter((d) => d.data.memberIds?.includes(uid))
    .map((d) => ({ id: d.id, name: d.data.name || "Untitled game", role: (isGameGm(d.data, uid) ? "gm" : "player") as LibraryGame["role"], createdAt: d.data.createdAt ?? 0 }))
    .sort((a, b) => (a.role === b.role ? b.createdAt - a.createdAt : a.role === "gm" ? -1 : 1));
}

/** Which library the top bar's Library opens: the one used last if it's still yours, else your only one. */
export function pickLibrary(games: LibraryGame[] | undefined, last: string | null | undefined): string | undefined {
  if (last && (!games || games.some((g) => g.id === last))) return last;
  if (games?.length === 1) return games[0].id;
  return undefined;
}
