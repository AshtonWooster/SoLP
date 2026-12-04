// Only the rare, trust-sensitive steps run here: creating a game, joining one, the GM changing its invite code,
// the GM deleting the game or removing a player, and someone deleting their account; everything that writes
// to the public Workshop (functions/src/workshop.ts); posting to a GM's Discord channel (functions/src/discord.ts);
// plus a weekly cleanup of unused images.
// Live play never calls a function; the GM's browser hosts the table (see src/net).
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { HttpsError, onCall, type CallableRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onObjectDeleted, onObjectFinalized } from "firebase-functions/v2/storage";
import { countFile } from "./storageUsage.ts";
import { defineSecret } from "firebase-functions/params";
import { deleteAccountData } from "./deleteAccount.ts";
import { deleteGameAsGm } from "./deleteGame.ts";
import { handOverGame, removePlayerAsGm, setGameRole } from "./removePlayer.ts";
import { isGameGm } from "../../shared/gms.ts";
import { replaceInviteCode, unusedInviteCode } from "./inviteCodes.ts";
import { sweepImages } from "./sweepImages.ts";
import { connectDiscord, postDiscord, type Fetch } from "./discord.ts";
import * as workshop from "./workshop.ts";
import { turnServers as askCloudflare } from "./turn.ts";
import { emailConfirmed, VERIFY_FOR_WORKSHOP } from "../../shared/verify.ts";
import { newTable } from "../../shared/engine.ts";
import { afterWrongCode, type JoinAttempts, mayTryCode, minutesUntilRetry } from "../../shared/invites.ts";
import { DEFAULT_STAT_FORMULAS } from "../../shared/formulas.ts";
import { parseNewGame } from "../../shared/newGame.ts";
import type { GameDoc, GameRole, GmMeta, UserDoc } from "../../shared/types.ts";

initializeApp();
const db = getFirestore();

/**
 * The caller's uid. Spectators' anonymous sign-ins (the watch link, shared/watch.ts) may only fetch
 * relay servers; everything else needs a real account.
 */
function requireUid(req: CallableRequest, opts: { anonymous?: boolean } = {}): string {
  if (!req.auth) throw new HttpsError("unauthenticated", "Please log in.");
  if (!opts.anonymous && req.auth.token.firebase?.sign_in_provider === "anonymous") throw new HttpsError("unauthenticated", "Please log in with an account.");
  return req.auth.uid;
}

async function displayNameOf(req: CallableRequest): Promise<string> {
  const snap = await db.doc(`users/${req.auth!.uid}`).get();
  const doc = snap.data() as UserDoc | undefined;
  return doc?.displayName || req.auth!.token.name || req.auth!.token.email || "Player";
}

export const createGame = onCall(async (req) => {
  const uid = requireUid(req);
  // The New Game popup sends the description and switches too (shared/newGame.ts); both are cleaned.
  const { name, description, settings } = parseNewGame(req.data);
  if (!name) throw new HttpsError("invalid-argument", "Give your game a name.");
  // A few new games a day per account, so a script can't make games to fill with uploads.
  await workshop.useLimit(db, uid, "createGame", Date.now());
  const displayName = await displayNameOf(req);
  const gameRef = db.collection("games").doc();

  await db.runTransaction(async (tx) => {
    const code = await unusedInviteCode(db, tx);
    const game: GameDoc = {
      name,
      gmId: uid,
      memberIds: [uid],
      members: { [uid]: { displayName, role: "gm" } },
      createdAt: Date.now(),
      ...(description ? { description } : {}),
      // New games use the standard stat formulas; older games keep their numbers (shared/formulas.ts).
      // Switches the GM didn't turn on start off, approvals written out (shared/gameSettings.ts).
      settings: { ...settings, statFormulas: { ...DEFAULT_STAT_FORMULAS } },
    };
    tx.set(gameRef, game);
    tx.set(gameRef.collection("gm").doc("meta"), { inviteCode: code } satisfies GmMeta);
    tx.set(gameRef.collection("gm").doc("notes"), { tokens: {} });
    tx.set(gameRef.collection("table").doc("state"), newTable());
    tx.set(db.doc(`inviteCodes/${code}`), { gameId: gameRef.id });
  });
  return { id: gameRef.id };
});

