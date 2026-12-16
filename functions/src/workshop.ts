// The Workshop's Cloud Functions (shared/workshop.ts): every write to a listing, comment, rating,
// report or public profile happens here, after the checks, so no client can skip them. Kept apart
// from index.ts so tests can run it against the emulators.
//
// Cost: these run only when someone publishes, adds, rates, comments, reports or moderates; browse
// and listing pages are plain Firestore reads. A package is read from Storage only to add it.
import { isGameGm } from "../../shared/gms.ts";
import { randomUUID } from "node:crypto";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { strFromU8, unzipSync, zipSync } from "fflate";
import { newId } from "../../shared/id.ts";
import { builtInEffectsOn } from "../../shared/effects.ts";
import { listingPreview } from "../../shared/workshopPreview.ts";
import { FILE_REF, MAX_REQUIRES, matchPackage, packageFiles, packageSummary, planImport, swapStrings, upgradePackage, type ClashChoice, type GameAssets, type ImportPlan, type SolpPackage } from "../../shared/packages.ts";
import { cleanLedger, DEDUPE_KINDS, fingerprints, hashBytes, isOriginKey, originsById, type DedupeKind, type Ledger } from "../../shared/dedupe.ts";
import type { Character } from "../../shared/character.ts";
import { partsNeedingApproval, proposeEdits, withProposals } from "../../shared/permissions.ts";
import { GEAR_LISTING_TYPES, gearFromHolder, gearInPackage, gearPackage, gearProblem, putGear, type GearPieceKind } from "../../shared/loadGear.ts";
import { blankCharacter } from "../../shared/ruleset.ts";
import type { GameDoc, SavedMap, TableState } from "../../shared/types.ts";
import { playersCanAddWorkshopCharacters, playersCanCreateEffects, playersCanCreateItems } from "../../shared/types.ts";
import {
  ACCOUNT_STORAGE_CAP,
  afterRating,
  cleanChangelog,
  cleanCommentText,
  cleanDescription,
  badgeFor,
  cleanPublicName,
  soundsLikeStaff,
  type CreatorBadge,
  cleanTags,
  cleanTitle,
  contentLines,
  contentProblems,
  creditLine,
  isAutomated,
  listingFlags,
  MAX_VERSIONS,
  outsideLinks,
  packagePath,
  playerSheetFromWorkshop,
  rankRange,
  rasterType,
  REPORT_REASONS,
  searchWords,
  stripImageMetadata,
  sectionsOf,
  subtypesOf,
  buildsOf,
  takeLimit,
  THUMB_MAX_BYTES,
  thumbPath,
  uploadPath,
  WORKSHOP_MAX_BYTES,
  WORKSHOP_TYPES,
  WORKSHOP_UNZIPPED_MAX,
  cleanCollectionIds,
  forkCreditLine,
  forksAllowed,
  type CollectionEntry,
  type CollectionInput,
  type ForkSource,
  type Limits,
  type LimitKind,
  type Listing,
  type ListingVersion,
  type RequiredListing,
  type PublicProfile,
  type WorkshopComment,
  type WorkshopReport,
  type WorkshopType,
  type AddInput,
  type AddResult,
  type ModerationInput,
  type PublishInput,
} from "../../shared/workshop.ts";
export type { AddInput, AddResult, ModerationInput, PublishInput };

/** Just the part of a Cloud Storage bucket this needs. */
export interface WorkshopFiles {
  name: string;
  file(path: string): {
    save(data: Buffer, opts: { contentType: string; resumable?: boolean; metadata?: Record<string, unknown> }): Promise<unknown>;
    download(): Promise<[Buffer]>;
    exists(): Promise<[boolean]>;
    delete(opts?: { ignoreNotFound?: boolean }): Promise<unknown>;
  };
  deleteFiles(query: { prefix: string }): Promise<unknown>;
  getFiles(query: { prefix: string }): Promise<[{ name: string; metadata: { timeCreated?: string }; delete(): Promise<unknown> }[], ...unknown[]]>;
}

/** Who called: their uid, whether they hold the admin claim (scripts/admin.mjs), and a name to fall back on. */
export interface Caller {
  uid: string;
  admin: boolean;
  name: string;
}

const IMAGE_CACHE_CONTROL = "private, max-age=31536000, immutable";
const str = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");
const validId = (v: unknown) => typeof v === "string" && /^[\w-]{1,64}$/.test(v);

function needId(v: unknown, what = "listing"): string {
  if (!validId(v)) throw new HttpsError("invalid-argument", `No such ${what}.`);
  return v as string;
}

/** Saves a file and gives back a download URL for it, as the Firebase web SDK would make. */
async function saveWithUrl(files: WorkshopFiles, path: string, bytes: Uint8Array, contentType: string): Promise<string> {
  const token = randomUUID();
  await files.file(path).save(Buffer.from(bytes), { contentType, resumable: false, metadata: { cacheControl: IMAGE_CACHE_CONTROL, metadata: { firebaseStorageDownloadTokens: token } } });
  const host = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const base = host ? `http://${host.replace(/^https?:\/\//, "")}` : "https://firebasestorage.googleapis.com";
  return `${base}/v0/b/${files.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}

/** Takes a turn at something rate-limited, or refuses with how long to wait (also used by createGame). */
export async function useLimit(db: Firestore, uid: string, kind: LimitKind, now: number): Promise<void> {
  const ref = db.doc(`workshopLimits/${uid}`);
  await db.runTransaction(async (tx) => {
    const got = takeLimit((await tx.get(ref)).data() as Limits | undefined, kind, now);
    if (!got.ok) throw new HttpsError("resource-exhausted", `You've done that a lot lately. Try again in ${got.minutes} minute${got.minutes === 1 ? "" : "s"}.`);
    tx.set(ref, got.next);
  });
}

// ---- Packages ----

/**
 * Opens an uploaded package for publishing: the zip, its package, and its images with what cameras
 * wrote beside the picture taken out. Refuses anything but PNG, JPEG, GIF and WebP images.
 */
export function readUpload(bytes: Uint8Array): { pkg: SolpPackage; files: Record<string, Uint8Array> } {
  if (bytes.length > WORKSHOP_MAX_BYTES) throw new HttpsError("invalid-argument", `That package is too big to publish (${Math.round(WORKSHOP_MAX_BYTES / 1024 / 1024)} MB at most).`);
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new HttpsError("invalid-argument", "That isn't a .solp package.");
  let total = 0;
  let all: Record<string, Uint8Array>;
  try {
    all = unzipSync(bytes, {
      filter: (f) => {
        total += f.originalSize;
        if (total > WORKSHOP_UNZIPPED_MAX) throw new Error("too big");
        return true;
      },
    });
  } catch (err) {
    throw new HttpsError("invalid-argument", (err as Error).message === "too big" ? "That package is too big once unpacked." : "That package is damaged.");
  }
  if (!all["package.json"]) throw new HttpsError("invalid-argument", "That isn't a .solp package.");
  let pkg: SolpPackage;
  try {
    pkg = upgradePackage(JSON.parse(strFromU8(all["package.json"])));
  } catch (err) {
    throw new HttpsError("invalid-argument", err instanceof Error ? err.message : "That package is damaged.");
  }
  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(all)) {
    if (name === "package.json" || name.endsWith("/")) continue;
    if (!/^files\/[\w.-]+$/.test(name) || !rasterType(data)) {
      throw new HttpsError("invalid-argument", "Only PNG, JPEG, GIF and WebP images can be published (no audio, PDFs, SVG or other files).");
    }
    files[name] = stripImageMetadata(data);
  }
  return { pkg, files };
}

