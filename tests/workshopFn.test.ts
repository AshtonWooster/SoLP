// The Workshop's Cloud Functions (functions/src/workshop.ts), run against the emulators.
// Run with `npm run test:rules`.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";
import { zipSync } from "fflate";
import { addToGame, commentOnListing, moderate, publishCollection, publishListing, rateListing, readUpload, reportListing, updateListing, type Caller, type PublishInput } from "../functions/src/workshop.ts";
import { cleanEffect } from "../shared/effects.ts";
import { blankCharacter, blankDice, blankNpc, blankTemplate, cleanTemplate, normalizeNpc } from "../shared/ruleset.ts";
import { VFX_TEMPLATES } from "../shared/vfx.ts";
import type { SolpPackage } from "../shared/packages.ts";
import { LIMITS, uploadPath, WORKSHOP_MAX_BYTES, type Listing } from "../shared/workshop.ts";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app") as typeof import("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage") as typeof import("firebase-admin/storage");

let db: import("firebase-admin/firestore").Firestore;
let bucket: ReturnType<ReturnType<typeof getStorage>["bucket"]>;

before(() => {
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";
  const app = initializeApp({ projectId: "demo-solp", storageBucket: "demo-solp.appspot.com" }, "workshopTest");
  db = getFirestore(app);
  bucket = getStorage(app).bucket();
});

const ada: Caller = { uid: "ada", admin: false, name: "Ada" };
const bea: Caller = { uid: "bea", admin: false, name: "Bea" };
const gm: Caller = { uid: "gm", admin: false, name: "GM" };
const p1: Caller = { uid: "p1", admin: false, name: "P1" };
const boss: Caller = { uid: "boss", admin: true, name: "Boss" };

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]);
const pkg = (contents: SolpPackage["contents"]): SolpPackage => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });
const thug = (name = "Thumb Soldato") => normalizeNpc({ ...blankNpc(), name, rank: 7, portrait: "solp-file:files/1.png", passives: [{ id: "p", name: "Charged", cost: 1, description: "", effectId: "eCharge" }] });
const charge = cleanEffect({ name: "Charge", kind: "passive" });
const zip = (p: SolpPackage, files: Record<string, Uint8Array> = { "files/1.png": PNG }) =>
  zipSync({ "package.json": new TextEncoder().encode(JSON.stringify(p)), ...files });

let uploads = 0;
async function upload(who: Caller, bytes: Uint8Array): Promise<string> {
  const id = `u${++uploads}`;
  await bucket.file(uploadPath(who.uid, id, "package")).save(Buffer.from(bytes), { contentType: "application/zip" });
  return id;
}
const form = (uploadId: string, extra: Partial<PublishInput> = {}): PublishInput => ({ uploadId, title: "Thugs of District 23", description: "Two thugs.", tags: "thugs", type: "npc", publicName: "Ada", agree: true, ...extra });
async function publish(who: Caller, p: SolpPackage, extra: Partial<PublishInput> = {}, files?: Record<string, Uint8Array>) {
  return publishListing(db, bucket, who, form(await upload(who, zip(p, files)), extra));
}
const listing = async (id: string) => (await db.doc(`workshop/${id}`).get()).data() as Listing;

beforeEach(async () => {
  for (const c of ["workshop", "workshopRatings", "reports", "publicProfiles", "workshopLimits", "games"]) await db.recursiveDelete(db.collection(c));
  await bucket.deleteFiles({ prefix: "workshop" });
  await bucket.deleteFiles({ prefix: "games/" });
  await db.doc("games/g1").set({ name: "G1", gmId: "gm", memberIds: ["gm", "p1"], members: {}, createdAt: 1, settings: {} });
  await db.doc("games/g1/table/state").set({ tokens: {}, log: [] });
  await db.doc("games/g2").set({ name: "G2", gmId: "p1", memberIds: ["p1", "gm"], members: {}, createdAt: 1 });
  await db.doc("publicProfiles/ada").set({ name: "Ada", adds: 0, trusted: true, bytes: 0, updatedAt: 1 });
});

test("publishing refuses oversize packages, and anything but raster images inside", async () => {
  assert.throws(() => readUpload(new Uint8Array(WORKSHOP_MAX_BYTES + 1)), /too big/);
  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  await assert.rejects(publish(ada, pkg({ npcs: { a: thug() } }), {}, { "files/1.png": svg }), /Only PNG, JPEG, GIF and WebP/);
  await assert.rejects(publish(ada, pkg({ npcs: { a: thug() } }), {}, { "files/1.mp3": new Uint8Array([0x49, 0x44, 0x33, 4]) }), /Only PNG/);
  await assert.rejects(publish(ada, pkg({ npcs: { a: thug() }, playlists: { p: { id: "p", name: "Jazz", tracks: [] } } })), /Music/);
  await assert.rejects(publishListing(db, bucket, ada, { ...form("nothing"), agree: false }), /license/);
  await assert.rejects(publish(bea, pkg({ npcs: { a: thug() } }), { publicName: "bea@example.com" }), /public name/);
  // The upload is deleted either way.
  const [left] = await bucket.getFiles({ prefix: "workshopUploads/ada/" });
  assert.equal(left.length, 0);
});