/** Joining is permanent: the game stays on the player's front page from then on. */
export const joinGame = onCall(async (req) => {
  const uid = requireUid(req);
  const code = String(req.data?.code ?? "").trim().toUpperCase();
  // Too many wrong codes and the account waits, so codes can't be guessed (shared/invites.ts).
  const attemptsRef = db.doc(`joinAttempts/${uid}`);
  const attempts = (await attemptsRef.get()).data() as JoinAttempts | undefined;
  if (!mayTryCode(attempts, Date.now())) {
    throw new HttpsError("resource-exhausted", `Too many wrong invite codes. Try again in ${minutesUntilRetry(attempts!, Date.now())} minutes.`);
  }
  const invite = /^[A-Z0-9]{6}$/.test(code) ? await db.doc(`inviteCodes/${code}`).get() : undefined;
  const gameId = invite?.data()?.gameId as string | undefined;
  if (!gameId) {
    await db.runTransaction(async (tx) => {
      const a = (await tx.get(attemptsRef)).data() as JoinAttempts | undefined;
      tx.set(attemptsRef, afterWrongCode(a, Date.now()));
    });
    throw new HttpsError("not-found", "No game with that invite code.");
  }
  const displayName = await displayNameOf(req);

  await db.runTransaction(async (tx) => {
    const ref = db.doc(`games/${gameId}`);
    const game = (await tx.get(ref)).data() as GameDoc | undefined;
    if (!game) throw new HttpsError("not-found", "No game with that invite code.");
    if (game.memberIds.includes(uid)) return; // already in (GM or player)
    tx.update(ref, {
      memberIds: [...game.memberIds, uid],
      [`members.${uid}`]: { displayName, role: "player" satisfies GameRole },
    });
  });
  return { id: gameId };
});

/** The GM swaps the game's invite code for a new one; the old code stops working. */
export const newGameInviteCode = onCall(async (req) => {
  const uid = requireUid(req);
  const gameId = String(req.data?.gameId ?? "");
  if (!gameId || gameId.includes("/")) throw new HttpsError("invalid-argument", "No such game.");
  const gameRef = db.doc(`games/${gameId}`);

  const code = await db.runTransaction(async (tx) => {
    const game = (await tx.get(gameRef)).data() as GameDoc | undefined;
    if (!game || !isGameGm(game, uid)) throw new HttpsError("permission-denied", "Only the GM can change the invite code.");
    return replaceInviteCode(db, gameId, tx);
  });
  return { code };
});

/** The GM deletes the game and everything in it, after typing its name. */
export const deleteGame = onCall(async (req) => {
  const uid = requireUid(req);
  await deleteGameAsGm(db, getStorage().bucket(), uid, String(req.data?.gameId ?? ""), String(req.data?.name ?? ""));
  return { ok: true };
});

/**
 * The GM removes a player, with their character sheet, the items and effects they made, and their
 * images. The invite code changes too, so the old one can't bring them back.
 */
export const removePlayer = onCall(async (req) => {
  const uid = requireUid(req);
  const { inviteCode } = await removePlayerAsGm(db, getStorage().bucket(), uid, String(req.data?.gameId ?? ""), String(req.data?.uid ?? ""));
  return { ok: true, inviteCode };
});

/** A player leaves the game (removePlayer with their own uid). The GM hands the game to a player. */
export const handOver = onCall(async (req) => {
  const uid = requireUid(req);
  await handOverGame(db, uid, String(req.data?.gameId ?? ""), String(req.data?.uid ?? ""));
  return { ok: true };
});

/** The owner makes a player a co-GM or a co-GM a player again; a co-GM steps down to player (shared/gms.ts). */
export const setRole = onCall(async (req) => {
  const uid = requireUid(req);
  const role = req.data?.role === "gm" ? "gm" : "player";
  await setGameRole(db, uid, String(req.data?.gameId ?? ""), String(req.data?.uid ?? ""), role);
  return { ok: true };
});

/** Someone deletes their account and data, after typing their email and entering their password again. */
export const deleteAccount = onCall(async (req) => {
  const uid = requireUid(req);
  const { email, auth_time: authTime } = req.auth!.token;
  return deleteAccountData(db, getStorage().bucket(), getAuth(), { uid, email, authTime }, String(req.data?.email ?? ""));
});

/**
 * Weekly: logs uploaded images nothing in the database uses any more, reading in full only games
 * that changed; about every 4 weeks a full pass deletes the ones logged before that are still
 * unused (functions/src/sweepImages.ts).
 */
