// The GM removing a player (the removePlayer Cloud Function's work), run against the emulators.
// Run with `npm run test:rules`.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";
import { handOverGame, removePlayerAsGm, setGameRole } from "../functions/src/removePlayer.ts";

// firebase-admin lives with the functions.
const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app") as typeof import("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage") as typeof import("firebase-admin/storage");

let db: import("firebase-admin/firestore").Firestore;
let bucket: ReturnType<ReturnType<typeof getStorage>["bucket"]>;

before(() => {
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  process.env.FIREBASE_STORAGE_EMULATOR_HOST ??= "127.0.0.1:9199";
  const app = initializeApp({ projectId: "demo-solp", storageBucket: "demo-solp.appspot.com" }, "removePlayerTest");
  db = getFirestore(app);
  bucket = getStorage(app).bucket();
});

const png = (path: string) => bucket.file(path).save(Buffer.from("png"), { contentType: "image/png" });

beforeEach(async () => {
  await db.recursiveDelete(db.collection("games"));
  await db.recursiveDelete(db.collection("inviteCodes"));
  await bucket.deleteFiles({ prefix: "games/" });
  const game = db.doc("games/g");
  await game.set({
    name: "Backstreets",
    gmId: "gm",
    memberIds: ["gm", "p1", "p2"],
    members: { gm: { displayName: "GM", role: "gm" }, p1: { displayName: "Ann", role: "player" }, p2: { displayName: "Bo", role: "player" } },
    createdAt: 1,
  });
  await game.collection("characters").doc("p1").set({ ownerId: "p1", rank: 9 });
  await game.collection("characters").doc("p2").set({ ownerId: "p2", rank: 9 });
  await game.collection("items").doc("approved").set({ name: "Knife", createdBy: "p1" });
  await game.collection("items").doc("pending").set({ name: "Shiv", createdBy: "p1", pending: true });
  await game.collection("items").doc("bos").set({ name: "Bat", createdBy: "p2" });
  await game.collection("items").doc("gms").set({ name: "Sword" });
  await game.collection("effects").doc("approved").set({ name: "Burn", createdBy: "p1", approved: true });
  await game.collection("effects").doc("draft").set({ name: "Bleed", createdBy: "p1", approved: false });
  await game.collection("signals").doc("s1").set({ uid: "p1", sessionId: "x", offer: "sdp", createdAt: 1 });
  await game.collection("signals").doc("s2").set({ uid: "p2", sessionId: "x", offer: "sdp", createdAt: 1 });
  await png("games/g/users/p1/portrait/a.png");
  await png("games/g/users/p1/art/b.png");
  await png("games/g/users/p2/portrait/c.png");
  await png("games/g/assets/maps/m.png");
  await game.collection("gm").doc("meta").set({ inviteCode: "OLDONE" });
  await db.doc("inviteCodes/OLDONE").set({ gameId: "g" });
});

const exists = async (path: string) => (await db.doc(path).get()).exists;
const files = async (prefix: string) => (await bucket.getFiles({ prefix }))[0].length;

test("removing a player deletes their place, sheet, items, effects and images", async () => {
  await removePlayerAsGm(db, bucket, "gm", "g", "p1");
  const game = (await db.doc("games/g").get()).data()!;
  assert.deepEqual(game.memberIds, ["gm", "p2"]);
  assert.deepEqual(Object.keys(game.members).sort(), ["gm", "p2"]);
  for (const path of ["characters/p1", "items/approved", "items/pending", "effects/approved", "effects/draft", "signals/s1"]) {
    assert.equal(await exists(`games/g/${path}`), false, path);
  }
  assert.equal(await files("games/g/users/p1/"), 0);
});

test("everyone else's things stay", async () => {
  await removePlayerAsGm(db, bucket, "gm", "g", "p1");
  for (const path of ["characters/p2", "items/bos", "items/gms", "signals/s2"]) assert.ok(await exists(`games/g/${path}`), path);
  assert.equal(await files("games/g/users/p2/"), 1);
  assert.equal(await files("games/g/assets/"), 1);
});

test("only the GM removes players, and never themselves", async () => {
  await assert.rejects(removePlayerAsGm(db, bucket, "p2", "g", "p1"), { code: "permission-denied" });
  await assert.rejects(removePlayerAsGm(db, bucket, "gm", "g", "gm"), { code: "invalid-argument" });
  await assert.rejects(removePlayerAsGm(db, bucket, "gm", "nope", "p1"), { code: "not-found" });
  await assert.rejects(removePlayerAsGm(db, bucket, "gm", "g/../x", "p1"), { code: "invalid-argument" });
  assert.ok(await exists("games/g/characters/p1"));
  assert.equal(await files("games/g/users/p1/"), 2);
});

test("a player leaves on their own: what the GM approved stays with the game", async () => {
  await removePlayerAsGm(db, bucket, "p1", "g", "p1");
  const game = (await db.doc("games/g").get()).data()!;
  assert.deepEqual(game.memberIds, ["gm", "p2"]);
  for (const path of ["characters/p1", "items/pending", "effects/draft", "signals/s1"]) assert.equal(await exists(`games/g/${path}`), false, path);
  for (const path of ["items/approved", "effects/approved", "characters/p2"]) assert.ok(await exists(`games/g/${path}`), path);
  // A player can't remove anyone else, and someone outside the game can't "leave" it.
  await assert.rejects(removePlayerAsGm(db, bucket, "p2", "g", "p1"), { code: "permission-denied" });
  await assert.rejects(removePlayerAsGm(db, bucket, "stranger", "g", "stranger"), { code: "permission-denied" });
  // The GM has to hand the game over before leaving it.
  await assert.rejects(removePlayerAsGm(db, bucket, "gm", "g", "gm"), { code: "invalid-argument" });
});