test("a new publisher's listing waits for an admin; a trusted one's is public at once", async () => {
  await db.doc("publicProfiles/ada").set({ trusted: false }, { merge: true });
  const first = await publish(ada, pkg({ npcs: { a: thug() }, effects: { eCharge: charge } }));
  assert.equal(first.state, "pending");
  let l = await listing(first.listingId);
  assert.equal(l.visible, false);
  assert.equal(l.pending, true);
  assert.equal(l.creatorName, "Ada");
  await assert.rejects(moderate(db, ada, { action: "approve", listingId: first.listingId, n: 1 }), /Only admins/);
  await moderate(db, boss, { action: "approve", listingId: first.listingId, n: 1 });
  l = await listing(first.listingId);
  assert.deepEqual([l.visible, l.listed, l.pending, l.version], [true, true, false, 1]);
  assert.equal(l.summary, "1 character, 1 effect");
  assert.deepEqual([l.rankMin, l.rankMax], [7, 7]);
  // Trusted: straight to public.
  await moderate(db, boss, { action: "trust", uid: "ada" });
  const second = await publish(ada, pkg({ npcs: { a: thug("Capo") } }));
  assert.equal(second.state, "public");
  // Trusting her badges every listing she has, and new ones.
  assert.equal((await listing(first.listingId)).creatorBadge, "trusted");
  assert.equal((await listing(second.listingId)).creatorBadge, "trusted");
  await moderate(db, boss, { action: "untrust", uid: "ada" });
  assert.equal((await listing(first.listingId)).creatorBadge, undefined);
  await moderate(db, boss, { action: "trust", uid: "ada" });
  // Hidden by an admin: gone from everyone, back when unhidden.
  await moderate(db, boss, { action: "hide", listingId: second.listingId });
  assert.equal((await listing(second.listingId)).visible, false);
  await moderate(db, boss, { action: "unhide", listingId: second.listingId });
  assert.equal((await listing(second.listingId)).visible, true);
  // Turned down, with a reason for the creator.
  const third = await publish(bea, pkg({ npcs: { a: thug("Spam") } }), { publicName: "Bea" });
  await moderate(db, boss, { action: "reject", listingId: third.listingId, n: 1, reason: "Duplicate" });
  const rejected = await listing(third.listingId);
  assert.deepEqual([rejected.visible, rejected.pending, rejected.versions[0].state, rejected.versions[0].reason], [false, false, "rejected", "Duplicate"]);
});

test("the GM adds a listing: clashes, a credit on every copy, images in the game; a new version doesn't change copies already added", async () => {
  const { listingId } = await publish(ada, pkg({ npcs: { a: thug() }, effects: { eCharge: charge } }));
  // The game's own Charge is different from the listing's (the same one would just be reused).
  await db.doc("games/g1/effects/mine").set({ name: "Charge", kind: "passive", rules: [], note: "Our house rule" });
  const look = await addToGame(db, bucket, gm, { listingId, gameId: "g1", dryRun: true });
  assert.deepEqual(look.clashes.map((c) => c.name), ["Charge"]);
  const added = await addToGame(db, bucket, gm, { listingId, gameId: "g1", choices: { eCharge: "skip" } });
  assert.deepEqual(added.counts, { added: 1, replaced: 0, skipped: 1, reused: 0 });
  const npcs = (await db.collection("games/g1/enemies").get()).docs.map((d) => d.data());
  assert.equal(npcs.length, 1);
  assert.equal(npcs[0].name, "Thumb Soldato");
  assert.equal(npcs[0].credit, "From the Workshop, by Ada · CC BY-NC 4.0");
  assert.equal(npcs[0].passives[0].effectId, "mine", "the skipped effect points at the game's own");
  assert.match(npcs[0].portrait, /\/o\/games%2Fg1%2Fassets%2Fimports%2F/);
  const [stored] = await bucket.getFiles({ prefix: "games/g1/assets/imports/" });
  assert.equal(stored.length, 1);
  assert.equal((await listing(listingId)).adds, 1);
  assert.equal(((await db.doc("games/g1/gm/workshop").get()).data()!.added[listingId]).version, 1);

  // Version 2 renames the character: the copy in the game stays as it was.
  await publish(ada, pkg({ npcs: { a: thug("Thumb Capo") }, effects: { eCharge: charge } }), { listingId, changelog: "New name" });
  const l = await listing(listingId);
  assert.deepEqual([l.version, l.latest, l.versions.map((v) => v.changelog)], [2, 2, ["", "New name"]]);
  assert.deepEqual((await db.collection("games/g1/enemies").get()).docs.map((d) => d.get("name")), ["Thumb Soldato"]);
  // Adding again takes the new version; the same game counts once.
  await addToGame(db, bucket, gm, { listingId, gameId: "g1", choices: { eCharge: "skip" } });
  assert.deepEqual((await db.collection("games/g1/enemies").get()).docs.map((d) => d.get("name")).sort(), ["Thumb Capo", "Thumb Soldato"]);
  assert.equal((await listing(listingId)).adds, 1);
  // Deleting the listing leaves the copies.
  await updateListing(db, bucket, ada, { listingId, delete: true });
  assert.equal((await db.doc(`workshop/${listingId}`).get()).exists, false);
  assert.equal((await db.collection("games/g1/enemies").get()).size, 2);
});

test("a player can't add a listing to a game they don't GM", async () => {
  const { listingId } = await publish(ada, pkg({ npcs: { a: thug() } }));
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1" }), /Only the GM/);
  await assert.rejects(addToGame(db, bucket, bea, { listingId, gameId: "g1" }), /Only the GM/);
  // In their own game they're the GM.
  await addToGame(db, bucket, p1, { listingId, gameId: "g2" });
  assert.equal((await db.collection("games/g2/enemies").get()).size, 1);
});