/** The package as it's kept: package.json and its images, zipped again. */
function rezip(pkg: SolpPackage, files: Record<string, Uint8Array>): Uint8Array {
  const json = new TextEncoder().encode(JSON.stringify(pkg));
  return zipSync({ "package.json": [json, { level: 6 }], ...Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { level: 0 }] as [Uint8Array, { level: 0 }]])) });
}

/** A kept package, read back. It was checked when it was published. */
function openKept(bytes: Uint8Array): { pkg: SolpPackage; files: Record<string, Uint8Array> } {
  const all = unzipSync(bytes);
  const pkg = upgradePackage(JSON.parse(strFromU8(all["package.json"])));
  const files = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith("files/")));
  return { pkg, files };
}

/**
 * A Storage download URL's file in this bucket, by its path (`games/g1/assets/x.png`), or undefined
 * for anything else (another bucket, another website, a damaged link).
 */
export function storagePathOf(url: string, bucket: string): string | undefined {
  const m = /^https?:\/\/[^/\s]+\/v0\/b\/([^/\s]+)\/o\/([^?#\s]+)(?:[?#]\S*)?$/.exec(url.trim());
  if (!m || m[1] !== bucket) return undefined;
  try {
    const path = decodeURIComponent(m[2]);
    return path.includes("..") ? undefined : path;
  } catch {
    return undefined;
  }
}

/** The game a Storage path belongs to, when it's a picture that game's members can open (storage.rules). */
export function gameOfImagePath(path: string): string | undefined {
  return /^games\/([\w-]{1,64})\/(assets|users\/[^/]+|party\/[^/]+)\/[^]+$/.exec(path)?.[1];
}

/**
 * Puts the pictures a package still links to in this bucket inside it, read here instead of in the
 * browser (which the bucket's CORS doesn't allow: that was "N images couldn't be read"). Only
 * pictures from games the publisher is in; anything else stays a link, which contentProblems refuses.
 * Reads from the same bucket the function runs beside, so it adds no download cost.
 */
export async function packLinkedImages(
  db: Firestore,
  files: WorkshopFiles,
  uid: string,
  pkg: SolpPackage,
  images: Record<string, Uint8Array>,
): Promise<{ pkg: SolpPackage; files: Record<string, Uint8Array> }> {
  const links = packageFiles(pkg);
  if (!links.length) return { pkg, files: images };
  const member = new Map<string, boolean>();
  const inGame = async (gameId: string) => {
    if (!member.has(gameId)) member.set(gameId, !!((await db.doc(`games/${gameId}`).get()).data() as GameDoc | undefined)?.memberIds?.includes(uid));
    return member.get(gameId)!;
  };
  let total = Object.values(images).reduce((sum, b) => sum + b.length, 0);
  const out = { ...images };
  const to: Record<string, string> = {};
  const byPath = new Map<string, string>();
  let n = 0;
  for (const url of links) {
    const path = storagePathOf(url, files.name);
    const gameId = path ? gameOfImagePath(path) : undefined;
    if (!path || !gameId || !(await inGame(gameId))) continue;
    const already = byPath.get(path);
    if (already) {
      to[url] = already;
      continue;
    }
    const file = files.file(path);
    if (!(await file.exists())[0]) continue;
    const bytes = new Uint8Array((await file.download())[0]);
    const type = rasterType(bytes);
    if (!type) continue;
    total += bytes.length;
    if (total > WORKSHOP_UNZIPPED_MAX) throw new HttpsError("invalid-argument", `Its images come to more than ${Math.round(WORKSHOP_UNZIPPED_MAX / 1024 / 1024)} MB. Leave some maps or images out.`);
    let name: string;
    do name = `files/linked-${++n}.${type.split("/")[1].replace("jpeg", "jpg")}`;
    while (out[name]);
    out[name] = stripImageMetadata(bytes);
    to[url] = FILE_REF + name;
    byPath.set(path, FILE_REF + name);
  }
  return { pkg: { ...pkg, contents: swapStrings(pkg.contents, to) }, files: out };
}

/**
 * A thumbnail when the browser couldn't make one: the package's first picture that's small enough,
 * a map's background first. Undefined when none is (the card then draws its preview).
 */
export function fallbackThumb(pkg: SolpPackage, images: Record<string, Uint8Array>): { bytes: Uint8Array; type: string } | undefined {
  const backgrounds = Object.values(pkg.contents.maps ?? {}).map((m) => m?.background ?? "");
  const used = (JSON.stringify(pkg.contents).match(new RegExp(`${FILE_REF}files/[\\w.-]+`, "g")) ?? []).map((r) => r.slice(FILE_REF.length));
  const order = [...new Set([...backgrounds.filter((b) => b.startsWith(FILE_REF)).map((b) => b.slice(FILE_REF.length)), ...used])];
  for (const name of order) {
    const bytes = images[name];
    const type = bytes && rasterType(bytes);
    if (type && bytes.length <= THUMB_MAX_BYTES) return { bytes, type };
  }
  return undefined;
}

// ---- Publishing ----

/**
 * What a package uses from other Workshop listings, through the publisher's game's origin record:
 * things from a listing they chose to require are left out (`external`, added from that listing
 * instead) when they're unchanged since it was added; the rest keep their first creator's origin key.
 * Also gives what the publisher's own game should record: its own things now come with this listing.
 */
export function linkPackage(
  pkg: SolpPackage,
  images: Record<string, Uint8Array>,
  ledger: Ledger,
  requested: Set<string>,
  listingId: string,
): { pkg: SolpPackage; images: Record<string, Uint8Array>; used: string[]; record: Ledger } {
  const byId = originsById(ledger);
  // As the origin record has them (shared/packages.ts matchPackage): pointers by origin.
  const originFor = (id: string) => byId.get(id)?.key ?? (isOriginKey(id) ? id : undefined);
  const hashes = fingerprints(pkg.contents as Record<string, Record<string, unknown>>, fileKeys(images), originFor);
  const contents = structuredClone(pkg.contents);
  const origins: Record<string, string> = {};
  const external: Record<string, string> = {};
  const used = new Set<string>();
  const record: Ledger = {};
  for (const k of DEDUPE_KINDS) {
    for (const id of Object.keys(contents[k] ?? {})) {
      if (k === "library" && contents.library?.[id]?.kind === "folder") continue;
      const from = byId.get(id);
      const hash = hashes.get(id);
      const listing = from?.entry.listing;
      if (from && listing && listing !== listingId && requested.has(listing) && hash && from.entry.hash === hash) {
        external[id] = from.key;
        used.add(listing);
        delete (contents[k] as Record<string, unknown>)[id];
        if (k === "library") delete contents.libraryGm?.[id];
      } else if (from && from.key !== id) {
        origins[id] = from.key;
      } else if (isOriginKey(id) && hash && (!from || !from.entry.listing)) {
        // Made in this game: from now on it's this listing's, for listings that use it to require.
        record[id] = { id, hash, listing: listingId };
      }
    }
  }
  const out: SolpPackage = { ...pkg, contents };
  delete out.origins;
  delete out.requires;
  delete out.external;
  if (Object.keys(origins).length) out.origins = origins;
  if (used.size) {
    out.requires = [...used];
    out.external = external;
  }
  // Pictures only what's left uses.
  const refs = new Set(JSON.stringify(contents).match(new RegExp(`${FILE_REF}files/[\\w.-]+`, "g")) ?? []);
  const kept = Object.fromEntries(Object.entries(images).filter(([name]) => refs.has(FILE_REF + name)));
  return { pkg: out, images: kept, used: [...used], record };
}


/**
 * Publishes a package from the creator's upload: a new listing, or a new version of theirs. It goes
 * public at once for a trusted publisher (or an admin); otherwise it waits for an admin.
 */
export async function publishListing(db: Firestore, files: WorkshopFiles, caller: Caller, data: PublishInput, now = Date.now()): Promise<{ listingId: string; n: number; state: ListingVersion["state"] }> {
  if (data?.agree !== true) throw new HttpsError("failed-precondition", "Confirm the content rules and the license first.");
  const uploadId = needId(data.uploadId, "upload");
  const type = WORKSHOP_TYPES.some((t) => t.key === data.type) ? data.type : undefined;
  if (!type) throw new HttpsError("invalid-argument", "Pick what kind of listing this is.");
  const title = cleanTitle(data.title);
  if (!title) throw new HttpsError("invalid-argument", "Give it a title.");
  const profileRef = db.doc(`publicProfiles/${caller.uid}`);
  const profile = (await profileRef.get()).data() as PublicProfile | undefined;
  const name = cleanPublicName(data.publicName) || profile?.name || "";
  if (!name) throw new HttpsError("invalid-argument", "Pick a public name (not your email). It shows on everything you publish.");
  if (!caller.admin && soundsLikeStaff(name)) throw new HttpsError("invalid-argument", "That name sounds like SoLP's own staff. Pick another one.");
  const listingRef = data.listingId ? db.doc(`workshop/${needId(data.listingId)}`) : db.collection("workshop").doc();
  const existing = data.listingId ? ((await listingRef.get()).data() as Listing | undefined) : undefined;
  if (data.listingId && (!existing || existing.creatorUid !== caller.uid)) throw new HttpsError("permission-denied", "Only its creator can publish a new version.");

  // A fork: a new listing made from someone else's, which says so and credits them.
  let forkOf: ForkSource | undefined;
  if (data.forkOf && !existing) {
    const sourceId = needId(data.forkOf);
    const source = (await db.doc(`workshop/${sourceId}`).get()).data() as Listing | undefined;
    if (!source?.visible) throw new HttpsError("not-found", "The listing you forked isn't available any more.");
    if (!forksAllowed(source)) throw new HttpsError("permission-denied", "Its creator doesn't allow forks of that listing.");
    if (source.creatorUid === caller.uid) throw new HttpsError("failed-precondition", "That's your own listing: publish a new version of it instead.");
    forkOf = { listingId: sourceId, title: source.title, creatorName: source.creatorName };
  }

  const upload = files.file(uploadPath(caller.uid, uploadId, "package"));
  const thumbUpload = files.file(uploadPath(caller.uid, uploadId, "thumb"));
  const cleanUp = () => Promise.all([upload.delete({ ignoreNotFound: true }), thumbUpload.delete({ ignoreNotFound: true })]).catch(() => {});
  try {
    await useLimit(db, caller.uid, "publish", now);
    if (!(await upload.exists())[0]) throw new HttpsError("not-found", "The package didn't upload. Try again.");
    const opened = readUpload(new Uint8Array((await upload.download())[0]));
    const packed = await packLinkedImages(db, files, caller.uid, opened.pkg, opened.files);
    // What it uses from other listings: required ones are left out, the rest keep where they came from.
    const fromGame = validId(data.gameId) ? ((await db.doc(`games/${data.gameId}`).get()).data() as GameDoc | undefined) : undefined;
    const gmOf = fromGame && isGameGm(fromGame, caller.uid) ? (data.gameId as string) : undefined;
    const ledger = gmOf ? cleanLedger((await db.doc(`games/${gmOf}/gm/workshop`).get()).data()?.origins) : {};
    const requested = new Set((Array.isArray(data.requires) ? data.requires : []).filter(validId).filter((id) => id !== listingRef.id).slice(0, MAX_REQUIRES));
    const linked = linkPackage(packed.pkg, packed.files, ledger, requested, listingRef.id);
    const requires: RequiredListing[] = [];
    for (const id of linked.used) {
      const l = (await db.doc(`workshop/${id}`).get()).data() as Listing | undefined;
      if (!l?.visible) throw new HttpsError("failed-precondition", "A listing you chose to require isn't available any more. Untick it and publish again.");
      requires.push({ listingId: id, title: l.title, creatorName: l.creatorName });
    }
    const { pkg, images } = linked;
    const problems = contentProblems(pkg, type);
    if (problems.length) throw new HttpsError("invalid-argument", problems.join(" "));
    // A player character: only the player's own, from a game they're in.
    if (pkg.contents.characters) {
      const [charId] = Object.keys(pkg.contents.characters);
      const gameId = needId(data.gameId, "game");
      const game = (await db.doc(`games/${gameId}`).get()).data() as GameDoc | undefined;
      if (!game?.memberIds.includes(caller.uid) || charId !== caller.uid || !(await db.doc(`games/${gameId}/characters/${caller.uid}`).get()).exists) {
        throw new HttpsError("permission-denied", "You can publish only your own character.");
      }
    }
    let thumb: { bytes: Uint8Array; type: string } | undefined;
    if (data.thumb && (await thumbUpload.exists())[0]) {
      const bytes = new Uint8Array((await thumbUpload.download())[0]);
      const t = rasterType(bytes);
      if (!t || bytes.length > THUMB_MAX_BYTES) throw new HttpsError("invalid-argument", "The thumbnail must be a small PNG, JPEG, GIF or WebP image.");
      thumb = { bytes: stripImageMetadata(bytes), type: t };
    }
    thumb ??= fallbackThumb(pkg, images);
    const kept: SolpPackage = { ...pkg, name: title, credit: forkOf ? forkCreditLine(name, forkOf) : creditLine(name) };
    const zip = rezip(kept, images);
    if (zip.length > WORKSHOP_MAX_BYTES) throw new HttpsError("invalid-argument", `That package is too big to publish (${Math.round(WORKSHOP_MAX_BYTES / 1024 / 1024)} MB at most). Leave some maps or images out.`);
    const size = zip.length + (thumb?.bytes.length ?? 0);
    if ((profile?.bytes ?? 0) + size > ACCOUNT_STORAGE_CAP) throw new HttpsError("resource-exhausted", "You've used all the Workshop space an account gets (500 MB). Delete an old listing first.");

    const n = (existing?.latest ?? 0) + 1;
    const trusted = profile?.trusted === true || caller.admin;
    await files.file(packagePath(listingRef.id, n)).save(Buffer.from(zip), { contentType: "application/zip", resumable: false });
    const thumbUrl = thumb ? await saveWithUrl(files, thumbPath(listingRef.id, n), thumb.bytes, thumb.type) : undefined;
    const version: ListingVersion = {
      n,
      at: now,
      changelog: cleanChangelog(data.changelog),
      summary: "",
      size,
      state: trusted ? "public" : "pending",
      contents: contentLines(kept),
      ...rankRange(kept),
      automated: isAutomated(kept),
      ...(thumbUrl ? { thumb: thumbUrl } : {}),
    };
    version.summary = packageSummary(kept);
    const preview = listingPreview(kept, type);
    if (preview) version.preview = preview;
    const subtypes = subtypesOf(kept, type);
    if (subtypes.length) version.subtypes = subtypes;
    const builds = buildsOf(kept);
    if (builds.length) version.builds = builds;
    if (requires.length) version.requires = requires;
    const sections = sectionsOf(kept, type, data.sections);
    if (sections.length) version.sections = sections;

    const freed = await db.runTransaction(async (tx) => {
      const cur = (await tx.get(listingRef)).data() as Listing | undefined;
      const sourceThere = forkOf ? (await tx.get(db.doc(`workshop/${forkOf.listingId}`))).exists : false;
      const tags = cleanTags(data.tags);
      const base: Listing = cur ?? {
        title,
        description: "",
        tags: [],
        type,
        creatorUid: caller.uid,
        creatorName: name,
        hidden: false,
        unlisted: false,
        commentsOff: false,
        visible: false,
        listed: false,
        pending: false,
        version: 0,
        latest: 0,
        versions: [],
        contents: [],
        summary: "",
        automated: false,
        words: [],
        adds: 0,
        ratingSum: 0,
        ratingCount: 0,
        ratingAvg: 0,
        comments: 0,
        createdAt: now,
        updatedAt: now,
      };
      // Title, description and tags change with a version, so they go through the same approval.
      let next: Listing = { ...base, latest: n, versions: [...base.versions, version].slice(-MAX_VERSIONS), unlisted: data.unlisted === true, updatedAt: now };
      const words = { title, description: cleanDescription(data.description), tags, type, creatorName: name, words: searchWords(title, [...tags, ...builds.map((b) => b.tag)]) };
      if (version.state === "public") next = withPublicVersion({ ...next, ...words }, version);
      else next = { ...next, ...(base.version ? {} : words), pendingMeta: words };
      next = { ...next, pending: next.versions.some((v) => v.state === "pending"), ...listingFlags(next) };
      // Only the public version's package and the newest pending one are kept; the history stays.
      const keep = new Set([next.version, ...next.versions.filter((v) => v.state === "pending").map((v) => v.n).slice(-1)]);
      const drop = next.versions.filter((v) => !keep.has(v.n) && v.size > 0);
      const freed = drop.reduce((sum, v) => sum + v.size, 0);
      // A version whose package is gone keeps no preview either, so old versions don't fill the document.
      next = { ...next, versions: next.versions.map((v) => (drop.includes(v) ? { ...withoutPreview(v), size: 0 } : keep.has(v.n) ? v : withoutPreview(v))) };
      const badge = badgeFor({ admin: caller.admin, trusted: profile?.trusted });
      if (badge) next = { ...next, creatorBadge: badge };
      else delete next.creatorBadge;
      if (forkOf) {
        next = { ...next, forkOf };
        if (sourceThere) tx.update(db.doc(`workshop/${forkOf.listingId}`), { forks: FieldValue.increment(1) });
      }
      tx.set(listingRef, next);
      tx.set(profileRef, { name, trusted: profile?.trusted === true, admin: caller.admin, adds: profile?.adds ?? 0, bytes: Math.max(0, (profile?.bytes ?? 0) + size - freed), updatedAt: now } satisfies PublicProfile);
      return drop.map((v) => ({ n: v.n, thumb: v.thumb !== next.thumb && !!v.thumb }));
    });
    await Promise.all(
      freed.flatMap((v) => [
        files.file(packagePath(listingRef.id, v.n)).delete({ ignoreNotFound: true }).catch(() => {}),
        v.thumb ? files.file(thumbPath(listingRef.id, v.n)).delete({ ignoreNotFound: true }).catch(() => {}) : Promise.resolve(),
      ]),
    );
    // The publisher's own things now come with this listing, so what they publish next can require it.
    if (gmOf && Object.keys(linked.record).length) await db.doc(`games/${gmOf}/gm/workshop`).set({ origins: linked.record }, { merge: true });
    return { listingId: listingRef.id, n, state: version.state };
  } finally {
    await cleanUp();
  }
}

/** The listing with `v` as the version people see and add. */
function withPublicVersion(l: Listing, v: ListingVersion): Listing {
  const { pendingMeta, ...rest } = l;
  const out: Listing = { ...rest, ...(pendingMeta ?? {}), version: v.n, contents: v.contents, summary: v.summary, automated: v.automated, updatedAt: v.at };
  if (v.rankMin !== undefined) {
    out.rankMin = v.rankMin;
    out.rankMax = v.rankMax;
  } else {
    delete out.rankMin;
    delete out.rankMax;
  }
  if (v.thumb) out.thumb = v.thumb;
  if (v.preview) out.preview = v.preview;
  else delete out.preview;
  if (v.collection) out.collection = v.collection;
  if (v.subtypes?.length) out.subtypes = v.subtypes;
  else delete out.subtypes;
  if (v.builds?.length) out.builds = v.builds;
  else delete out.builds;
  if (v.sections?.length) out.sections = v.sections;
  else delete out.sections;
  return out;
}

function withoutPreview(v: ListingVersion): ListingVersion {
  const { preview: _preview, ...rest } = v;
  return rest;
}

// ---- Collections ----

/**
 * Publish a collection, or a new version of one: a bundle of other listings ("a full campaign
 * start"), with no package of its own. Each listing it holds keeps its own creator's credit, and
 * people add them one by one, or all at once from the collection's page. It goes through approval
 * like any version.
 */
export async function publishCollection(db: Firestore, caller: Caller, data: CollectionInput, now = Date.now()): Promise<{ listingId: string; n: number; state: ListingVersion["state"] }> {
  if (data?.agree !== true) throw new HttpsError("failed-precondition", "Confirm the content rules and the license first.");
  const title = cleanTitle(data.title);
  if (!title) throw new HttpsError("invalid-argument", "Give it a title.");
  const ids = cleanCollectionIds(data.entries);
  if (!ids.length) throw new HttpsError("invalid-argument", "Put at least one listing in the collection.");
  const profileRef = db.doc(`publicProfiles/${caller.uid}`);
  const profile = (await profileRef.get()).data() as PublicProfile | undefined;
  const name = cleanPublicName(data.publicName) || profile?.name || "";
  if (!name) throw new HttpsError("invalid-argument", "Pick a public name (not your email). It shows on everything you publish.");
  if (!caller.admin && soundsLikeStaff(name)) throw new HttpsError("invalid-argument", "That name sounds like SoLP's own staff. Pick another one.");
  const listingRef = data.listingId ? db.doc(`workshop/${needId(data.listingId)}`) : db.collection("workshop").doc();
  if (data.listingId) {
    const cur = (await listingRef.get()).data() as Listing | undefined;
    if (!cur || cur.creatorUid !== caller.uid || cur.type !== "collection") throw new HttpsError("permission-denied", "Only its creator can change this collection.");
  }
  const found = await Promise.all(ids.map(async (id) => [id, (await db.doc(`workshop/${id}`).get()).data() as Listing | undefined] as const));
  const entries: CollectionEntry[] = [];
  for (const [id, l] of found) {
    if (!l?.visible) throw new HttpsError("not-found", "One of those listings isn't available any more. Take it out and try again.");
    if (l.type === "collection") throw new HttpsError("invalid-argument", "A collection can't hold another collection.");
    entries.push({ listingId: id, title: l.title, creatorName: l.creatorName, type: l.type });
  }
  await useLimit(db, caller.uid, "publish", now);
  const trusted = profile?.trusted === true || caller.admin;
  return db.runTransaction(async (tx) => {
    const cur = (await tx.get(listingRef)).data() as Listing | undefined;
    const n = (cur?.latest ?? 0) + 1;
    const tags = cleanTags(data.tags);
    const version: ListingVersion = {
      n,
      at: now,
      changelog: cleanChangelog(data.changelog),
      summary: `${entries.length} listing${entries.length === 1 ? "" : "s"}`,
      size: 0,
      state: trusted ? "public" : "pending",
      contents: [],
      automated: false,
      collection: entries,
    };
    const base: Listing = cur ?? {
      title,
      description: "",
      tags: [],
      type: "collection",
      creatorUid: caller.uid,
      creatorName: name,
      hidden: false,
      unlisted: false,
      commentsOff: false,
      visible: false,
      listed: false,
      pending: false,
      version: 0,
      latest: 0,
      versions: [],
      contents: [],
      summary: "",
      automated: false,
      words: [],
      adds: 0,
      ratingSum: 0,
      ratingCount: 0,
      ratingAvg: 0,
      comments: 0,
      createdAt: now,
      updatedAt: now,
    };
    let next: Listing = { ...base, latest: n, versions: [...base.versions, version].slice(-MAX_VERSIONS), unlisted: data.unlisted === true, updatedAt: now };
    const words = { title, description: cleanDescription(data.description), tags, type: "collection" as const, creatorName: name, words: searchWords(title, tags) };
    if (version.state === "public") next = withPublicVersion({ ...next, ...words }, version);
    else next = { ...next, ...(base.version ? {} : words), pendingMeta: words };
    next = { ...next, pending: next.versions.some((v) => v.state === "pending"), ...listingFlags(next) };
    const badge = badgeFor({ admin: caller.admin, trusted: profile?.trusted });
    if (badge) next = { ...next, creatorBadge: badge };
    else delete next.creatorBadge;
    tx.set(listingRef, next);
    tx.set(profileRef, { name, trusted: profile?.trusted === true, admin: caller.admin, adds: profile?.adds ?? 0, bytes: profile?.bytes ?? 0, updatedAt: now } satisfies PublicProfile);
    return { listingId: listingRef.id, n, state: version.state };
  });
}

// ---- Adding to a game ----



const COLLECTION = { npcs: "enemies", items: "items", equipment: "equipment", effects: "effects", vfx: "vfx", library: "library", libraryGm: "libraryGm" } as const;

/** The game's libraries and table, to find clashes in (what Export and import reads in the browser). */
async function gameAssets(db: Firestore, gameId: string, only?: (keyof typeof COLLECTION)[]): Promise<GameAssets> {
  const col = async (name: string) => Object.fromEntries((await db.collection(`games/${gameId}/${name}`).get()).docs.map((d) => [d.id, d.data()]));
  const out: Record<string, unknown> = {};
  for (const [kind, name] of Object.entries(COLLECTION)) if (!only || only.includes(kind as keyof typeof COLLECTION)) out[kind] = await col(name);
  if (!only) {
    const table = (await db.doc(`games/${gameId}/table/state`).get()).data() as TableState | undefined;
    const maps: Record<string, SavedMap> = { ...(table?.maps ?? {}) };
    if (table?.map) maps[table.map.id ?? "main"] = { ...table.map, id: table.map.id ?? "main", tokens: {}, positions: {} };
    out.maps = maps;
    out.scenes = Object.fromEntries((table?.scenes ?? []).map((s) => [s.id, s]));
    out.playlists = Object.fromEntries((table?.sound?.playlists ?? []).map((p) => [p.id, p]));
  }
  return out as GameAssets;
}

/** A listing's package, opened for adding: what a player can't bring is already left out. */
interface Opened {
  listingId: string;
  listing: Listing;
  version: number;
  pkg: SolpPackage;
  images: Record<string, Uint8Array>;
}

/** Everything adding one listing (and those it requires) to a game shares; assets and ledger follow each add. */
interface AddCtx {
  db: Firestore;
  files: WorkshopFiles;
  caller: Caller;
  gameId: string;
  game: GameDoc;
  isGm: boolean;
  assets: GameAssets;
  ledger: Ledger;
  now: number;
  /** Listings already in the game (games/{id}/gm/workshop `added`). */
  added: Record<string, unknown>;
}

/** A listing the caller may add, opened. A GM may try out their own listing before it's approved. */
async function openListing(ctx: Pick<AddCtx, "db" | "files" | "caller" | "isGm">, listingId: string, gear = false): Promise<Opened> {
  const listing = (await ctx.db.doc(`workshop/${listingId}`).get()).data() as Listing | undefined;
  const mine = !!listing && ctx.isGm && (listing.creatorUid === ctx.caller.uid || ctx.caller.admin);
  if (!listing || (!listing.visible && !mine)) throw new HttpsError("not-found", "That listing isn't available.");
  if (listing.type === "collection") throw new HttpsError("invalid-argument", "A collection has no package of its own: add the listings in it.");
  const version = listing.version || (mine ? listing.latest : 0);
  if (!version) throw new HttpsError("failed-precondition", "That listing hasn't been approved yet.");
  const pkgFile = ctx.files.file(packagePath(listingId, version));
  if (!(await pkgFile.exists())[0]) throw new HttpsError("not-found", "That version's package is gone.");
  const { pkg, files: images } = openKept(new Uint8Array((await pkgFile.download())[0]));
  // A player brings only their character and what it uses from the item and effect libraries.
  // Loading gear keeps everything for now: the picked piece is cut out of it before anything is written.
  if (!ctx.isGm && !gear) pkg.contents = { characters: pkg.contents.characters, effects: pkg.contents.effects, items: pkg.contents.items };
  return { listingId, listing, version, pkg, images };
}

/** A package file reference's stable key: the hash of its bytes, so the same picture matches between versions. */
const fileKeys = (images: Record<string, Uint8Array>) => {
  const keys = new Map(Object.entries(images).map(([name, bytes]) => [FILE_REF + name, `file#${hashBytes(bytes)}`]));
  return (s: string) => keys.get(s);
};

/** The listings a package requires that need adding for what it points at: ones not in the game yet, or all when something's gone. */
function neededListings(ctx: AddCtx, pkg: SolpPackage): string[] {
  const missing = Object.values(pkg.external ?? {}).filter((origin) => {
    const e = ctx.ledger[origin];
    return !e || !DEDUPE_KINDS.some((k) => ctx.assets[k]?.[e.id] !== undefined);
  });
  if (!missing.length) return [];
  const requires = pkg.requires ?? [];
  const notAdded = requires.filter((id) => !ctx.added[id]);
  return notAdded.length ? notAdded : requires;
}

/** The required listings to add first (and theirs), deepest first, each once. */
async function requiredChain(ctx: AddCtx, pkg: SolpPackage, seen: Set<string>, depth = 0): Promise<Opened[]> {
  const out: Opened[] = [];
  for (const id of neededListings(ctx, pkg)) {
    if (seen.has(id) || !validId(id)) continue;
    seen.add(id);
    let opened: Opened;
    try {
      opened = await openListing(ctx, id);
    } catch {
      throw new HttpsError("failed-precondition", "This needs another Workshop listing that isn't available any more, so it can't be added.");
    }
    if (depth < 2) out.push(...(await requiredChain(ctx, opened.pkg, seen, depth + 1)));
    out.push(opened);
  }
  return out;
}

/**
 * Adds one opened listing: reuses what the game has already, uploads only the pictures of what's
 * written, records where everything came from, and counts the add.
 */
async function addOpened(
  ctx: AddCtx,
  o: Opened,
  choices: Record<string, ClashChoice>,
  sheet?: { ref: FirebaseFirestore.DocumentReference; forUid: string; saved?: Character; gear?: GearPieceKind },
): Promise<{ counts: ImportPlan["counts"]; loaded?: string }> {
  const { db, files, gameId, game, isGm, caller, now } = ctx;
  const file = fileKeys(o.images);
  const match = matchPackage(o.pkg, ctx.assets, { ledger: ctx.ledger, listing: o.listingId, file });
  const chosen = (id: string, suggest: ClashChoice) => (isGm ? (choices[id] ?? suggest) : "skip");
  // Pictures only for what's written: reused and skipped things keep the game's own.
  const leftOut = new Set([...match.reused.map((r) => r.id), ...match.clashes.filter((c) => chosen(c.id, c.suggest) === "skip").map((c) => c.id)]);
  const kept = Object.fromEntries(
    Object.entries(o.pkg.contents).map(([k, all]) => [k, Object.fromEntries(Object.entries((all ?? {}) as Record<string, unknown>).filter(([id]) => !leftOut.has(id)))]),
  );
  const used = new Set(JSON.stringify(kept).match(new RegExp(`${FILE_REF}files/[\\w.-]+`, "g")) ?? []);
  const to: Record<string, string> = {};
  for (const [name, bytes] of Object.entries(o.images)) {
    const r = FILE_REF + name;
    if (!used.has(r)) {
      to[r] = "";
      continue;
    }
    const type = rasterType(bytes)!;
    const ext = type.split("/")[1].replace("jpeg", "jpg");
    // Images land in the game: a player's with their own pictures, the rest with the GM's assets.
    const folder = isGm ? `games/${gameId}/assets/imports` : `games/${gameId}/users/${sheet?.forUid ?? caller.uid}/workshop`;
    to[r] = await saveWithUrl(files, `${folder}/${newId()}.${ext}`, bytes, type);
  }
  const refs = JSON.stringify(o.pkg.contents).match(new RegExp(`${FILE_REF}files/[\\w.-]+`, "g")) ?? [];
  for (const r of refs) to[r] ??= "";
  // Pictures linked from other websites (in listings published before those were refused) are left out.
  for (const l of outsideLinks(o.pkg.contents)) to[l] = "";
  const swapped = { ...o.pkg, contents: swapStrings(o.pkg.contents, to) };
  const allChoices = Object.fromEntries(match.clashes.map((c) => [c.id, chosen(c.id, c.suggest)]));
  const plan = planImport(swapped, ctx.assets, allChoices, { newId, now, by: caller.uid, builtIns: builtInEffectsOn(game), ledger: ctx.ledger, listing: o.listingId, match });

  let batch = db.batch();
  let n = 0;
  const put = async (path: string, doc: Record<string, unknown>) => {
    batch.set(db.doc(path), doc);
    if (++n % 400 === 0) {
      await batch.commit();
      batch = db.batch();
    }
  };
  for (const w of plan.writes) {
    if (!isGm && w.kind !== "items" && w.kind !== "effects") continue;
    let doc = w.doc;
    // A player's additions are theirs, and wait for the GM's approval unless the game lets players make them.
    if (!isGm && w.kind === "items") doc = { ...doc, createdBy: caller.uid, ...(playersCanCreateItems(game) ? {} : { pending: true }) };
    if (!isGm && w.kind === "effects") doc = { ...doc, createdBy: caller.uid, approved: playersCanCreateEffects(game) };
    await put(`games/${gameId}/${COLLECTION[w.kind]}/${w.id}`, doc);
    ((ctx.assets as Record<string, Record<string, unknown>>)[w.kind] ??= {})[w.id] = doc;
  }
  let loaded: string | undefined;
  if (sheet?.gear && sheet.saved && plan.characters[0]) {
    // One piece of gear onto the sheet as it is: the GM's goes on directly, a player's through the game's approvals.
    const g = gearFromHolder(plan.characters[0].doc, sheet.gear);
    if (!g) throw new HttpsError("not-found", "That piece isn't in this listing.");
    const view = structuredClone(isGm ? sheet.saved : withProposals(sheet.saved));
    loaded = putGear(view, g);
    const doc = isGm ? view : proposeEdits(view, sheet.saved, partsNeedingApproval(game));
    await put(sheet.ref.path, { ...doc, updatedAt: now } as unknown as Record<string, unknown>);
  } else if (sheet && plan.characters[0]) {
    const s: Character = { ...plan.characters[0].doc, ownerId: sheet.forUid };
    // The GM gives a character as it is; a player's own goes through the game's approvals like any edit.
    const doc = isGm ? s : playerSheetFromWorkshop(s, sheet.saved ?? blankCharacter(sheet.forUid, s.name), partsNeedingApproval(game));
    await put(sheet.ref.path, doc as unknown as Record<string, unknown>);
  }
  await batch.commit();
  const t = plan.table;
  if (isGm && (t.maps?.length || t.scenes?.length || t.playlists?.length)) {
    await db.collection(`games/${gameId}/inbox`).doc(newId()).set({ parts: t, from: o.listing.title.slice(0, 80), createdAt: now });
  }
  // One add per game counts towards the listing's and the creator's totals.
  const addRef = db.doc(`workshop/${o.listingId}/adds/${gameId}`);
  await db.runTransaction(async (tx) => {
    const first = !(await tx.get(addRef)).exists;
    tx.set(addRef, { at: now, version: o.version });
    if (first) {
      tx.update(db.doc(`workshop/${o.listingId}`), { adds: FieldValue.increment(1) });
      tx.set(db.doc(`publicProfiles/${o.listing.creatorUid}`), { adds: FieldValue.increment(1) }, { merge: true });
    }
  });
  // Where everything came from, for what's actually in the game now.
  const origins = Object.fromEntries(Object.entries(plan.origins).filter(([, e]) => DEDUPE_KINDS.some((k) => ctx.assets[k]?.[e.id] !== undefined)));
  Object.assign(ctx.ledger, origins);
  const added = { version: o.version, title: o.listing.title, at: now };
  ctx.added[o.listingId] = added;
  // Which version this game has, for "update available" on the listing.
  await db.doc(`games/${gameId}/gm/workshop`).set({ added: { [o.listingId]: added }, ...(Object.keys(origins).length ? { origins } : {}) }, { merge: true });
  return { counts: plan.counts, ...(loaded ? { loaded } : {}) };
}

/**
 * Adds a listing to a game: the GM adds anything (a character goes to the player they pick); a
 * player adds a character as their own sheet, if the game allows it. Everything is a copy: a later
 * version, or the listing being deleted, never changes it. What the game has already is reused, and
 * listings it requires are added first.
 */
export async function addToGame(db: Firestore, files: WorkshopFiles, caller: Caller, data: AddInput, now = Date.now()): Promise<AddResult> {
  const listingId = needId(data?.listingId);
  const gameId = needId(data?.gameId, "game");
  const game = (await db.doc(`games/${gameId}`).get()).data() as GameDoc | undefined;
  const isGm = isGameGm(game, caller.uid);
  const listing = (await db.doc(`workshop/${listingId}`).get()).data() as Listing | undefined;
  const mine = !!listing && isGm && (listing.creatorUid === caller.uid || caller.admin);
  if (!listing || (!listing.visible && !mine)) throw new HttpsError("not-found", "That listing isn't available.");
  if (listing.type === "collection") throw new HttpsError("invalid-argument", "A collection has no package of its own: add the listings in it.");
  if (!(listing.version || (mine ? listing.latest : 0))) throw new HttpsError("failed-precondition", "That listing hasn't been approved yet.");
  if (!game) throw new HttpsError("not-found", "No such game.");
  if (typeof data.gear === "string" && data.gear) return loadGear(db, files, caller, data, { listingId, gameId, game, isGm, now });
  const character = listing.type === "character";
  const forUid = character ? (isGm ? str(data.forUid, 128) : caller.uid) : "";
  if (!isGm) {
    if (!character || !game.memberIds.includes(caller.uid)) throw new HttpsError("permission-denied", "Only the GM can add things to this game.");
    if (!playersCanAddWorkshopCharacters(game)) throw new HttpsError("permission-denied", "This game doesn't let players add Workshop characters.");
    if (data.forUid && data.forUid !== caller.uid) throw new HttpsError("permission-denied", "You can add a character only for yourself.");
  }
  if (character && (!forUid || isGameGm(game, forUid) || !game.memberIds.includes(forUid))) throw new HttpsError("invalid-argument", "Pick the player who gets this character.");
  const sheetRef = character ? db.doc(`games/${gameId}/characters/${forUid}`) : undefined;
  const savedSheet = sheetRef ? ((await sheetRef.get()).data() as Character | undefined) : undefined;
  const sheetExists = !!savedSheet;

  const opened = await openListing({ db, files, caller, isGm }, listingId);
  const assets = await gameAssets(db, gameId, isGm ? undefined : ["items", "effects"]);
  const record = (await db.doc(`games/${gameId}/gm/workshop`).get()).data() ?? {};
  const ctx: AddCtx = { db, files, caller, gameId, game, isGm, assets, ledger: cleanLedger(record.origins), now, added: { ...((record.added as Record<string, unknown>) ?? {}) } };
  const match = matchPackage(opened.pkg, assets, { ledger: ctx.ledger, listing: listingId, file: fileKeys(opened.images) });
  const chain = await requiredChain(ctx, opened.pkg, new Set([listingId]));
  const result: AddResult = {
    version: opened.version,
    clashes: match.clashes.map((c) => ({ kind: c.kind, id: c.id, name: c.name, suggest: c.suggest, ...(c.reason ? { reason: c.reason } : {}) })),
    reused: match.reused.map((r) => ({ kind: r.kind, name: r.name })),
    needs: chain.map((o) => ({ listingId: o.listingId, title: o.listing.title, again: !!ctx.added[o.listingId] })),
    sheetExists,
  };
  if (data.dryRun) return result;
  if (sheetExists && data.replaceSheet !== true) throw new HttpsError("already-exists", "That player has a character in this game already. Choose to replace it, or pick someone else.");
  // Players can't change their Combat Deck mid-combat (firestore.rules), so they can't swap sheets then either.
  if (!isGm && (await db.doc(`games/${gameId}/table/status`).get()).get("combat") === true) {
    throw new HttpsError("failed-precondition", "You can't bring in a character during combat. Try again once it ends.");
  }
  await useLimit(db, caller.uid, "add", now);
  // What it needs comes first, with what the game has reused and name clashes kept alongside.
  for (const o of chain) await addOpened(ctx, o, {});
  const { counts } = await addOpened(ctx, opened, data.choices ?? {}, sheetRef ? { ref: sheetRef, forUid, saved: savedSheet } : undefined);
  return { ...result, counts };
}

/**
 * Loads one Weapon, Armor or Augment from a listing onto a sheet: a player's own (always allowed,
 * like building it by hand; their game's approvals apply), or for the GM a player's. Only that piece
 * comes along, with the effects and items it uses; the rest of the listing stays out.
 */
async function loadGear(
  db: Firestore,
  files: WorkshopFiles,
  caller: Caller,
  data: AddInput,
  at: { listingId: string; gameId: string; game: GameDoc; isGm: boolean; now: number },
): Promise<AddResult> {
  const { listingId, gameId, game, isGm, now } = at;
  const forUid = isGm ? str(data.forUid, 128) : caller.uid;
  if (!isGm && data.forUid && data.forUid !== caller.uid) throw new HttpsError("permission-denied", "You can load gear only onto your own sheet.");
  if (!forUid || !game.memberIds.includes(forUid) || isGameGm(game, forUid)) throw new HttpsError("permission-denied", "Only a player in this game can load gear onto their sheet.");
  const sheetRef = db.doc(`games/${gameId}/characters/${forUid}`);
  const saved = (await sheetRef.get()).data() as Character | undefined;
  if (!saved) throw new HttpsError("failed-precondition", "Create your character first, then load gear onto it.");
  const opened = await openListing({ db, files, caller, isGm }, listingId, true);
  if (!GEAR_LISTING_TYPES.includes(opened.listing.type)) throw new HttpsError("invalid-argument", "That listing has no Weapons, Armor or Augments to load.");
  const base: AddResult = { version: opened.version, clashes: [], sheetExists: true };
  if (data.gear === "*") return { ...base, gear: gearInPackage(opened.pkg) };
  const cut = gearPackage(opened.pkg, String(data.gear));
  if (!cut) throw new HttpsError("not-found", "That piece isn't in this listing.");
  const g0 = gearFromHolder(cut.pkg.contents.characters!.gear, cut.kind);
  const problem = g0 && gearProblem(withProposals(saved), g0);
  if (problem) throw new HttpsError("failed-precondition", problem);
  const only = { ...opened, pkg: cut.pkg };
  const assets = await gameAssets(db, gameId, isGm ? ["items", "effects", "vfx"] : ["items", "effects"]);
  const record = (await db.doc(`games/${gameId}/gm/workshop`).get()).data() ?? {};
  const ctx: AddCtx = { db, files, caller, gameId, game, isGm, assets, ledger: cleanLedger(record.origins), now, added: { ...((record.added as Record<string, unknown>) ?? {}) } };
  const chain = await requiredChain(ctx, only.pkg, new Set([listingId]));
  if (data.dryRun) {
    const match = matchPackage(only.pkg, assets, { ledger: ctx.ledger, listing: listingId, file: fileKeys(only.images) });
    return { ...base, reused: match.reused.map((r) => ({ kind: r.kind, name: r.name })), needs: chain.map((o) => ({ listingId: o.listingId, title: o.listing.title, again: !!ctx.added[o.listingId] })) };
  }
  await useLimit(db, caller.uid, "add", now);
  for (const o of chain) await addOpened(ctx, o, {});
  const { counts, loaded } = await addOpened(ctx, only, {}, { ref: sheetRef, forUid, saved, gear: cut.kind });
  return { ...base, counts, ...(loaded ? { loaded } : {}) };
}

// ---- Ratings, comments and reports ----

async function visibleListing(db: Firestore, listingId: string): Promise<Listing> {
  const l = (await db.doc(`workshop/${listingId}`).get()).data() as Listing | undefined;
  if (!l?.visible) throw new HttpsError("not-found", "That listing isn't available.");
  return l;
}

/** One rating per account, 1 to 5 stars; 0 takes it back. */
export async function rateListing(db: Firestore, caller: Caller, data: { listingId: string; stars: number }, now = Date.now()): Promise<{ stars: number }> {
  const listingId = needId(data?.listingId);
  const stars = Number(data?.stars);
  if (!Number.isInteger(stars) || stars < 0 || stars > 5) throw new HttpsError("invalid-argument", "Rate it from 1 to 5 stars.");
  const l = await visibleListing(db, listingId);
  if (l.creatorUid === caller.uid) throw new HttpsError("failed-precondition", "You can't rate your own listing.");
  await useLimit(db, caller.uid, "rate", now);
  const ratingRef = db.doc(`workshopRatings/${listingId}_${caller.uid}`);
  const listingRef = db.doc(`workshop/${listingId}`);
  await db.runTransaction(async (tx) => {
    const before = Number((await tx.get(ratingRef)).data()?.stars ?? 0);
    const cur = (await tx.get(listingRef)).data() as Listing;
    tx.update(listingRef, afterRating(cur, before, stars));
    if (stars) tx.set(ratingRef, { listingId, uid: caller.uid, stars, at: now });
    else tx.delete(ratingRef);
  });
  return { stars };
}

export async function commentOnListing(db: Firestore, caller: Caller, data: { listingId: string; text: string; replyTo?: string }, now = Date.now()): Promise<{ id: string }> {
  const listingId = needId(data?.listingId);
  const text = cleanCommentText(data?.text);
  if (!text) throw new HttpsError("invalid-argument", "Write something first.");
  const l = await visibleListing(db, listingId);
  if (l.commentsOff) throw new HttpsError("failed-precondition", "Comments are off for this listing.");
  await useLimit(db, caller.uid, "comment", now);
  const profile = (await db.doc(`publicProfiles/${caller.uid}`).get()).data() as PublicProfile | undefined;
  const comment: WorkshopComment = { by: caller.uid, name: profile?.name || cleanPublicName(caller.name) || "Someone", text, at: now, creator: l.creatorUid === caller.uid };
  const badge = badgeFor({ admin: caller.admin, trusted: profile?.trusted });
  if (badge) comment.badge = badge;
  if (validId(data.replyTo)) comment.replyTo = data.replyTo;
  const ref = db.collection(`workshop/${listingId}/comments`).doc();
  await db.runTransaction(async (tx) => {
    tx.set(ref, comment);
    tx.update(db.doc(`workshop/${listingId}`), { comments: FieldValue.increment(1) });
  });
  return { id: ref.id };
}

/** Its author, the listing's creator or an admin removes a comment. */
export async function deleteComment(db: Firestore, caller: Caller, data: { listingId: string; commentId: string }): Promise<void> {
  const listingId = needId(data?.listingId);
  const ref = db.doc(`workshop/${listingId}/comments/${needId(data?.commentId, "comment")}`);
  const [c, l] = await Promise.all([ref.get(), db.doc(`workshop/${listingId}`).get()]);
  if (!c.exists) return;
  if (c.get("by") !== caller.uid && l.get("creatorUid") !== caller.uid && !caller.admin) throw new HttpsError("permission-denied", "You can't remove that comment.");
  await db.runTransaction(async (tx) => {
    tx.delete(ref);
    tx.update(l.ref, { comments: FieldValue.increment(-1) });
  });
}

export async function reportListing(db: Firestore, caller: Caller, data: { listingId: string; commentId?: string; reason: string; text?: string }, now = Date.now()): Promise<void> {
  const listingId = needId(data?.listingId);
  const reason = REPORT_REASONS.find((r) => r.key === data?.reason)?.key;
  if (!reason) throw new HttpsError("invalid-argument", "Pick a reason.");
  const l = (await db.doc(`workshop/${listingId}`).get()).data() as Listing | undefined;
  if (!l) throw new HttpsError("not-found", "That listing isn't available.");
  await useLimit(db, caller.uid, "report", now);
  const commentId = validId(data.commentId) ? data.commentId! : "";
  const report: WorkshopReport = { listingId, reason, text: cleanCommentText(data.text).slice(0, 500), by: caller.uid, at: now, open: true, title: l.title };
  if (commentId) report.commentId = commentId;
  // One open report per person per thing: reporting again updates it.
  await db.doc(`reports/${listingId}_${commentId || "listing"}_${caller.uid}`).set(report);
}

// ---- The creator's own listings ----

export async function updateListing(db: Firestore, files: WorkshopFiles, caller: Caller, data: { listingId: string; unlisted?: boolean; commentsOff?: boolean; allowForks?: boolean; delete?: boolean }): Promise<void> {
  const listingId = needId(data?.listingId);
  const ref = db.doc(`workshop/${listingId}`);
  const l = (await ref.get()).data() as Listing | undefined;
  if (!l) return;
  if (l.creatorUid !== caller.uid && !(caller.admin && data.delete)) throw new HttpsError("permission-denied", "Only its creator can change this listing.");
  if (data.delete === true) {
    // Copies already added to games stay: they're independent of the listing.
    await db.recursiveDelete(ref);
    await files.deleteFiles({ prefix: `workshop/${listingId}/` }).catch(() => {});
    const bytes = l.versions.reduce((s, v) => s + v.size, 0);
    await db.doc(`publicProfiles/${l.creatorUid}`).set({ bytes: FieldValue.increment(-bytes) }, { merge: true });
    return;
  }
  const next = { ...l };
  if (typeof data.unlisted === "boolean") next.unlisted = data.unlisted;
  if (typeof data.commentsOff === "boolean") next.commentsOff = data.commentsOff;
  await ref.update({ unlisted: next.unlisted, commentsOff: next.commentsOff, ...(typeof data.allowForks === "boolean" ? { allowForks: data.allowForks } : {}), ...listingFlags(next) });
}

// ---- Admins ----


/** What an admin does from the Admin page. Every action checks the admin claim. */
export async function moderate(db: Firestore, caller: Caller, data: ModerationInput, now = Date.now()): Promise<void> {
  if (!caller.admin) throw new HttpsError("permission-denied", "Only admins can do that.");
  switch (data?.action) {
    case "approve":
    case "reject": {
      const ref = db.doc(`workshop/${needId(data.listingId)}`);
      await db.runTransaction(async (tx) => {
        const l = (await tx.get(ref)).data() as Listing | undefined;
        const v = l?.versions.find((x) => x.n === Number(data.n));
        if (!l || !v) throw new HttpsError("not-found", "No such version.");
        const state = data.action === "approve" ? "public" : "rejected";
        const changed: ListingVersion = { ...v, state, ...(state === "rejected" ? { reason: str((data as { reason?: string }).reason, 300) || "Turned down." } : {}) };
        let next: Listing = { ...l, versions: l.versions.map((x) => (x.n === v.n ? changed : x)) };
        // An approved version is what people add, unless a newer one is public already.
        if (state === "public" && v.n > l.version) next = withPublicVersion(next, changed);
        next = { ...next, pending: next.versions.some((x) => x.state === "pending"), ...listingFlags(next) };
        tx.set(ref, next);
      });
      return;
    }
    case "hide":
    case "unhide": {
      const ref = db.doc(`workshop/${needId(data.listingId)}`);
      const l = (await ref.get()).data() as Listing | undefined;
      if (!l) throw new HttpsError("not-found", "No such listing.");
      const next = { ...l, hidden: data.action === "hide" };
      await ref.update({ hidden: next.hidden, ...listingFlags(next) });
      return;
    }
    case "trust":
    case "untrust": {
      const uid = str(data.uid, 128);
      if (!uid || uid.includes("/")) throw new HttpsError("invalid-argument", "No such account.");
      const profileRef = db.doc(`publicProfiles/${uid}`);
      const trusted = data.action === "trust";
      await profileRef.set({ trusted, updatedAt: now }, { merge: true });
      await setCreatorBadge(db, uid, badgeFor({ admin: (await profileRef.get()).get("admin") === true, trusted }));
      return;
    }
    case "closeReport":
      await db.doc(`reports/${needId(data.reportId, "report")}`).update({ open: false });
      return;
    default:
      throw new HttpsError("invalid-argument", "Unknown action.");
  }
}

/** Uploads nobody published (the page closed partway) are deleted after a day. */
export async function sweepUploads(files: WorkshopFiles, now = Date.now()): Promise<number> {
  const [list] = await files.getFiles({ prefix: "workshopUploads/" });
  const old = list.filter((f) => (Date.parse(f.metadata.timeCreated ?? "") || 0) < now - 24 * 60 * 60 * 1000);
  await Promise.all(old.map((f) => f.delete().catch(() => {})));
  return old.length;
}

/** Puts a creator's badge on all their listings (when an admin trusts them, or the admin script runs). */
export async function setCreatorBadge(db: Firestore, uid: string, badge: CreatorBadge | undefined): Promise<number> {
  const mine = await db.collection("workshop").where("creatorUid", "==", uid).get();
  const batch = db.batch();
  for (const d of mine.docs) batch.update(d.ref, { creatorBadge: badge ?? FieldValue.delete() });
  if (!mine.empty) await batch.commit();
  return mine.size;
}
