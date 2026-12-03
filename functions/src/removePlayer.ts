// A player leaves a game for good, with what's theirs in it: their place in the game, their
// character sheet, the items and effects they made, their connection handshakes and the images they
// uploaded. Used when the GM removes a player (everything goes) and when a player deletes their
// account (items and effects the GM approved stay with the game).
// Kept apart from index.ts so tests can run it against the emulators.
import type { Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import type { GameDoc } from "../../shared/types.ts";
import { handedOver } from "../../shared/usability.ts";
import { isGameGm, withRole } from "../../shared/gms.ts";
import type { GameRole } from "../../shared/types.ts";
import type { GameFiles } from "./deleteGame.ts";
import { replaceInviteCode } from "./inviteCodes.ts";

/**
 * The GM removes a player from their game, with all of that player's data in it, and the game gets a
 * new invite code, so the one the player knows can't bring them back. Returns the new code. Or a
 * player leaves on their own (usability 8B): what the GM approved stays, and the code stays the same.
 */
export async function removePlayerAsGm(db: Firestore, files: GameFiles | undefined, gmUid: string, gameId: string, playerUid: string): Promise<{ inviteCode?: string }> {
  if (!gameId || gameId.includes("/") || !playerUid || playerUid.includes("/")) throw new HttpsError("invalid-argument", "No such player.");
  const game = (await db.doc(`games/${gameId}`).get()).data() as GameDoc | undefined;
  if (!game) throw new HttpsError("not-found", "No such game.");
  if (playerUid === game.gmId) throw new HttpsError("invalid-argument", game.gmId === gmUid ? "Hand the game to a player before you leave it." : "The GM can't be removed.");
  const leaving = gmUid === playerUid && !!game.members[playerUid];
  if (!isGameGm(game, gmUid) && !leaving) throw new HttpsError("permission-denied", "Only the GM can remove players.");
  // Co-GMs remove players; only the owner removes another GM.
  if (!leaving && game.gmId !== gmUid && isGameGm(game, playerUid)) throw new HttpsError("permission-denied", "Only the game's owner can remove a GM.");
  await removePlayerData(db, files, gameId, playerUid, { keepApproved: leaving });
  if (leaving) return {};
  const inviteCode = await db.runTransaction((tx) => replaceInviteCode(db, gameId, tx));
  return { inviteCode };
}

/**
 * Removes a player and what they made from a game they don't GM. Safe to run again if it stopped partway.
 * `keepApproved`: items and effects the GM approved stay with the game (when a player deletes their account).
 */
export async function removePlayerData(db: Firestore, files: GameFiles | undefined, gameId: string, uid: string, opts: { keepApproved: boolean }): Promise<void> {
  const gameRef = db.doc(`games/${gameId}`);
  // Their place goes first: the security rules then turn them away, so nothing new of theirs arrives.
  await db.runTransaction(async (tx) => {
    const game = (await tx.get(gameRef)).data() as GameDoc | undefined;
    if (!game) return;
    const members = { ...game.members };
    delete members[uid];
    tx.update(gameRef, { memberIds: game.memberIds.filter((m) => m !== uid), members });
  });
  await db.recursiveDelete(gameRef.collection("characters").doc(uid));

  const [items, effects, signals] = await Promise.all([
    gameRef.collection("items").where("createdBy", "==", uid).get(),
    gameRef.collection("effects").where("createdBy", "==", uid).get(),
    gameRef.collection("signals").where("uid", "==", uid).get(),
  ]);
  const writer = db.bulkWriter();
  const mine = [
    ...items.docs.filter((d) => !opts.keepApproved || d.get("pending") === true),
    ...effects.docs.filter((d) => !opts.keepApproved || d.get("approved") !== true),
    ...signals.docs,
  ];
  for (const d of mine) void writer.delete(d.ref);
  await writer.close();

  await files?.deleteFiles({ prefix: `games/${gameId}/users/${uid}/` }).catch((err) => console.error(`Couldn't delete images of ${uid} in game ${gameId}`, err));
}

/**
 * The owner hands the game to a player or co-GM (usability 8B): they become its owner, and the old
 * owner stays on as a player. Everything the GMs made stays with the game: GM documents and files are
 * checked against the GM role, not who made them, so the new owner sees and edits all of it. The
 * library entries the old owner wrote stop being theirs (releaseAuthorship), so as a player they
 * can't change them through shared party notes.
 */
export async function handOverGame(db: Firestore, gmUid: string, gameId: string, toUid: string): Promise<void> {
  if (!gameId || gameId.includes("/") || !toUid || toUid.includes("/")) throw new HttpsError("invalid-argument", "No such player.");
  const ref = db.doc(`games/${gameId}`);
  await db.runTransaction(async (tx) => {
    const game = (await tx.get(ref)).data() as GameDoc | undefined;
    if (!game) throw new HttpsError("not-found", "No such game.");
    if (game.gmId !== gmUid) throw new HttpsError("permission-denied", "Only the GM can hand the game over.");
    const next = handedOver(game, toUid);
    if (!next) throw new HttpsError("invalid-argument", "Pick a player in this game.");
    tx.update(ref, next);
  });
  await releaseAuthorship(db, gameId, gmUid);
}

/**
 * Co-GMs (shared/gms.ts): the owner makes a player a GM, or a co-GM a player again; a co-GM can step
 * down to player. A GM who becomes a player no longer owns the library entries they wrote as GM.
 */
export async function setGameRole(db: Firestore, byUid: string, gameId: string, uid: string, role: GameRole): Promise<void> {
  if (!gameId || gameId.includes("/") || !uid || uid.includes("/")) throw new HttpsError("invalid-argument", "No such player.");
  const ref = db.doc(`games/${gameId}`);
  const demoted = await db.runTransaction(async (tx) => {
    const game = (await tx.get(ref)).data() as GameDoc | undefined;
    if (!game || !game.memberIds.includes(byUid)) throw new HttpsError("not-found", "No such game.");
    const next = withRole(game, byUid, uid, role);
    if ("error" in next) throw new HttpsError("permission-denied", next.error);
    const was = game.members[uid].role;
    if (was === role) return false;
    tx.update(ref, { members: next.members });
    return was === "gm";
  });
  if (demoted) await releaseAuthorship(db, gameId, uid);
}

/**
 * Library entries someone wrote while a GM stay with the game: their name comes off them, so as a
 * player (party notes) they can't change their card or delete them. A query and a write per entry,
 * only when a GM becomes a player.
 */
async function releaseAuthorship(db: Firestore, gameId: string, uid: string): Promise<void> {
  const mine = await db.collection(`games/${gameId}/library`).where("createdBy", "==", uid).get();
  if (mine.empty) return;
  const writer = db.bulkWriter();
  for (const d of mine.docs) void writer.update(d.ref, { createdBy: "" });
  await writer.close();
}