test("Workshop characters: players add one as their own sheet only with the setting on; the GM can give one to a player", async () => {
  const sheet = { ...blankCharacter("ada", "Roland"), rank: 5, portrait: "solp-file:files/1.png", augment: { name: "", description: "", passives: [{ id: "x", name: "Charged", cost: 1, description: "", effectId: "eCharge" }] } };
  // Ada publishes her own character from her game.
  await db.doc("games/g3").set({ name: "G3", gmId: "gm", memberIds: ["gm", "ada"], members: {}, createdAt: 1, settings: {} });
  await db.doc("games/g3/characters/ada").set(sheet);
  const charPkg = pkg({ characters: { ada: sheet }, effects: { eCharge: charge } });
  // Publishing is no longer a setting: a game saved with it off lets players publish too.
  await db.doc("games/g3").update({ "settings.playersPublishCharacter": false });
  await assert.rejects(publish(ada, pkg({ characters: { bea: sheet } }), { type: "character", gameId: "g3" }), /only your own/);
  const { listingId } = await publish(ada, charPkg, { type: "character", gameId: "g3" });

  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1" }), /doesn't let players add Workshop characters/);
  await db.doc("games/g1").update({ "settings.playersAddWorkshopCharacters": true });
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1", forUid: "gm" }), /only for yourself/);
  await addToGame(db, bucket, p1, { listingId, gameId: "g1" });
  const mine = (await db.doc("games/g1/characters/p1").get()).data()!;
  // Only the GM changes Rank, so a player's Workshop character starts at the usual Rank.
  assert.deepEqual([mine.ownerId, mine.name, mine.rank], ["p1", "Roland", 9]);
  assert.match(mine.portrait, /games%2Fg1%2Fusers%2Fp1%2Fworkshop%2F/);
  // What it uses from the effect library is theirs, and waits for the GM unless players may make effects.
  const effects = (await db.collection("games/g1/effects").get()).docs.map((d) => d.data());
  assert.deepEqual(effects.map((e) => [e.name, e.createdBy, e.approved]), [["Charge", "p1", false]]);
  // A sheet isn't replaced without saying so.
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1" }), /has a character/);
  // The GM gives it to a player, and must pick one.
  await assert.rejects(addToGame(db, bucket, gm, { listingId, gameId: "g1" }), /Pick the player/);
  const look = await addToGame(db, bucket, gm, { listingId, gameId: "g1", forUid: "p1", dryRun: true });
  assert.equal(look.sheetExists, true);
  await addToGame(db, bucket, gm, { listingId, gameId: "g1", forUid: "p1", replaceSheet: true });
  // The GM gives it as it is, Rank and all.
  assert.equal((await db.doc("games/g1/characters/p1").get()).get("rank"), 5);
});

test("Workshop characters a player adds go through the game's approvals: approved listings only, locked parts pending, not in combat", async () => {
  const sheet = { ...blankCharacter("ada", "Roland"), rank: 1, primary: { fortitude: 5, prudence: 5, justice: 5, temperance: 5 }, ahn: 99999 };
  await db.doc("games/g3").set({ name: "G3", gmId: "gm", memberIds: ["gm", "ada"], members: {}, createdAt: 1, settings: { playersPublishCharacter: true, playersAddWorkshopCharacters: true, playerEdit: { stats: false } } });
  await db.doc("games/g3/characters/ada").set(blankCharacter("ada", "Ada"));
  // A new publisher's listing waits for an admin, and its creator can't bring it into a game meanwhile.
  await db.doc("publicProfiles/ada").set({ trusted: false }, { merge: true });
  const { listingId, state } = await publish(ada, pkg({ characters: { ada: sheet } }), { type: "character", gameId: "g3" });
  assert.equal(state, "pending");
  await assert.rejects(addToGame(db, bucket, ada, { listingId, gameId: "g3", replaceSheet: true }), /isn't available/);
  await moderate(db, boss, { action: "approve", listingId, n: 1 });

  // Not during combat.
  await db.doc("games/g3/table/status").set({ combat: true });
  await assert.rejects(addToGame(db, bucket, ada, { listingId, gameId: "g3", replaceSheet: true }), /during combat/);
  await db.doc("games/g3/table/status").set({ combat: false });

  await addToGame(db, bucket, ada, { listingId, gameId: "g3", replaceSheet: true });
  const got = (await db.doc("games/g3/characters/ada").get()).data()!;
  assert.equal(got.name, "Roland", "free parts change at once");
  assert.equal(got.rank, 9, "Rank stays the GM's");
  assert.deepEqual(got.primary, { fortitude: 0, prudence: 0, justice: 0, temperance: 0 }, "Stats wait for the GM");
  assert.deepEqual(got.pendingEdits.stats.primary, sheet.primary);
  assert.equal(got.ahn, 99999, "Inventory is the player's to edit in this game");
});

test("loading gear from the Workshop: a player takes one piece onto their own sheet, with only what it uses", async () => {
  const keen = cleanEffect({ name: "Keen", kind: "passive" });
  const huge = cleanEffect({ name: "Huge", kind: "passive" });
  const sword = { id: "w1", kind: "weapon", name: "Sword", description: "", hands: 1, updatedAt: 1, passives: [{ id: "p1", name: "Keen", cost: 1, description: "", effectId: "eKeen" }], pages: [{ id: "pg", name: "Cut", kind: "basic", cost: 1, type: "melee", dice: [], effect: "", image: "solp-file:files/1.png" }] };
  const club = { ...sword, id: "w2", name: "Club", hands: 2, passives: [{ id: "p2", name: "Huge", cost: 1, description: "", effectId: "eHuge" }], pages: [] };
  const { listingId } = await publish(ada, pkg({ equipment: { w1: sword, w2: club } as never, effects: { eKeen: keen, eHuge: huge } }), { type: "equipment", title: "Armory" });

  // A player needs a sheet first.
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "*", dryRun: true }), /Create your character first/);
  await db.doc("games/g1/characters/p1").set(blankCharacter("p1", "Pia"));
  const look = await addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "*", dryRun: true });
  assert.deepEqual(look.gear!.map((g) => [g.key, g.name]), [["equipment:w1", "Sword"], ["equipment:w2", "Club"]]);
  // Nothing was written by looking.
  assert.equal((await db.collection("games/g1/effects").get()).size, 0);
  // Not onto someone else's sheet, and no gear from a listing kind that has none.
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "equipment:w1", forUid: "gm" }), /only onto your own/);
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "equipment:nope" }), /isn't in this listing/);

  const res = await addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "equipment:w1" });
  assert.equal(res.loaded, "Sword is on your sheet.");
  const sheet = (await db.doc("games/g1/characters/p1").get()).data()!;
  assert.deepEqual(sheet.weapons.map((w: { name: string }) => w.name), ["Sword"]);
  const [w] = sheet.weapons;
  assert.notEqual(w.id, "w1");
  assert.match(w.pages[0].image, /games%2Fg1%2Fusers%2Fp1%2Fworkshop%2F/);
  // Only the effect it uses came along: the player's, waiting for the GM (players can't make effects here).
  const effects = (await db.collection("games/g1/effects").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  assert.deepEqual(effects.map((e) => [(e as { name?: string }).name, (e as { createdBy?: string }).createdBy, (e as { approved?: boolean }).approved]), [["Keen", "p1", false]]);
  assert.equal(w.passives[0].effectId, effects[0].id);
  // Never into the GM's Equipment library.
  assert.equal((await db.collection("games/g1/equipment").get()).size, 0);
  // A second Weapon needs a free hand: a two-handed one doesn't fit beside the Sword.
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "equipment:w2" }), /both hands/);
  // Loading it again makes a second, separate copy and reuses the effect the game has now.
  await addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "equipment:w1" });
  const again = (await db.doc("games/g1/characters/p1").get()).data()!;
  assert.equal(again.weapons.length, 2);
  assert.notEqual(again.weapons[0].id, again.weapons[1].id);
  assert.equal((await db.collection("games/g1/effects").get()).size, 1);
});

