// How much each game keeps in Cloud Storage, and the cap on it. Open sign-up means anyone can make a
// game and upload to it, so each game gets a fixed allowance: 500 MB is far more than a campaign's
// maps, portraits and handouts need (images are resized before upload), and it bounds what one
// account can store. The running total lives in gameStorage/{gameId}: the Cloud Functions add each
// upload and take off each delete as they happen, and the weekly cleanup counts it again from the
// bucket (functions/src/storageUsage.ts). storage.rules refuses an upload that won't fit.

/** Each game's Storage allowance in bytes. Keep in step with GAME_STORAGE_CAP in storage.rules. */
export const GAME_STORAGE_CAP = 500 * 1024 * 1024;

/** gameStorage/{gameId}: written only by the Cloud Functions; members can read it. */
export interface GameStorage {
  bytes: number;
  updatedAt: number;
}

/** The game a Storage path belongs to (games/{gameId}/…), if any. */
export function gameOfPath(path: string): string | undefined {
  return /^games\/([^/]+)\/.+/.exec(path)?.[1];
}

/** Bytes stored per game, from a bucket listing. */
export function usageByGame(files: { name: string; size: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    const g = gameOfPath(f.name);
    if (g) out[g] = (out[g] ?? 0) + (Number.isFinite(f.size) && f.size > 0 ? f.size : 0);
  }
  return out;
}

/** Whether `adding` more bytes fit in a game already using `used`. A missing or broken total counts as empty. */
export function fitsInGame(used: number | undefined, adding: number): boolean {
  const u = typeof used === "number" && Number.isFinite(used) && used > 0 ? used : 0;
  return u + Math.max(0, adding) <= GAME_STORAGE_CAP;
}

const mb = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;

/** What someone sees when an upload won't fit. */
export function gameFullMessage(used: number): string {
  return `This game's files use ${mb(used)} of its ${mb(GAME_STORAGE_CAP)}. Delete maps, images or PDFs it no longer needs (unused ones are cleared each week), then try again.`;
}