test("the GM hands the game to a player, and stays on as a player", async () => {
  await assert.rejects(handOverGame(db, "p1", "g", "p2"), { code: "permission-denied" });
  await assert.rejects(handOverGame(db, "gm", "g", "stranger"), { code: "invalid-argument" });
  await assert.rejects(handOverGame(db, "gm", "g", "gm"), { code: "invalid-argument" });
  await handOverGame(db, "gm", "g", "p2");
  const game = (await db.doc("games/g").get()).data()!;
  assert.equal(game.gmId, "p2");
  assert.equal(game.members.p2.role, "gm");
  assert.equal(game.members.gm.role, "player");
  assert.equal(game.members.p1.role, "player");
  assert.deepEqual(game.memberIds, ["gm", "p1", "p2"]);
  // Only the new GM can hand it on.
  await assert.rejects(handOverGame(db, "gm", "g", "p1"), { code: "permission-denied" });
});

test("co-GMs: the owner appoints and removes them; a co-GM can step down but not appoint", async () => {
  await assert.rejects(setGameRole(db, "p1", "g", "p2", "gm"), { code: "permission-denied" });
  await setGameRole(db, "gm", "g", "p1", "gm");
  assert.equal((await db.doc("games/g").get()).data()!.members.p1.role, "gm");
  // A co-GM can't make others GMs, change the owner, or demote another GM.
  await assert.rejects(setGameRole(db, "p1", "g", "p2", "gm"), { code: "permission-denied" });
  await assert.rejects(setGameRole(db, "p1", "g", "gm", "player"), { code: "permission-denied" });
  await assert.rejects(setGameRole(db, "gm", "g", "gm", "player"), { code: "permission-denied" });
  await assert.rejects(setGameRole(db, "gm", "g", "stranger", "gm"), { code: "permission-denied" });
  await assert.rejects(setGameRole(db, "stranger", "g", "p1", "player"), { code: "not-found" });
  // A co-GM removes players, but only the owner removes a GM.
  await assert.rejects(removePlayerAsGm(db, bucket, "p1", "g", "gm"), { code: "invalid-argument" });
  await setGameRole(db, "gm", "g", "p2", "gm");
  await assert.rejects(removePlayerAsGm(db, bucket, "p1", "g", "p2"), { code: "permission-denied" });
  // Stepping down.
  await setGameRole(db, "p2", "g", "p2", "player");
  assert.equal((await db.doc("games/g").get()).data()!.members.p2.role, "player");
  await removePlayerAsGm(db, bucket, "p1", "g", "p2");
  assert.deepEqual((await db.doc("games/g").get()).data()!.memberIds, ["gm", "p1"]);
  // The owner makes a co-GM a player again.
  await setGameRole(db, "gm", "g", "p1", "player");
  assert.equal((await db.doc("games/g").get()).data()!.members.p1.role, "player");
});

test("a GM who becomes a player no longer owns the library entries they wrote; the game keeps them", async () => {
  const lib = db.collection("games/g/library");
  await lib.doc("gmNote").set({ kind: "doc", name: "Plot", visibility: "all", createdBy: "gm" });
  await lib.doc("coNote").set({ kind: "doc", name: "Map key", visibility: "all", createdBy: "p1" });
  await lib.doc("p2Note").set({ kind: "doc", name: "Diary", visibility: "all", createdBy: "p2" });
  await setGameRole(db, "gm", "g", "p1", "gm");
  await setGameRole(db, "p1", "g", "p1", "player");
  assert.equal((await lib.doc("coNote").get()).data()!.createdBy, "");
  await handOverGame(db, "gm", "g", "p2");
  assert.equal((await lib.doc("gmNote").get()).data()!.createdBy, "");
  assert.equal((await lib.doc("gmNote").get()).data()!.name, "Plot");
  // The new owner's own entries are still theirs.
  assert.equal((await lib.doc("p2Note").get()).data()!.createdBy, "p2");
});

test("handing over keeps co-GMs as GMs, and the owner can hand the game to a co-GM", async () => {
  await setGameRole(db, "gm", "g", "p1", "gm");
  await handOverGame(db, "gm", "g", "p1");
  let game = (await db.doc("games/g").get()).data()!;
  assert.equal(game.gmId, "p1");
  assert.equal(game.members.gm.role, "player");
  await setGameRole(db, "p1", "g", "p2", "gm");
  await handOverGame(db, "p1", "g", "gm");
  game = (await db.doc("games/g").get()).data()!;
  assert.equal(game.gmId, "gm");
  assert.equal(game.members.p2.role, "gm");
  assert.equal(game.members.p1.role, "player");
  // A co-GM can't hand the game over.
  await assert.rejects(handOverGame(db, "p2", "g", "p1"), { code: "permission-denied" });
});

test("the invite code changes, so the removed player can't rejoin with the old one", async () => {
  const { inviteCode } = await removePlayerAsGm(db, bucket, "gm", "g", "p1");
  assert.match(inviteCode, /^[A-Z0-9]{6}$/);
  assert.notEqual(inviteCode, "OLDONE");
  assert.equal(await exists("inviteCodes/OLDONE"), false);
  assert.deepEqual((await db.doc(`inviteCodes/${inviteCode}`).get()).data(), { gameId: "g" });
  assert.deepEqual((await db.doc("games/g/gm/meta").get()).data(), { inviteCode });
});
