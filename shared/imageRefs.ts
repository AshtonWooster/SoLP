// Finding the uploaded images a game still uses, for the scheduled image cleanup
// (functions/src/sweepImages.ts). Images are stored by download URL in many places (sheets, Pages,
// items, enemies, maps, popups, the game's cover) and copied between games, so the cleanup collects
// every URL anywhere before deleting a file.

/** Uploads younger than this are never deleted: a form may not be saved yet, or a map edit undone. */
export const SWEEP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

const DOWNLOAD_URL = /\/v0\/b\/[^/]+\/o\/([^?#\s"']+)/g;

/** The file paths named by Cloud Storage download URLs in a string. */
export function storagePaths(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(DOWNLOAD_URL)) {
    try {
      out.push(decodeURIComponent(m[1]));
    } catch {
      // Not a real URL; nothing to keep.
    }
  }
  return out;
}

/** Adds every file path referenced anywhere in a document's data to `into`. */
export function collectStoragePaths(value: unknown, into: Set<string>): Set<string> {
  if (typeof value === "string") {
    if (value.includes("/v0/b/")) for (const p of storagePaths(value)) into.add(p);
  } else if (Array.isArray(value)) {
    for (const v of value) collectStoragePaths(v, into);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) collectStoragePaths(v, into);
  }
  return into;
}

export interface StoredFile {
  name: string;
  /** Upload time, ms. */
  created: number;
  size: number;
}

/**
 * A played session's saved log (sessionLogPath in shared/sessions.ts). Kept until its game is
 * deleted: sessions no longer store a link to it (a link would let players read what the GM hid).
 */
export function isSessionLog(name: string): boolean {
  return /^games\/[^/]+\/sessions\/[^/]+\/log\.json$/.test(name);
}

/** Files nothing references that are older than the grace period (session logs are never swept). */
export function unusedFiles(files: StoredFile[], used: Set<string>, now: number, graceMs = SWEEP_GRACE_MS): StoredFile[] {
  return files.filter((f) => !used.has(f.name) && !isSessionLog(f.name) && now - f.created > graceMs);
}

/** Most images one run marks for deletion; the rest wait for a later run. Keeps the saved list well under Firestore's 1 MiB. */
export const MAX_FLAGGED = 5000;

/**
 * Two steps, a week apart: a run logs the unused images it finds, and the next run deletes the
 * ones still unused. Anything put back on a map or sheet in between is kept.
 */
export function sweepPlan(unused: StoredFile[], flaggedBefore: Iterable<string>): { remove: StoredFile[]; flag: StoredFile[] } {
  const before = new Set(flaggedBefore);
  return {
    remove: unused.filter((f) => before.has(f.name)),
    flag: unused.filter((f) => !before.has(f.name)).slice(0, MAX_FLAGGED),
  };
}

/** A full pass (every game read in full) starts this long after the last one finished; only a full pass deletes (hosting #4). */
export const SWEEP_PASS_EVERY_MS = 28 * 24 * 60 * 60 * 1000;

/** What a game's saved paths say: when the game was last read in full (ms). */
export interface GameCheck {
  checkedAt: number;
}

/**
 * Whether a run reads a game in full: always when nothing is saved for it, when its game document or
 * saved table changed since (`changedAt`), and during a full pass when it hasn't been read since the
 * pass began. Otherwise its saved paths stand in, for 3 reads instead of every document.
 */
export function needsFullRead(saved: GameCheck | undefined, changedAt: number, passStartedAt: number | undefined): boolean {
  if (!saved) return true;
  if (changedAt > saved.checkedAt) return true;
  return passStartedAt !== undefined && saved.checkedAt < passStartedAt;
}

/** Whether a run starts a new full pass: none is running, and the last one finished at least `every` ago. */
export function passDue(state: { passStartedAt?: number; lastPassAt?: number }, now: number, every = SWEEP_PASS_EVERY_MS): boolean {
  if (state.passStartedAt !== undefined) return false;
  return state.lastPassAt === undefined || now - state.lastPassAt >= every;
}
