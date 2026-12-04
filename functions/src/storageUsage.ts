// Keeps each game's Storage total (shared/storageQuota.ts) up to date: every upload and delete under
// games/{gameId}/ adjusts it as it happens, and the weekly cleanup sets it from a full count.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gameOfPath, usageByGame } from "../../shared/storageQuota.ts";

/** Adds (or, with a negative size, takes off) one file's bytes from its game's total. */
export async function countFile(db: Firestore, name: string | undefined, bytes: number, now = Date.now()): Promise<void> {
  const gameId = name ? gameOfPath(name) : undefined;
  if (!gameId || !Number.isFinite(bytes) || bytes === 0) return;
  await db.doc(`gameStorage/${gameId}`).set({ bytes: FieldValue.increment(Math.round(bytes)), updatedAt: now }, { merge: true });
}

/** Sets every game's total from a bucket listing (games no longer in the bucket go to zero). */
export async function recountGames(db: Firestore, files: { name: string; size: number }[], now = Date.now()): Promise<number> {
  const usage = usageByGame(files);
  const known = await db.collection("gameStorage").listDocuments();
  for (const ref of known) if (!(ref.id in usage)) usage[ref.id] = 0;
  const ids = Object.keys(usage);
  for (let i = 0; i < ids.length; i += 400) {
    const batch = db.batch();
    for (const id of ids.slice(i, i + 400)) batch.set(db.doc(`gameStorage/${id}`), { bytes: usage[id], updatedAt: now });
    await batch.commit();
  }
  return ids.length;
}