test("loading gear goes through the game's approvals, and the GM can load it onto a player's sheet as it is", async () => {
  const roland = { ...blankCharacter("ada", "Roland"), augment: { name: "Black Silence", description: "Gloves", passives: [{ id: "x", name: "Furioso", cost: 2, description: "" }] } };
  await db.doc("games/g3").set({ name: "G3", gmId: "gm", memberIds: ["gm", "ada"], members: {}, createdAt: 1, settings: {} });
  await db.doc("games/g3/characters/ada").set(roland);
  const { listingId } = await publish(ada, pkg({ characters: { ada: roland } }), { type: "character", gameId: "g3" });
  // Augments wait for the GM in this game.
  await db.doc("games/g1").update({ "settings.playerEdit.augment": false });
  await db.doc("games/g1/characters/p1").set(blankCharacter("p1", "Pia"));
  const look = await addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "*", dryRun: true });
  assert.deepEqual(look.gear!.map((g) => g.key), ["characters:ada:augment"]);
  // No Workshop-characters setting needed: it's one piece, not a sheet.
  await addToGame(db, bucket, p1, { listingId, gameId: "g1", gear: "characters:ada:augment" });
  let sheet = (await db.doc("games/g1/characters/p1").get()).data()!;
  assert.equal(sheet.augment.name, "", "the table keeps the approved Augment");
  assert.equal(sheet.pendingEdits.augment.augment.name, "Black Silence");
  // The GM loads it for the player: on at once.
  await assert.rejects(addToGame(db, bucket, gm, { listingId, gameId: "g1", gear: "characters:ada:augment", forUid: "gm" }), /Only a player/);
  await addToGame(db, bucket, gm, { listingId, gameId: "g1", gear: "characters:ada:augment", forUid: "p1" });
  sheet = (await db.doc("games/g1/characters/p1").get()).data()!;
  assert.equal(sheet.augment.name, "Black Silence");
  assert.equal(sheet.augment.description, "Gloves");
});

test("pictures linked from other websites are refused when publishing, and left out when adding", async () => {
  const outside = normalizeNpc({ ...blankNpc(), name: "Spy", portrait: "https://tracker.example/pixel.png" });
  await assert.rejects(publish(ada, pkg({ npcs: { a: outside } }), {}, {}), /links to other websites/);
  // A listing published before the check: written straight to Storage as the functions keep it.
  const { listingId } = await publish(ada, pkg({ npcs: { a: thug() } }));
  const n = (await listing(listingId)).version;
  const kept = zipSync({ "package.json": new TextEncoder().encode(JSON.stringify(pkg({ npcs: { a: outside } }))) });
  await bucket.file(`workshop/${listingId}/${n}/package.solp`).save(Buffer.from(kept), { contentType: "application/zip" });
  await addToGame(db, bucket, gm, { listingId, gameId: "g1" });
  const [npc] = (await db.collection("games/g1/enemies").get()).docs.map((d) => d.data());
  assert.equal(npc.name, "Spy");
  assert.ok(!String(npc.portrait ?? "").includes("tracker.example"));
});

