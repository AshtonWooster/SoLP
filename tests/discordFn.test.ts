// The Discord Cloud Functions' work (functions/src/discord.ts), run against the emulators with a
// pretend Discord. Run with `npm run test:rules`.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { before, beforeEach, test } from "node:test";
import { connectDiscord, postDiscord, type Fetch } from "../functions/src/discord.ts";

const require = createRequire(new URL("../functions/package.json", import.meta.url));
const { initializeApp } = require("firebase-admin/app") as typeof import("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore") as typeof import("firebase-admin/firestore");

const GAME = "hook";
const URL_OK = "https://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz_-12";
let db: import("firebase-admin/firestore").Firestore;

/** A pretend Discord: records every request and answers with `status`. */
function discord(status = 200, name = "Session log") {
  const calls: { url: string; method: string; body?: Record<string, unknown> }[] = [];
  const fetchFn: Fetch = async (url, init) => {
    calls.push({ url, method: init.method, ...(init.body ? { body: JSON.parse(init.body) } : {}) });
    return { ok: status < 300, status, headers: { get: () => null }, json: async () => ({ name }) };
  };
  return { calls, fetchFn };
}

before(() => {
  process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
  db = getFirestore(initializeApp({ projectId: "demo-solp" }, "discordTest"));
});

beforeEach(async () => {
  await db.recursiveDelete(db.collection("games"));
  await db.doc(`games/${GAME}`).set({
    name: "The Hollow Court",
    gmId: "gm",
    memberIds: ["gm", "co", "p1"],
    members: { gm: { displayName: "GM", role: "gm" }, co: { displayName: "Co", role: "gm" }, p1: { displayName: "P1", role: "player" } },
    createdAt: 1,
  });
});

const secret = async () => (await db.doc(`games/${GAME}/secret/discord`).get()).data();
const settings = async () => (await db.doc(`games/${GAME}`).get()).data()?.settings?.discord;

test("a co-GM connects a webhook: Discord is checked and gets a test post, the URL is kept secret, and the game shows only its name", async () => {
  const d = discord();
  const out = await connectDiscord(db, d.fetchFn, "co", { gameId: GAME, url: ` ${URL_OK}?thread_id=1 ` }, 5000);
  assert.deepEqual(out, { webhook: "Session log" });
  assert.equal(d.calls[0].method, "GET");
  assert.equal(d.calls[1].method, "POST");
  assert.deepEqual(d.calls[1].body?.allowed_mentions, { parse: [] });
  assert.equal((await secret())?.url, URL_OK);
  assert.deepEqual(await settings(), { connectedAt: 5000, webhook: "Session log" });
  // Nothing of the URL is on the game doc that players read.
  assert.ok(!JSON.stringify((await db.doc(`games/${GAME}`).get()).data()).includes("webhooks"));
});

test("players and strangers can't connect or post; links that aren't Discord webhooks are refused", async () => {
  const d = discord();
  await assert.rejects(connectDiscord(db, d.fetchFn, "p1", { gameId: GAME, url: URL_OK }), /Only a GM/);
  await assert.rejects(connectDiscord(db, d.fetchFn, "stranger", { gameId: GAME, url: URL_OK }), /Only a GM/);
  await assert.rejects(postDiscord(db, d.fetchFn, "p1", { gameId: GAME, post: { event: "start" } }), /Only a GM/);
  await assert.rejects(connectDiscord(db, d.fetchFn, "gm", { gameId: GAME, url: "https://evil.example/api/webhooks/1/2" }), /isn't a Discord webhook/);
  assert.equal(d.calls.length, 0);
  assert.equal(await secret(), undefined);
});

test("a webhook Discord doesn't know isn't kept", async () => {
  const d = discord(404);
  await assert.rejects(connectDiscord(db, d.fetchFn, "gm", { gameId: GAME, url: URL_OK }), /doesn't know/);
  assert.equal(await secret(), undefined);
  assert.equal(await settings(), undefined);
});

test("posts go out only for events the GM turned on, and disconnecting removes the secret", async () => {
  const d = discord();
  // Not connected: nothing posts, even with the event on.
  await db.doc(`games/${GAME}`).update({ "settings.discord.events.start": true });
  assert.deepEqual(await postDiscord(db, d.fetchFn, "gm", { gameId: GAME, post: { event: "start" } }), { posted: false });
  await connectDiscord(db, d.fetchFn, "gm", { gameId: GAME, url: URL_OK });
  d.calls.length = 0;
  // Event off: nothing posts.
  assert.deepEqual(await postDiscord(db, d.fetchFn, "gm", { gameId: GAME, post: { event: "recap", title: "Session 3", body: "We won." } }), { posted: false });
  assert.equal(d.calls.length, 0);
  // Event on: one post, with a link back only to this game.
  const posted = await postDiscord(db, d.fetchFn, "co", { gameId: GAME, post: { event: "start", title: "Session 4" }, link: `https://solp.example/games/${GAME}` });
  assert.deepEqual(posted, { posted: true });
  assert.equal(d.calls.length, 1);
  assert.equal(d.calls[0].url, `${URL_OK}?wait=true`);
  const embed = (d.calls[0].body?.embeds as { title: string; url?: string }[])[0];
  assert.equal(embed.title, "The Hollow Court starts now");
  assert.equal(embed.url, `https://solp.example/games/${GAME}`);
  await postDiscord(db, d.fetchFn, "gm", { gameId: GAME, post: { event: "start" }, link: "https://evil.example/phish" });
  assert.equal((d.calls[1].body?.embeds as { url?: string }[])[0].url, undefined);
  // Disconnecting: the secret goes, and posts stop.
  await connectDiscord(db, d.fetchFn, "gm", { gameId: GAME, url: null });
  assert.equal(await secret(), undefined);
  assert.equal((await settings())?.connectedAt, undefined);
  assert.deepEqual(await postDiscord(db, d.fetchFn, "gm", { gameId: GAME, post: { event: "start" } }), { posted: false });
});
