// Confirming the account's email (shared/verify.ts): checked before every upload, and sent from
// sign-up and Account settings.
import { sendEmailVerification } from "firebase/auth";
import { uploadBytes, type StorageReference, type UploadMetadata } from "firebase/storage";
import { emailConfirmed, VERIFY_TO_UPLOAD } from "../shared/verify.ts";
import { doc, getDoc } from "firebase/firestore";
import { fitsInGame, gameFullMessage, gameOfPath, type GameStorage } from "../shared/storageQuota.ts";
import { auth, db } from "./firebase.ts";

/**
 * Resolves once the signed-in account's email is confirmed and its ID token says so. Someone who
 * just opened the link in another tab is picked up here: the account is reloaded and the token
 * renewed, since storage.rules reads the token, not the account. Throws VERIFY_TO_UPLOAD otherwise.
 */
export async function ensureEmailConfirmed(): Promise<void> {
  const u = auth.currentUser;
  if (!u) throw new Error("Please log in.");
  if (!u.emailVerified) await u.reload().catch(() => {});
  const now = auth.currentUser ?? u;
  if (!now.emailVerified) throw new Error(VERIFY_TO_UPLOAD);
  if (!emailConfirmed((await now.getIdTokenResult()).claims)) await now.getIdToken(true);
}

/**
 * uploadBytes, after checking what storage.rules checks: the email is confirmed, and the file fits in
 * its game's Storage allowance (shared/storageQuota.ts). Says why in words instead of "permission denied".
 */
export async function uploadFile(r: StorageReference, data: Blob | Uint8Array | ArrayBuffer, metadata?: UploadMetadata) {
  await ensureEmailConfirmed();
  const gameId = gameOfPath(r.fullPath);
  if (gameId) {
    const size = data instanceof Blob ? data.size : data.byteLength;
    const used = (await getDoc(doc(db, "gameStorage", gameId)).catch(() => undefined))?.data() as GameStorage | undefined;
    if (!fitsInGame(used?.bytes, size)) throw new Error(gameFullMessage(used?.bytes ?? 0));
  }
  return uploadBytes(r, data, metadata);
}

/** Emails the confirmation link; opening it comes back to Account settings (/settings). */
export async function sendConfirmationEmail(): Promise<void> {
  const u = auth.currentUser;
  if (!u) throw new Error("Please log in.");
  await sendEmailVerification(u, { url: `${location.origin}/settings` }).catch((err) => {
    // A domain that isn't in the project's authorized list refuses the return link: send a plain one.
    if ((err as { code?: string })?.code === "auth/unauthorized-continue-uri") return sendEmailVerification(u);
    throw err;
  });
}
