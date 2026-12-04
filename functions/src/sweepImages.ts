// The scheduled image cleanup: deletes uploaded images that nothing in Firestore uses any more
// (replaced or removed pictures, uploads that were never saved, art of deleted tokens, maps and
// enemies). Image URLs are copied between games, so it collects every URL in every game first,
// and it leaves anything uploaded in the last week alone (shared/imageRefs.ts). Each run logs
// the unused images it finds and deletes the ones the previous run logged that are still unused.
//
// Reading every document of every game each week grows with everything ever saved (hosting #4),
// so each game's image paths are saved after a full read (SWEEP_GAMES). A weekly run reads in full
// only games whose game document or saved table changed, and uses the saved paths for the rest
// (3 reads each). That's enough to log unused images, but something edited outside a session (a
// copied enemy, a character sheet) doesn't change those two documents, so deleting waits for a
// full pass: every game read in full, about once every 4 weeks. A pass that runs out of time
// carries on next week from where it stopped, so a big database no longer hits the 9-minute limit.
// Kept apart from index.ts so tests can run it against the emulators.
import type { Firestore } from "firebase-admin/firestore";
import { recountGames } from "./storageUsage.ts";
import {
  collectStoragePaths,
  needsFullRead,
  passDue,
  SWEEP_PASS_EVERY_MS,
  type StoredFile,
  sweepPlan,
  unusedFiles,
} from "../../shared/imageRefs.ts";

/** Just the part of a Cloud Storage bucket this needs. */
export interface SweepFiles {
  getFiles(query: {
    prefix: string;
  }): Promise<
    [
      {
        name: string;
        metadata: { timeCreated?: string; size?: string | number };
        delete(): Promise<unknown>;
      }[],
      ...unknown[],
    ]
  >;
}

/** Subcollections of a game that never hold image URLs: connection handshakes, hosting, invite code and token notes. */
const SKIP = new Set(["signals", "session", "gm"]);

/** Where a run leaves the images it found unused, for the next run to delete. Only the Cloud Functions read it. */
export const SWEEP_STATE = "system/imageSweep";

export interface SweepState {
  flagged: string[];
  at: number;
  /** A full pass is running (started then, ms); missing between passes. */
  passStartedAt?: number;
  /** When the last full pass finished. */
  lastPassAt?: number;
}

/** Each game's image paths from its last full read. Only the Cloud Functions read it. */
export const SWEEP_GAMES = "system/imageSweep/games";

export interface GameSweepCache {
  paths: string[];
  /** When the game was last read in full (ms). */
  checkedAt: number;
}

/** A game with more image paths than fit comfortably in one document isn't saved: it's read in full every run. */
const MAX_CACHED_CHARS = 800_000;
/** Time a run spends reading games in full before it leaves the rest of a pass for next week (the function stops at 9 minutes). */
export const SWEEP_READ_BUDGET_MS = 6 * 60 * 1000;

export interface SweepResult {
  /** Unused images the previous run logged, deleted now. */
  deleted: string[];
  deletedBytes: number;
  /** Unused images found, deleted by the next full pass if still unused. */
  flagged: string[];
  flaggedBytes: number;
  /** Games read in full this run (the rest used their saved paths). */
  readInFull: number;
  /** Whether this run finished a full pass (only then is anything deleted). */
  fullPass: boolean;
}

/** Every Storage path one game uses, from every document in it (removed library entries excepted). */
export async function gameImagePaths(
  db: Firestore,
  gameId: string,
): Promise<Set<string>> {
  const used = new Set<string>();
  const game = db.collection("games").doc(gameId);
  const snap = await game.get();
  if (snap.exists) collectStoragePaths(snap.data(), used);
  for (const col of await game.listCollections()) {
    if (SKIP.has(col.id)) continue;
    for (const d of (await col.get()).docs) {
      // A map asset taken out of the library keeps a marker; its image counts only where a map still uses it.
      if (col.id === "mapAssets" && d.get("removed") === true) continue;
      collectStoragePaths(d.data(), used);
      // Private messages keep their pictures in each thread's posts.
      if (col.id === "messages")
        for (const p of (await d.ref.collection("posts").get()).docs)
          collectStoragePaths(p.data(), used);
    }
  }
  return used;
}

export interface SweepOptions {
  /** For the upload grace period (tests move it forward). */
  now?: number;
  graceMs?: number;
  /** The clock for passes and saved paths (tests move it forward). Default Date.now. */
  clock?: () => number;
  passEveryMs?: number;
  readBudgetMs?: number;
}

/**
 * Every Storage path referenced by any game: games that changed (or that the running pass hasn't
 * read yet) are read in full and their paths saved; the rest use their saved paths. `complete` says
 * whether every game has been read in full since the pass began.
 */
