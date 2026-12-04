// Making and replacing a game's watch link (shared/watch.ts), from Game settings.
import { doc, getDoc, setDoc, writeBatch } from "firebase/firestore";
import { db } from "./firebase.ts";
import { isWatchCode, newWatchCode } from "../shared/watch.ts";

/** The game's current watch code, if it has one (one read, GM only). */
export async function currentWatchCode(gameId: string): Promise<string | undefined> {
  const code = (await getDoc(doc(db, "games", gameId, "gm", "watch"))).data()?.code;
  return isWatchCode(code) ? code : undefined;
}

/** A new watch link: the old one, if any, stops working. Returns the new code. */
export async function makeWatchLink(gameId: string, old?: string): Promise<string> {
  const code = newWatchCode();
  const batch = writeBatch(db);
  if (old) batch.delete(doc(db, "watch", old));
  batch.set(doc(db, "watch", code), { gameId, createdAt: Date.now() });
  batch.set(doc(db, "games", gameId, "gm", "watch"), { code });
  await batch.commit();
  return code;
}

/** Turns the link off: nobody can open it any more. */
export async function removeWatchLink(gameId: string, code: string): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, "watch", code));
  batch.delete(doc(db, "games", gameId, "gm", "watch"));
  await batch.commit();
}

/** A spectator registers with the code it opened, so it may connect. Returns the game it watches, or undefined if the link is off. */
export async function registerWatcher(uid: string, code: string): Promise<string | undefined> {
  const link = await getDoc(doc(db, "watch", code));
  const gameId = link.data()?.gameId;
  if (typeof gameId !== "string") return undefined;
  await setDoc(doc(db, "games", gameId, "watchers", uid), { code, at: Date.now() });
  return gameId;
}