test("unlisted listings stay addable by link; hidden ones aren't", async () => {
  const { listingId } = await publish(ada, pkg({ npcs: { a: thug() } }), { unlisted: true });
  const l = await listing(listingId);
  assert.deepEqual([l.visible, l.listed], [true, false]);
  await addToGame(db, bucket, gm, { listingId, gameId: "g1" });
  await moderate(db, boss, { action: "hide", listingId });
  await assert.rejects(addToGame(db, bucket, p1, { listingId, gameId: "g2" }), /isn't available/);
  await updateListing(db, bucket, ada, { listingId, unlisted: false });
  assert.deepEqual([(await listing(listingId)).listed, (await listing(listingId)).visible], [false, false], "still hidden");
  await assert.rejects(updateListing(db, bucket, bea, { listingId, unlisted: true }), /Only its creator/);
});

test("ratings, comments and reports: one rating each, comments rate-limited, reports kept for admins", async () => {
  const { listingId } = await publish(ada, pkg({ npcs: { a: thug() } }));
  await rateListing(db, bea, { listingId, stars: 4 });
  await rateListing(db, gm, { listingId, stars: 5 });
  await rateListing(db, bea, { listingId, stars: 2 });
  let l = await listing(listingId);
  assert.deepEqual([l.ratingSum, l.ratingCount, l.ratingAvg], [7, 2, 3.5]);
  await assert.rejects(rateListing(db, ada, { listingId, stars: 5 }), /your own/);
  await rateListing(db, gm, { listingId, stars: 0 });
  l = await listing(listingId);
  assert.deepEqual([l.ratingSum, l.ratingCount], [2, 1]);

  for (let i = 0; i < LIMITS.comment.n; i++) await commentOnListing(db, bea, { listingId, text: `Comment ${i}` }, 1000 + i);
  await assert.rejects(commentOnListing(db, bea, { listingId, text: "One more" }, 2000), /Try again in 60 minutes/);
  const reply = await commentOnListing(db, ada, { listingId, text: "Thanks!", replyTo: "x" });
  assert.equal((await db.doc(`workshop/${listingId}/comments/${reply.id}`).get()).get("creator"), true);
  assert.equal((await listing(listingId)).comments, LIMITS.comment.n + 1);
  await updateListing(db, bucket, ada, { listingId, commentsOff: true });
  await assert.rejects(commentOnListing(db, gm, { listingId, text: "Hi" }), /Comments are off/);

  await reportListing(db, bea, { listingId, reason: "copyright", text: "That's my map" });
  await reportListing(db, bea, { listingId, reason: "spam" });
  const reports = (await db.collection("reports").get()).docs;
  assert.equal(reports.length, 1, "reporting again updates the one report");
  assert.equal(reports[0].get("reason"), "spam");
  await assert.rejects(reportListing(db, bea, { listingId, reason: "nope" }), /Pick a reason/);
  await moderate(db, boss, { action: "closeReport", reportId: reports[0].id });
  assert.equal((await reports[0].ref.get()).get("open"), false);
});

test("badges: an admin's listing and comments say Admin; nobody else can publish as staff", async () => {
  await assert.rejects(publish(bea, pkg({ npcs: { a: thug() } }), { publicName: "SoLP Admin" }), /staff/);
  const { listingId } = await publish(boss, pkg({ npcs: { a: thug() } }), { publicName: "SoLP Admin" });
  const l = await listing(listingId);
  assert.equal(l.creatorBadge, "admin");
  assert.equal((await db.doc("publicProfiles/boss").get()).get("admin"), true);
  await commentOnListing(db, boss, { listingId, text: "Welcome!" });
  await commentOnListing(db, bea, { listingId, text: "Thanks" });
  const comments = (await db.collection(`workshop/${listingId}/comments`).get()).docs.map((d) => d.data());
  assert.deepEqual(comments.map((c) => c.badge ?? null).sort(), ["admin", null]);
});

test("forks: a new listing made from another says so, credits both, and counts on the original; creators can switch forks off", async () => {
  const { listingId: original } = await publish(ada, pkg({ npcs: { a: thug() } }));
  const fork = await publish(bea, pkg({ npcs: { a: thug("Thumb Capo") } }), { publicName: "Bea", title: "Capo remix", forkOf: original });
  assert.equal(fork.state, "pending");
  await moderate(db, boss, { action: "approve", listingId: fork.listingId, n: 1 });
  const l = await listing(fork.listingId);
  assert.deepEqual(l.forkOf, { listingId: original, title: "Thugs of District 23", creatorName: "Ada" });
  assert.equal((await listing(original)).forks, 1);
  // Copies added from the fork credit Bea, then Ada.
  await addToGame(db, bucket, gm, { listingId: fork.listingId, gameId: "g1" });
  const [copy] = (await db.collection("games/g1/enemies").get()).docs.map((d) => d.data());
  assert.equal(copy.credit, "From the Workshop, by Bea · CC BY-NC 4.0 · forked from Thugs of District 23 by Ada");
  // A new version of the fork keeps where it came from and doesn't count again.
  await publish(bea, pkg({ npcs: { a: thug("Capo II") } }), { publicName: "Bea", listingId: fork.listingId, forkOf: original });
  assert.equal((await listing(original)).forks, 1);
  assert.equal((await listing(fork.listingId)).forkOf?.listingId, original);
  // Your own listing isn't forked; switched off, nobody forks it.
  await assert.rejects(publish(ada, pkg({ npcs: { a: thug() } }), { forkOf: original }), /your own listing/);
  await assert.rejects(updateListing(db, bucket, bea, { listingId: original, allowForks: false }), /Only its creator/);
  await updateListing(db, bucket, ada, { listingId: original, allowForks: false });
  assert.equal((await listing(original)).allowForks, false);
  await assert.rejects(publish(bea, pkg({ npcs: { a: thug() } }), { publicName: "Bea", forkOf: original }), /doesn't allow forks/);
});

test("collections bundle other people's listings with credit, go through approval, and can't be added as a package", async () => {
  const { listingId: a } = await publish(ada, pkg({ npcs: { a: thug() } }));
  const { listingId: b } = await publish(ada, pkg({ npcs: { a: thug("Capo") } }), { title: "Capo" });
  const form = { title: "District 23 starter", description: "Everything for a first night.", tags: "starter", publicName: "Bea", agree: true };
  await assert.rejects(publishCollection(db, bea, { ...form, entries: [] }), /at least one/);
  await assert.rejects(publishCollection(db, bea, { ...form, agree: false, entries: [a] }), /Confirm/);
  const made = await publishCollection(db, bea, { ...form, entries: [a, b, a, "../x"] });
  assert.equal(made.state, "pending");
  let l = await listing(made.listingId);
  assert.equal(l.type, "collection");
  assert.equal(l.visible, false);
  await moderate(db, boss, { action: "approve", listingId: made.listingId, n: 1 });
  l = await listing(made.listingId);
  assert.equal(l.visible, true);
  assert.equal(l.summary, "2 listings");
  assert.deepEqual(l.collection, [
    { listingId: a, title: "Thugs of District 23", creatorName: "Ada", type: "npc" },
    { listingId: b, title: "Capo", creatorName: "Ada", type: "npc" },
  ]);
  // Only its creator changes it, and a new version waits for approval again.
  await assert.rejects(publishCollection(db, ada, { ...form, listingId: made.listingId, entries: [a] }), /Only its creator/);
  await publishCollection(db, bea, { ...form, listingId: made.listingId, entries: [b] });
  l = await listing(made.listingId);
  assert.equal(l.collection?.length, 2, "the public version stays until the new one is approved");
  // No collections inside collections, no hidden listings, and nothing to add as a package.
  await assert.rejects(publishCollection(db, bea, { ...form, entries: [made.listingId] }), /can't hold another collection/);
  await moderate(db, boss, { action: "hide", listingId: b });
  await assert.rejects(publishCollection(db, bea, { ...form, entries: [b] }), /isn't available/);
  await assert.rejects(addToGame(db, bucket, gm, { listingId: made.listingId, gameId: "g1" }), /add the listings in it/);
  await assert.rejects(publish(bea, pkg({ npcs: { a: thug() } }), { publicName: "Bea", type: "collection" }), /doesn't hold a collection/);
});

test("publishing stores a small preview for the card: on the version, on the listing once it's public, and not on versions whose package is gone", async () => {
  await db.doc("publicProfiles/ada").set({ trusted: false }, { merge: true });
  const first = await publish(ada, pkg({ npcs: { a: thug() }, effects: { eCharge: charge } }));
  let l = await listing(first.listingId);
  assert.equal(l.versions[0].preview?.kind, "characters");
  // Not shown until approved.
  assert.equal(l.preview, undefined);
  await moderate(db, boss, { action: "approve", listingId: first.listingId, n: 1 });
  l = await listing(first.listingId);
  assert.equal(l.preview?.kind, "characters");
  if (l.preview?.kind === "characters") assert.equal(l.preview.characters[0].name, "Thumb Soldato");
  // The package's own pictures stay out of the listing document.
  assert.equal(JSON.stringify(l.preview).includes("solp-file"), false);

  // Trusted: each new version replaces the preview; the old versions drop theirs with their package.
  await moderate(db, boss, { action: "trust", uid: "ada" });
  await publish(ada, pkg({ npcs: { a: thug("Capo") } }), { listingId: first.listingId });
  await publish(ada, pkg({ npcs: { a: thug("Boss") } }), { listingId: first.listingId });
  l = await listing(first.listingId);
  assert.equal(l.version, 3);
  if (l.preview?.kind === "characters") assert.equal(l.preview.characters[0].name, "Boss");
  assert.deepEqual(
    l.versions.map((v) => !!v.preview),
    [false, false, true],
  );

  // Every kind of preview is something Firestore keeps (a map's walls, a VFX's layers, an item's Page).
  const map = { id: "m", name: "Warehouse", width: 10, height: 8, tokens: {}, positions: {}, walls: [{ id: "w", x1: 0, y1: 0, x2: 10, y2: 0 }] };
  const tool = { ...blankTemplate("tool"), name: "Flashbang", page: { id: "p", name: "Flash", kind: "basic" as const, cost: 1, type: "melee" as const, effect: "", dice: [blankDice()] } };
  for (const [type, contents] of [
    ["map", { maps: { m: map } }],
    ["vfx", { vfx: { v: VFX_TEMPLATES[0].make() } }],
    ["item", { items: { i: tool } }],
    ["effect", { effects: { eCharge: charge } }],
  ] as const) {
    const { listingId } = await publish(ada, pkg(contents as SolpPackage["contents"]), { type, title: `A ${type}` });
    assert.equal((await listing(listingId)).preview?.kind, { map: "map", vfx: "vfx", item: "items", effect: "effects" }[type]);
  }
});

test("pictures still linked into the publisher's game are packed by the function (the browser can't read them), and give a thumbnail", async () => {
  const link = (path: string) => `http://127.0.0.1:9199/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=t`;
  await bucket.file("games/g1/assets/portrait.png").save(Buffer.from(PNG), { contentType: "image/png" });
  await bucket.file("games/g1/users/p1/art.png").save(Buffer.from(PNG), { contentType: "image/png" });
  // p1 plays in g1: both the GM's picture and their own are packed; the same picture twice is packed once.
  const npc = (name: string) => normalizeNpc({ ...blankNpc(), name, portrait: link("games/g1/assets/portrait.png") });
  const item = cleanTemplate({ name: "Charm", description: "", kind: "item", stacking: false, maxStack: 1, image: link("games/g1/users/p1/art.png") })!;
  const contents = { npcs: { a: npc("Linked"), b: npc("Linked twin") }, items: { i: item } };
  const { listingId } = await publishListing(db, bucket, p1, form(await upload(p1, zip(pkg(contents), {})), { publicName: "P1" }));
  const l = await listing(listingId);
  const v = l.versions[0];
  const [pkgFile] = await bucket.file(`workshop/${listingId}/${v.n}/package.solp`).download();
  const { unzipSync, strFromU8 } = await import("fflate");
  const all = unzipSync(new Uint8Array(pkgFile));
  const kept = JSON.parse(strFromU8(all["package.json"])) as SolpPackage;
  assert.ok(!JSON.stringify(kept.contents).includes("/v0/b/"), "no links left in the package");
  assert.equal(Object.keys(all).filter((k) => k.startsWith("files/")).length, 2);
  assert.ok(v.thumb, "a small picture became the thumbnail");

  // A picture from a game the publisher isn't in stays a link, which is refused.
  await db.doc("games/g3").set({ name: "G3", gmId: "bea", memberIds: ["bea"], members: {}, createdAt: 1 });
  await bucket.file("games/g3/assets/secret.png").save(Buffer.from(PNG), { contentType: "image/png" });
  const spy = normalizeNpc({ ...blankNpc(), name: "Spy", portrait: link("games/g3/assets/secret.png") });
  await assert.rejects(publishListing(db, bucket, ada, form(await upload(ada, zip(pkg({ npcs: { a: spy } }), {})))), /still links into your game/);
});

test("Weapons & Armor listings: published with subtypes for browse, added to the game's Equipment library", async () => {
  const { cleanLibraryEquipment } = await import("../shared/equipmentLibrary.ts");
  const { blankWeapon } = await import("../shared/ruleset.ts");
  const sword = cleanLibraryEquipment({ ...blankWeapon(), id: "sw", name: "Zweihander", passives: [{ id: "pa", name: "Charged", cost: 1, description: "", effectId: "eCharge" }] }, 1);
  const { listingId } = await publish(ada, pkg({ equipment: { sw: sword }, effects: { eCharge: charge } }), { type: "equipment" }, {});
  const l = await listing(listingId);
  assert.equal(l.type, "equipment");
  assert.deepEqual(l.subtypes, ["weapon"]);
  assert.equal(l.preview?.kind, "equipment");
  await addToGame(db, bucket, gm, { listingId, gameId: "g1" });
  const [eq] = (await db.collection("games/g1/equipment").get()).docs;
  assert.equal(eq.get("name"), "Zweihander");
  assert.equal(eq.get("id"), eq.id);
  const [ef] = (await db.collection("games/g1/effects").get()).docs;
  assert.equal(eq.get("passives")[0].effectId, ef.id);

  // Effects listings record which kinds they hold.
  const fx = await publish(ada, pkg({ effects: { eCharge: charge, d: cleanEffect({ name: "Glimpse", kind: "die" }) } }), { type: "effect" }, {});
  assert.deepEqual((await listing(fx.listingId)).subtypes, ["passive", "die"]);
});

// ---- Reusing what a game has, and listings that require others (shared/dedupe.ts) ----

const RENDING = "rendingPassive000000001";
const BLEED = "bleedStatus000000000001";
const rendingFx = () =>
  cleanEffect({ name: "Rending", kind: "passive", rules: [{ when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: BLEED }] }] });
const bleedFx = () => cleanEffect({ name: "Bleed", kind: "status", decay: "halfAtTurnEnd", rules: [] });
const axeLike = (name: string) => ({
  id: `${name.toLowerCase()}Weapon000000000001`.slice(0, 24),
  name,
  kind: "weapon",
  rank: 9,
  hands: 1,
  category: "melee",
  property: "medium",
  style: "",
  offensiveType: "slash",
  passives: [{ id: "ps1", name: "Rending", cost: 1, description: "", effectId: RENDING }],
  pages: [],
});
const effectsIn = async (gameId: string) => (await db.collection(`games/${gameId}/effects`).get()).docs.map((d) => ({ id: d.id, ...d.data() }) as { id: string; name: string });
const record = async (gameId: string) => (await db.doc(`games/${gameId}/gm/workshop`).get()).data() ?? {};

test("two listings sharing a Passive add it once; adding a listing again reuses its pictures and things instead of copying them", async () => {
  const a = await publish(ada, pkg({ equipment: { [axeLike("Sword").id]: axeLike("Sword") as never }, effects: { [RENDING]: rendingFx(), [BLEED]: bleedFx() } }), { type: "equipment" }, {});
  const b = await publish(ada, pkg({ equipment: { [axeLike("Axe").id]: axeLike("Axe") as never }, effects: { [RENDING]: rendingFx(), [BLEED]: bleedFx() } }), { type: "equipment" }, {});
  await addToGame(db, bucket, gm, { listingId: a.listingId, gameId: "g1" });
  const look = await addToGame(db, bucket, gm, { listingId: b.listingId, gameId: "g1", dryRun: true });
  assert.deepEqual(look.clashes, []);
  assert.deepEqual(look.reused!.map((r) => r.name).sort(), ["Bleed", "Rending"]);
  const added = await addToGame(db, bucket, gm, { listingId: b.listingId, gameId: "g1" });
  assert.deepEqual(added.counts, { added: 1, replaced: 0, skipped: 0, reused: 2 });
  const fx = await effectsIn("g1");
  assert.deepEqual(fx.map((e) => e.name).sort(), ["Bleed", "Rending"]);
  const rending = fx.find((e) => e.name === "Rending")!.id;
  const weapons = (await db.collection("games/g1/equipment").get()).docs.map((d) => d.data());
  assert.deepEqual(weapons.map((w) => w.passives[0].effectId), [rending, rending]);
  // The origin record says where each came from.
  const origins = (await record("g1")).origins;
  assert.equal(origins[RENDING].id, rending);
  assert.equal(origins[RENDING].listing, a.listingId);

  // A character with a portrait, added twice: the second add writes nothing new and uploads no picture.
  const npcId = "thugCharacter0000000001";
  const c = await publish(ada, pkg({ npcs: { [npcId]: thug() }, effects: { eCharge: charge } }));
  await addToGame(db, bucket, gm, { listingId: c.listingId, gameId: "g1" });
  const again = await addToGame(db, bucket, gm, { listingId: c.listingId, gameId: "g1" });
  assert.equal(again.counts!.added, 0);
  assert.equal((await db.collection("games/g1/enemies").get()).size, 1);
  const [stored] = await bucket.getFiles({ prefix: "games/g1/assets/imports/" });
  assert.equal(stored.length, 1, "one portrait, not two");

  // Collections' Add all reuses too: nothing forces Keep both any more.
  const had = (await effectsIn("g1")).length;
  await addToGame(db, bucket, gm, { listingId: a.listingId, gameId: "g1" });
  assert.equal((await effectsIn("g1")).length, had);
});

test("a new version re-added suggests Update for what its creator changed, and Update writes over the same copy", async () => {
  const v1 = pkg({ effects: { [RENDING]: rendingFx(), [BLEED]: bleedFx() } });
  const { listingId } = await publish(ada, v1, { type: "effect" }, {});
  await addToGame(db, bucket, gm, { listingId, gameId: "g1" });
  const before = await effectsIn("g1");
  await publish(ada, pkg({ effects: { [RENDING]: rendingFx(), [BLEED]: { ...bleedFx(), maxStacks: 5 } } }), { listingId, type: "effect" }, {});
  const look = await addToGame(db, bucket, gm, { listingId, gameId: "g1", dryRun: true });
  assert.deepEqual(look.clashes.map((c) => [c.name, c.reason, c.suggest]), [["Bleed", "update", "replace"]], "Rending itself didn't change");
  await addToGame(db, bucket, gm, { listingId, gameId: "g1" });
  const after = await effectsIn("g1");
  assert.deepEqual(after.map((e) => e.id).sort(), before.map((e) => e.id).sort(), "no new copies");
  assert.equal((after.find((e) => e.name === "Bleed") as unknown as { maxStacks: number }).maxStacks, 5);
});

test("required listings: publishing leaves out what comes from a required listing, and adding brings that listing first", async () => {
  // Ada makes a Passive pack in her game and publishes it from there.
  await db.doc("games/gA").set({ name: "Ada's", gmId: "ada", memberIds: ["ada"], members: {}, createdAt: 1, settings: {} });
  const packContents = { effects: { [RENDING]: rendingFx(), [BLEED]: bleedFx() } };
  const pack = await publish(ada, pkg(packContents), { type: "effect", gameId: "gA" }, {});
  const origins = (await record("gA")).origins;
  assert.deepEqual(Object.keys(origins).sort(), [BLEED, RENDING].sort());
  assert.equal(origins[RENDING].listing, pack.listingId, "her own things now come with the pack");
  // Then weapons that use it, requiring the pack.
  const axe = axeLike("Axe");
  const axes = await publish(ada, pkg({ equipment: { [axe.id]: axe as never }, ...packContents }), { type: "equipment", gameId: "gA", requires: [pack.listingId] }, {});
  const l = await listing(axes.listingId);
  assert.deepEqual(l.versions[0].requires, [{ listingId: pack.listingId, title: "Thugs of District 23", creatorName: "Ada" }]);
  assert.equal(l.summary, "1 weapon or armor", "the pack's effects aren't in it");
  // A GM adds the weapons: the pack comes first, and the Axe uses its Rending.
  const look = await addToGame(db, bucket, gm, { listingId: axes.listingId, gameId: "g1", dryRun: true });
  assert.deepEqual(look.needs, [{ listingId: pack.listingId, title: "Thugs of District 23", again: false }]);
  await addToGame(db, bucket, gm, { listingId: axes.listingId, gameId: "g1" });
  const fx = await effectsIn("g1");
  assert.deepEqual(fx.map((e) => e.name).sort(), ["Bleed", "Rending"]);
  const [weapon] = (await db.collection("games/g1/equipment").get()).docs.map((d) => d.data());
  assert.equal(weapon.passives[0].effectId, fx.find((e) => e.name === "Rending")!.id);
  assert.ok((await record("g1")).added[pack.listingId], "the pack counts as added");
  // Adding the weapons again needs nothing more.
  assert.deepEqual((await addToGame(db, bucket, gm, { listingId: axes.listingId, gameId: "g1", dryRun: true })).needs, []);
  // The GM deletes the Rending: adding again brings the pack again for it.
  await db.doc(`games/g1/effects/${fx.find((e) => e.name === "Rending")!.id}`).delete();
  assert.deepEqual((await addToGame(db, bucket, gm, { listingId: axes.listingId, gameId: "g1", dryRun: true })).needs!.map((n) => n.again), [true]);

  // Something Ada changed since the pack goes in the weapons after all, keeping where it came from.
  const changed = await publish(ada, pkg({ equipment: { [axe.id]: axe as never }, effects: { [RENDING]: rendingFx(), [BLEED]: { ...bleedFx(), maxStacks: 3 } } }), { type: "equipment", gameId: "gA", requires: [pack.listingId] }, {});
  assert.equal((await listing(changed.listingId)).summary, "1 weapon or armor, 1 effect");

  // A listing whose required listing is gone can't be added.
  await updateListing(db, bucket, ada, { listingId: pack.listingId, delete: true });
  await assert.rejects(addToGame(db, bucket, p1, { listingId: axes.listingId, gameId: "g2" }), /isn't available any more/);
  // Requiring a listing that's gone is refused when publishing.
  await assert.rejects(publish(ada, pkg({ equipment: { [axe.id]: axe as never }, ...packContents }), { type: "equipment", gameId: "gA", requires: [pack.listingId] }, {}), /isn't available/);
});

test("a listing can also show under other kinds it holds: on its version, and on the listing once public", async () => {
  await db.doc("publicProfiles/ada").set({ trusted: false }, { merge: true });
  const axe = { ...axeLike("Axe"), passives: [] };
  const contents = { equipment: { [axe.id]: axe as never }, effects: { [RENDING]: rendingFx() } };
  const { listingId } = await publish(ada, pkg(contents), { type: "equipment", sections: ["effect", "map", "equipment"] }, {});
  let l = await listing(listingId);
  assert.deepEqual(l.versions[0].sections, ["effect", "effect:passive"], "only kinds it holds, with their subtypes");
  assert.equal(l.sections, undefined, "not in browse until it's approved");
  await moderate(db, boss, { action: "approve", listingId, n: 1 });
  l = await listing(listingId);
  assert.deepEqual(l.sections, ["effect", "effect:passive"]);
  // A new version without them takes it out of those sections.
  await moderate(db, boss, { action: "trust", uid: "ada" });
  await publish(ada, pkg(contents), { listingId, type: "equipment" }, {});
  assert.equal((await listing(listingId)).sections, undefined);
});