export async function usedImagePaths(
  db: Firestore,
  passStartedAt: number | undefined,
  opts: SweepOptions = {},
): Promise<{ used: Set<string>; readInFull: number; complete: boolean }> {
  const clock = opts.clock ?? Date.now;
  const deadline = clock() + (opts.readBudgetMs ?? SWEEP_READ_BUDGET_MS);
  const saved = new Map(
    (await db.collection(SWEEP_GAMES).get()).docs.map((d) => [
      d.id,
      d.data() as GameSweepCache,
    ]),
  );
  const games = await db.collection("games").listDocuments();
  const used = new Set<string>();
  let readInFull = 0;
  let complete = passStartedAt !== undefined;
  for (const game of games) {
    const known = saved.get(game.id);
    saved.delete(game.id);
    let changedAt = 0;
    if (known) {
      const [g, t] = await db.getAll(
        game,
        game.collection("table").doc("state"),
      );
      changedAt = Math.max(
        g.updateTime?.toMillis() ?? 0,
        t.updateTime?.toMillis() ?? 0,
      );
    }
    if (
      needsFullRead(known, changedAt, passStartedAt) &&
      (clock() < deadline || !known)
    ) {
      const checkedAt = clock();
      const paths = await gameImagePaths(db, game.id);
      readInFull++;
      const list = [...paths];
      const ref = db.collection(SWEEP_GAMES).doc(game.id);
      if (JSON.stringify(list).length <= MAX_CACHED_CHARS)
        await ref.set({ paths: list, checkedAt } satisfies GameSweepCache);
      else await ref.delete();
      for (const p of paths) used.add(p);
      continue;
    }
    // Out of time for this pass, or unchanged: the saved paths stand in.
    if (passStartedAt !== undefined && known!.checkedAt < passStartedAt)
      complete = false;
    for (const p of known!.paths ?? []) used.add(p);
  }
  // Games deleted since: forget their paths.
  for (const id of saved.keys())
    await db.collection(SWEEP_GAMES).doc(id).delete();
  return { used, readInFull, complete };
}

const bytes = (files: StoredFile[]) => files.reduce((n, f) => n + f.size, 0);

export async function sweepImages(
  db: Firestore,
  files: SweepFiles,
  opts: SweepOptions = {},
): Promise<SweepResult> {
  const clock = opts.clock ?? Date.now;
  const stateRef = db.doc(SWEEP_STATE);
  const state = ((await stateRef.get()).data() as SweepState | undefined) ?? {
    flagged: [],
    at: 0,
  };
  const before = state.flagged ?? [];
  const passStartedAt = passDue(
    state,
    clock(),
    opts.passEveryMs ?? SWEEP_PASS_EVERY_MS,
  )
    ? clock()
    : state.passStartedAt;
  const [list] = await files.getFiles({ prefix: "games/" });
  const { used, readInFull, complete } = await usedImagePaths(
    db,
    passStartedAt,
    opts,
  );
  const stored: StoredFile[] = list.map((f) => ({
    name: f.name,
    created: Date.parse(f.metadata.timeCreated ?? "") || 0,
    size: Number(f.metadata.size ?? 0),
  }));
  const unused = unusedFiles(
    stored,
    used,
    opts.now ?? Date.now(),
    opts.graceMs,
  );
  // Only a finished full pass deletes; other runs just keep the list of unused images up to date.
  const plan = complete
    ? sweepPlan(unused, before)
    : { remove: [], flag: sweepPlan(unused, []).flag };

  const doomed = new Set(plan.remove.map((f) => f.name));
  const deleted: StoredFile[] = [];
  const failed: StoredFile[] = [];
  for (const f of list) {
    if (!doomed.has(f.name)) continue;
    const file = plan.remove.find((r) => r.name === f.name)!;
    await f.delete().then(
      () => deleted.push(file),
      (err) => (
        console.error(`Couldn't delete ${f.name}`, err),
        failed.push(file)
      ),
    );
  }
  // What couldn't be deleted is tried again next run.
  const flagged = [...failed, ...plan.flag];
  const next: SweepState = {
    flagged: flagged.map((f) => f.name),
    at: opts.now ?? Date.now(),
  };
  if (complete) next.lastPassAt = clock();
  else if (passStartedAt !== undefined) next.passStartedAt = passStartedAt;
  else if (state.lastPassAt !== undefined) next.lastPassAt = state.lastPassAt;
  await stateRef.set(next);
  // Each game's Storage total, counted again from what's left (shared/storageQuota.ts).
  const gone = new Set(deleted.map((f) => f.name));
  await recountGames(
    db,
    stored.filter((f) => !gone.has(f.name)),
    opts.now ?? Date.now(),
  );
  return {
    deleted: deleted.map((f) => f.name),
    deletedBytes: bytes(deleted),
    flagged: plan.flag.map((f) => f.name),
    flaggedBytes: bytes(plan.flag),
    readInFull,
    fullPass: complete,
  };
}
