// Invite codes (inviteCodes/{code} → the game; gm/meta holds the game's current code). Only the
// Cloud Functions read or write them. Kept apart from index.ts so the functions that change a
// game's code (and their emulator tests) can share it.
import { randomInt } from "node:crypto";
import type { Firestore, Transaction } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import type { GmMeta } from "../../shared/types.ts";

const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no I/O/0/1, easy to read aloud

function newInviteCode(): string {
  return Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("");
}

/** An invite code no other game uses, read inside the transaction that claims it. */
export async function unusedInviteCode(db: Firestore, tx: Transaction): Promise<string> {
  let code = newInviteCode();
  for (let i = 0; (await tx.get(db.doc(`inviteCodes/${code}`))).exists; i++) {
    if (i > 5) throw new HttpsError("internal", "Couldn't create an invite code. Try again.");
    code = newInviteCode();
  }
  return code;
}

/** Swaps the game's invite code for a new one; the old code stops working. Returns the new code. */
export async function replaceInviteCode(db: Firestore, gameId: string, tx: Transaction): Promise<string> {
  const metaRef = db.doc(`games/${gameId}/gm/meta`);
  const old = ((await tx.get(metaRef)).data() as GmMeta | undefined)?.inviteCode;
  const code = await unusedInviteCode(db, tx);
  if (old) tx.delete(db.doc(`inviteCodes/${old}`));
  tx.set(db.doc(`inviteCodes/${code}`), { gameId });
  tx.set(metaRef, { inviteCode: code } satisfies GmMeta);
  return code;
}
