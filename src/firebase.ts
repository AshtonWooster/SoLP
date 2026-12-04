import type { DiscordPost } from "../shared/discord.ts";
import { cleanErrorMessage } from "../shared/usability.ts";
import { initializeApp, type FirebaseOptions } from "firebase/app";
import { connectAuthEmulator, getAuth, signOut } from "firebase/auth";
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
} from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { connectStorageEmulator, getStorage } from "firebase/storage";
import type { AddInput, AddResult, CollectionInput, ModerationInput, PublishInput, VersionState } from "../shared/workshop.ts";
import type { NewGameRequest } from "../shared/newGame.ts";
import type { TurnReply } from "../shared/turn.ts";

/** In `npm run dev` everything talks to the local Firebase emulators under a demo project. */
const useEmulators = import.meta.env.DEV || import.meta.env.VITE_USE_EMULATORS === "true";

async function loadConfig(): Promise<FirebaseOptions> {
  if (useEmulators) return { projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com", storageBucket: "demo-solp.appspot.com" };
  // Firebase Hosting serves the project's web config here, so no keys live in the repo.
  const res = await fetch("/__/firebase/init.json");
  if (!res.ok) throw new Error("Couldn't load Firebase config. Is the site deployed on Firebase Hosting?");
  return res.json();
}

const app = initializeApp(await loadConfig());
export const auth = getAuth(app);
// Token fields like ownerId are optional; leave them out instead of rejecting the save.
// The cache is kept on the device (shared by its tabs), so a screen opened again within half an
// hour is charged only for documents that changed, not for every item, effect and enemy again.
export const db = initializeFirestore(app, {
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
});
export const functions = getFunctions(app);
export const storage = getStorage(app);

if (useEmulators) {
  // Use the page's own host so phones on the same Wi-Fi reach the laptop's emulators too.
  const host = location.hostname;
  connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
}

/**
 * Logs out and wipes this device's saved copy of the games, so the next person on a shared
 * device can't read it. Firestore can't be used again after this, so the page reloads at `to`.
 */
export async function logOut(to = "/"): Promise<void> {
  await signOut(auth).catch(() => {});
  await terminate(db).catch(() => {});
  await clearIndexedDbPersistence(db).catch((err) => console.warn("Couldn't clear saved game data", err));
  location.assign(to);
}

export const createGameFn = httpsCallable<NewGameRequest, { id: string }>(functions, "createGame");
export const joinGameFn = httpsCallable<{ code: string }, { id: string }>(functions, "joinGame");
export const newInviteCodeFn = httpsCallable<{ gameId: string }, { code: string }>(functions, "newGameInviteCode");
export const handOverFn = httpsCallable<{ gameId: string; uid: string }, { ok: boolean }>(functions, "handOver");
export const setRoleFn = httpsCallable<{ gameId: string; uid: string; role: "gm" | "player" }, { ok: boolean }>(functions, "setRole");
export const removePlayerFn = httpsCallable<{ gameId: string; uid: string }, { ok: boolean; inviteCode?: string }>(functions, "removePlayer");
export const deleteGameFn = httpsCallable<{ gameId: string; name: string }, { ok: boolean }>(functions, "deleteGame");
/** Short-lived TURN relay credentials (shared/turn.ts, src/net/rtc.ts). */
export const turnServersFn = httpsCallable<void, TurnReply>(functions, "turnServers");
/** Discord (shared/discord.ts, functions/src/discord.ts): a GM connects a webhook, and a GM's screen posts. */
export const discordConnectFn = httpsCallable<{ gameId: string; url: string | null }, { webhook?: string }>(functions, "discordConnect");
export const discordPostFn = httpsCallable<{ gameId: string; post: DiscordPost; link?: string }, { posted: boolean }>(functions, "discordPost");
export const deleteAccountFn = httpsCallable<{ email: string }, { deletedGames: number }>(functions, "deleteAccount");

// The Workshop (functions/src/workshop.ts): every write to it goes through these.
export const publishListingFn = httpsCallable<PublishInput, { listingId: string; n: number; state: VersionState }>(functions, "publishListing");
export const addToGameFn = httpsCallable<AddInput, AddResult>(functions, "addToGame");
export const publishCollectionFn = httpsCallable<CollectionInput, { listingId: string; n: number; state: VersionState }>(functions, "publishCollection");
export const rateListingFn = httpsCallable<{ listingId: string; stars: number }, { stars: number }>(functions, "rateListing");
export const commentOnListingFn = httpsCallable<{ listingId: string; text: string; replyTo?: string }, { id: string }>(functions, "commentOnListing");
export const deleteCommentFn = httpsCallable<{ listingId: string; commentId: string }, { ok: boolean }>(functions, "deleteComment");
export const reportListingFn = httpsCallable<{ listingId: string; commentId?: string; reason: string; text?: string }, { ok: boolean }>(functions, "reportListing");
export const updateListingFn = httpsCallable<{ listingId: string; unlisted?: boolean; commentsOff?: boolean; allowForks?: boolean; delete?: boolean }, { ok: boolean }>(functions, "updateListing");
export const moderateFn = httpsCallable<ModerationInput, { ok: boolean }>(functions, "moderate");
/** Firebase errors carry codes like "auth/wrong-password"; turn the common ones into plain sentences. */
export function friendlyError(err: unknown): string {
  const code = (err as { code?: string })?.code ?? "";
  const messages: Record<string, string> = {
    "auth/invalid-credential": "Wrong email or password.",
    "auth/wrong-password": "Wrong email or password.",
    "auth/user-not-found": "Wrong email or password.",
    "auth/email-already-in-use": "An account with that email already exists.",
    "auth/invalid-email": "Enter a valid email address.",
    "auth/weak-password": "Password must be at least 8 characters.",
    "auth/too-many-requests": "Too many attempts. Wait a minute and try again.",
    "auth/network-request-failed": "Can't reach the server. Check your connection.",
  };
  if (messages[code]) return messages[code];
  // Callable function errors carry the message we wrote on the server.
  if (code.startsWith("functions/")) return cleanErrorMessage((err as Error).message);
  return cleanErrorMessage((err as Error)?.message ?? "");
}