export const sweepUnusedImages = onSchedule({ schedule: "every monday 04:00", timeoutSeconds: 540 }, async () => {
  const left = await workshop.sweepUploads(getStorage().bucket());
  if (left) console.log(`Deleted ${left} Workshop uploads that were never published`);
  const r = await sweepImages(db, getStorage().bucket());
  const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
  const list = (names: string[]) => (names.length ? `:\n${names.slice(0, 200).join("\n")}` : "");
  console.log(`Read ${r.readInFull} games in full${r.fullPass ? ", finishing a full pass" : " (the rest hadn't changed)"}`);
  console.log(`Deleted ${r.deleted.length} unused images logged before (${mb(r.deletedBytes)} MB)${list(r.deleted)}`);
  console.log(`Will delete at the next full pass if still unused: ${r.flagged.length} images (${mb(r.flaggedBytes)} MB)${list(r.flagged)}`);
});

// ---- The Workshop (shared/workshop.ts). Clients never write Workshop documents themselves. ----

function caller(req: CallableRequest): workshop.Caller {
  const uid = requireUid(req);
  const t = req.auth!.token;
  // The admin claim is set only by `npm run admin` (scripts/admin.mjs), with the project's credentials.
  return { uid, admin: t.admin === true, name: String(t.name ?? "") };
}

/**
 * The caller, who must have confirmed their email (shared/verify.ts) to post to the public Workshop,
 * so scripted throwaway accounts can't publish, comment or stuff ratings. Admins always can.
 */
function confirmedCaller(req: CallableRequest): workshop.Caller {
  const c = caller(req);
  if (!c.admin && !emailConfirmed(req.auth!.token)) throw new HttpsError("failed-precondition", VERIFY_FOR_WORKSHOP);
  return c;
}

/** Publishing and adding read and write a whole package (25 MB at most), so they get more memory. */
const PACKAGE_WORK = { memory: "512MiB" as const, timeoutSeconds: 120 };

export const publishListing = onCall(PACKAGE_WORK, async (req) => workshop.publishListing(db, getStorage().bucket(), confirmedCaller(req), req.data));
export const publishCollection = onCall(async (req) => workshop.publishCollection(db, confirmedCaller(req), req.data));
export const addToGame = onCall(PACKAGE_WORK, async (req) => workshop.addToGame(db, getStorage().bucket(), caller(req), req.data));
export const rateListing = onCall(async (req) => workshop.rateListing(db, confirmedCaller(req), req.data));
export const commentOnListing = onCall(async (req) => workshop.commentOnListing(db, confirmedCaller(req), req.data));
export const deleteComment = onCall(async (req) => (await workshop.deleteComment(db, caller(req), req.data), { ok: true }));
export const reportListing = onCall(async (req) => (await workshop.reportListing(db, caller(req), req.data), { ok: true }));
export const updateListing = onCall(async (req) => (await workshop.updateListing(db, getStorage().bucket(), confirmedCaller(req), req.data), { ok: true }));
export const moderate = onCall(async (req) => (await workshop.moderate(db, caller(req), req.data), { ok: true }));

// ---- Connection relay (shared/turn.ts) ----

// Cloudflare Realtime TURN: the key's id and API token, set with `firebase functions:secrets:set`
// (README, "Players who can't connect"). Set both to "none" to deploy without a relay.
const turnKeyId = defineSecret("CLOUDFLARE_TURN_KEY_ID");
const turnKeyToken = defineSecret("CLOUDFLARE_TURN_KEY_TOKEN");

/** Short-lived TURN credentials for a signed-in device, so players on strict networks can still connect. */
export const turnServers = onCall({ secrets: [turnKeyId, turnKeyToken] }, async (req) => {
  const uid = requireUid(req, { anonymous: true });
  return askCloudflare(turnKeyId.value(), turnKeyToken.value(), () => workshop.useLimit(db, uid, "turn", Date.now()));
});

// ---- Each game's Storage total (shared/storageQuota.ts) ----
// Every upload and delete under games/{gameId}/ adjusts the total that storage.rules checks before
// an upload. A few function calls and one small write per upload; the weekly cleanup recounts.

export const countUpload = onObjectFinalized(async (e) => countFile(db, e.data.name, Number(e.data.size)));
export const countDelete = onObjectDeleted(async (e) => countFile(db, e.data.name, -Number(e.data.size)));

// Discord (shared/discord.ts): a GM connects a webhook, and a GM's screen posts the events the GM
// turned on. The webhook URL never leaves the server.
export const discordConnect = onCall(async (req) => connectDiscord(db, fetch as unknown as Fetch, requireUid(req), req.data));
export const discordPost = onCall(async (req) => postDiscord(db, fetch as unknown as Fetch, requireUid(req), req.data));
