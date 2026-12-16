// Security rules tests. Run with `npm run test:rules` (starts the emulators for you).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, query, setDoc, updateDoc, where } from "firebase/firestore";
import { deleteObject, getBytes, listAll, ref, uploadBytes } from "firebase/storage";

let env: RulesTestEnvironment;
const GAME = "game1";

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-solp",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host: "127.0.0.1", port: 8080 },
    storage: { rules: readFileSync("storage.rules", "utf8"), host: "127.0.0.1", port: 9199 },
  });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  // Seed a game the way the Cloud Functions would: gm "gm", player "p1"; "stranger" is not in it.
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "games", GAME), {
      name: "Test",
      gmId: "gm",
      memberIds: ["gm", "p1"],
      members: { gm: { displayName: "GM", role: "gm" }, p1: { displayName: "P1", role: "player" } },
      createdAt: 1,
    });
    await setDoc(doc(db, "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] });
    await setDoc(doc(db, "games", GAME, "gm", "meta"), { inviteCode: "ABC123" });
    await setDoc(doc(db, "games", GAME, "gm", "notes"), { tokens: {} });
    await setDoc(doc(db, "inviteCodes", "ABC123"), { gameId: GAME });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test("members can read the game; only the GM reads the saved table; others can't", async () => {
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME)));
  await assertSucceeds(getDoc(doc(as("p1"), "games", GAME)));
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME, "table", "state")));
  // The saved table has what the GM hid from players (hidden tokens, enemies' secrets).
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "table", "state")));
  await assertFails(getDoc(doc(as("stranger"), "games", GAME)));
  await assertFails(getDoc(doc(as("stranger"), "games", GAME, "table", "state")));
  await assertFails(getDoc(doc(anon(), "games", GAME)));
});

test("front page query only works for your own games", async () => {
  await assertSucceeds(getDocs(query(collection(as("p1"), "games"), where("memberIds", "array-contains", "p1"))));
  await assertFails(getDocs(query(collection(as("stranger"), "games"), where("memberIds", "array-contains", "p1"))));
  await assertFails(getDocs(collection(as("p1"), "games")));
});

test("nobody can add members or read invite codes directly, not even the GM; players can't rename games", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { name: "hacked" }));
  for (const uid of ["gm", "p1"]) {
    const db = as(uid);
    await assertFails(updateDoc(doc(db, "games", GAME), { memberIds: ["gm", "p1", "friend"] }));
    await assertFails(deleteDoc(doc(db, "games", GAME)));
    await assertFails(setDoc(doc(db, "games", "newgame"), { gmId: uid, memberIds: [uid] }));
    await assertFails(getDoc(doc(db, "inviteCodes", "ABC123")));
  }
});

test("game settings: only the GM changes them and kicks players; the GM can't be removed or add anyone", async () => {
  const game = (who: string) => doc(as(who), "games", GAME);
  await assertFails(updateDoc(game("p1"), { "settings.playerEdit.stats": false }));
  await assertSucceeds(updateDoc(game("gm"), { "settings.playerEdit.stats": false }));
  await assertFails(updateDoc(game("p1"), { "settings.clearEffectsAfterCombat": true }));
  await assertSucceeds(updateDoc(game("gm"), { "settings.clearEffectsAfterCombat": true }));
  await assertFails(updateDoc(game("p1"), { "settings.statFormulas": { health: "999" } }));
  await assertSucceeds(updateDoc(game("gm"), { "settings.statFormulas": { health: "64 + Rank*16 + Fortitude*10", stagger: "20", sanity: "15", light: "3" } }));
  await assertFails(updateDoc(game("p1"), { memberIds: ["p1"], members: { p1: { displayName: "P1", role: "player" } } }));
  await assertFails(updateDoc(game("gm"), { memberIds: ["p1"] }));
  await assertFails(updateDoc(game("gm"), { "members.friend": { displayName: "F", role: "player" } }));
  await assertFails(updateDoc(game("gm"), { "members.gm.role": "player" }));
  await assertFails(updateDoc(game("gm"), { gmId: "p1" }));
  await assertSucceeds(updateDoc(game("gm"), { memberIds: ["gm"], members: { gm: { displayName: "GM", role: "gm" } } }));
  // Kicked: the player can't read the game or its table any more.
  await assertFails(getDoc(doc(as("p1"), "games", GAME)));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "table", "state")));
});

test("clearing the log: only the GM empties the saved log and stamps the game", async () => {
  const state = (who: string) => doc(as(who), "games", GAME, "table", "state");
  const game = (who: string) => doc(as(who), "games", GAME);
  await assertFails(setDoc(state("p1"), { log: [] }, { merge: true }));
  await assertFails(setDoc(state("stranger"), { log: [] }, { merge: true }));
  await assertFails(updateDoc(game("p1"), { "settings.logClearedAt": 1000 }));
  await assertFails(updateDoc(game("stranger"), { "settings.logClearedAt": 1000 }));
  await assertSucceeds(setDoc(state("gm"), { log: [] }, { merge: true }));
  await assertSucceeds(updateDoc(game("gm"), { "settings.logClearedAt": 1000 }));
  // A game whose table was never saved: clearing makes a table with just an empty log, which the host fills in.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), "games", GAME, "table", "state"));
  });
  await assertSucceeds(setDoc(state("gm"), { log: [] }, { merge: true }));
});

test("renaming a game: only the GM, to a name of 1-60 characters that isn't blank", async () => {
  const game = (who: string) => doc(as(who), "games", GAME);
  await assertFails(updateDoc(game("p1"), { name: "Mine now" }));
  await assertSucceeds(updateDoc(game("gm"), { name: "The Backstreets Job" }));
  await assertFails(updateDoc(game("gm"), { name: "" }));
  await assertFails(updateDoc(game("gm"), { name: "   " }));
  await assertFails(updateDoc(game("gm"), { name: "x".repeat(61) }));
  await assertFails(updateDoc(game("gm"), { name: 42 }));
  await assertSucceeds(updateDoc(game("gm"), { name: "x".repeat(60) }));
  // Renaming goes with other GM changes, but still can't hand the game over.
  await assertFails(updateDoc(game("gm"), { name: "Taken", gmId: "p1" }));
});

test("the game's image: only the GM sets or removes it, as a link to an uploaded image", async () => {
  const game = (who: string) => doc(as(who), "games", GAME);
  const url = "https://firebasestorage.googleapis.com/v0/b/demo-solp.appspot.com/o/games%2Fgame1%2Fassets%2Fcover%2Fa.jpg?alt=media";
  await assertFails(updateDoc(game("p1"), { image: url }));
  await assertFails(updateDoc(game("stranger"), { image: url }));
  // A player changing their own display name can't slip an image in with it.
  await assertFails(updateDoc(game("p1"), { "members.p1.displayName": "Ok", image: url }));
  await assertSucceeds(updateDoc(game("gm"), { image: url }));
  // The emulators serve images over plain http.
  await assertSucceeds(updateDoc(game("gm"), { image: "http://127.0.0.1:9199/v0/b/demo-solp.appspot.com/o/a.jpg" }));
  await assertFails(updateDoc(game("gm"), { image: "javascript:alert(1)" }));
  await assertFails(updateDoc(game("gm"), { image: "" }));
  await assertFails(updateDoc(game("gm"), { image: 42 }));
  await assertFails(updateDoc(game("gm"), { image: "https://x.test/" + "a".repeat(2048) }));
  // Renaming and changing settings still work on a game with an image.
  await assertSucceeds(updateDoc(game("gm"), { name: "With a picture", "settings.statusVfx": true }));
  await assertFails(updateDoc(game("p1"), { image: deleteField() }));
  await assertSucceeds(updateDoc(game("gm"), { image: deleteField() }));
  const after = await getDoc(game("gm"));
  assert.equal(after.data()?.image, undefined);
});

test("game description: only the GM sets it, a string of up to 500 characters", async () => {
  const game = (who: string) => doc(as(who), "games", GAME);
  await assertSucceeds(updateDoc(game("gm"), { description: "A grim city.\n\nFridays." }));
  await assertSucceeds(updateDoc(game("gm"), { description: "x".repeat(500) }));
  await assertFails(updateDoc(game("gm"), { description: "x".repeat(501) }));
  await assertFails(updateDoc(game("gm"), { description: 7 }));
  await assertFails(updateDoc(game("p1"), { description: "Mine now" }));
  await assertSucceeds(updateDoc(game("gm"), { description: deleteField() }));
});

test("account settings: you set your own display name and theme, within limits", async () => {
  const me = doc(as("p1"), "users", "p1");
  await assertSucceeds(setDoc(me, { displayName: "P1", email: "p1@x.test" }));
  await assertSucceeds(updateDoc(me, { theme: "library" }));
  await assertSucceeds(updateDoc(me, { theme: "reception", displayName: "Renamed" }));
  for (const theme of ["facility", "limbus", "backstreets", "daylight", "classic"]) await assertSucceeds(updateDoc(me, { theme }));
  await assertFails(updateDoc(me, { theme: "neon" }));
  // Motion and feedback switches: only the known ones, each on or off.
  await assertSucceeds(updateDoc(me, { prefs: { reduceMotion: true, roundCard: false, ambient: false, vibrate: true } }));
  await assertSucceeds(updateDoc(me, { prefs: { vibrate: true } }));
  await assertSucceeds(updateDoc(me, { prefs: { railLabels: true } }));
  await assertSucceeds(updateDoc(me, { prefs: { largeText: true, colorblind: true } }));
  // The Campaign library's layout: Shelves (off) or the Card catalog (on).
  await assertSucceeds(updateDoc(me, { prefs: { libraryCards: true } }));
  await assertFails(updateDoc(me, { prefs: { libraryCards: "cards" } }));
  await assertSucceeds(updateDoc(me, { prefs: { rankUpCard: false } }));
  await assertFails(updateDoc(me, { prefs: { rankUpCard: 1 } }));
  // E.G.O. cinematics and Marks on the map, each person's own since they left Game settings.
  await assertSucceeds(updateDoc(me, { prefs: { egoCinematics: false, mapMarks: false } }));
  await assertFails(updateDoc(me, { prefs: { egoCinematics: "off" } }));
  await assertFails(updateDoc(me, { prefs: { mapMarks: 0 } }));
  // Advanced clash details (the Passives panel's "Matters now"): on or off only.
  await assertSucceeds(updateDoc(me, { prefs: { clashDetails: true } }));
  await assertFails(updateDoc(me, { prefs: { clashDetails: "yes" } }));
  // Roll your own dice and the round summary card: on or off only.
  await assertSucceeds(updateDoc(me, { prefs: { ownDice: true, roundSummary: false } }));
  await assertFails(updateDoc(me, { prefs: { ownDice: "yes" } }));
  await assertFails(updateDoc(me, { prefs: { roundSummary: 1 } }));
  await assertSucceeds(updateDoc(me, { prefs: { showEmotes: false } }));
  await assertFails(updateDoc(me, { prefs: { showEmotes: "no" } }));
  await assertFails(updateDoc(me, { prefs: { largeText: "big" } }));
  await assertFails(updateDoc(me, { prefs: { railLabels: "on" } }));
  await assertFails(updateDoc(me, { prefs: { vibrate: "yes" } }));
  await assertFails(updateDoc(me, { prefs: { confetti: true } }));
  await assertFails(updateDoc(me, { prefs: "all" }));
  await assertFails(updateDoc(me, { displayName: "" }));
  await assertFails(updateDoc(me, { displayName: "x".repeat(33) }));
  await assertFails(updateDoc(me, { admin: true }));
  // The retired hidden-games list: saved profiles that hold one can still save.
  await assertSucceeds(updateDoc(me, { hiddenGames: ["g1", "g2"] }));
  await assertSucceeds(updateDoc(me, { hiddenGames: [] }));
  await assertFails(updateDoc(me, { hiddenGames: "g1" }));
  await assertFails(updateDoc(me, { hiddenGames: Array.from({ length: 201 }, (_, i) => `g${i}`) }));
  await assertFails(setDoc(doc(as("p2"), "users", "p1"), { displayName: "Hijack", email: "p1@x.test", theme: "library" }));
  await assertFails(getDoc(doc(as("gm"), "users", "p1")));
  // Deleting an account goes through deleteAccount (functions/src), never straight from a browser.
  await assertFails(deleteDoc(doc(as("p2"), "users", "p1")));
  await assertFails(deleteDoc(me));
});

test("a member renames only themselves in a game, and can't change roles or anyone else", async () => {
  const game = (who: string) => doc(as(who), "games", GAME);
  await assertSucceeds(updateDoc(game("p1"), { "members.p1.displayName": "New name" }));
  await assertSucceeds(updateDoc(game("gm"), { "members.gm.displayName": "Arbiter" }));
  await assertFails(updateDoc(game("p1"), { "members.gm.displayName": "Pwned" }));
  await assertFails(updateDoc(game("p1"), { "members.p1.role": "gm" }));
  await assertFails(updateDoc(game("p1"), { "members.p1.displayName": "" }));
  await assertFails(updateDoc(game("p1"), { "members.p1.displayName": "x".repeat(33) }));
  await assertFails(updateDoc(game("p1"), { "members.p1": { displayName: "P1", role: "player", extra: 1 } }));
  await assertFails(updateDoc(game("p1"), { "members.p1.displayName": "Ok", name: "hacked" }));
  await assertFails(updateDoc(game("stranger"), { "members.stranger.displayName": "Hi" }));
});

test("on sheet parts needing approval, players only propose changes; the GM applies them", async () => {
  const sheet = { ownerId: "p1", name: "Roland", rank: 9, primary: { justice: 0 }, secondary: {}, inventory: { items: [] }, ahn: 0, augment: { name: "" }, proficiencies: [], weapons: [], armor: null, deck: [], ego: [] };
  const ref = (who: string) => doc(as(who), "games", GAME, "characters", "p1");
  await assertSucceeds(setDoc(ref("p1"), sheet));
  await env.withSecurityRulesDisabled((ctx) =>
    updateDoc(doc(ctx.firestore(), "games", GAME), { settings: { playerEdit: { stats: false, inventory: false, augment: false, equipment: false } } }),
  );
  await assertFails(updateDoc(ref("p1"), { "primary.justice": 3 }));
  await assertFails(updateDoc(ref("p1"), { ahn: 500 }));
  await assertFails(updateDoc(ref("p1"), { "inventory.items": [{ id: "x" }] }));
  await assertFails(updateDoc(ref("p1"), { "augment.name": "Gloves" }));
  await assertFails(updateDoc(ref("p1"), { weapons: [{ id: "w" }] }));
  await assertFails(updateDoc(ref("p1"), { deck: [{ pageId: "a", copies: 1 }] }));
  // The player's changes wait in pendingEdits; a full save that leaves those parts as they are still works.
  await assertSucceeds(updateDoc(ref("p1"), { "pendingEdits.stats": { primary: { justice: 3 } }, "pendingEdits.inventory": { ahn: 500 } }));
  await assertSucceeds(setDoc(ref("p1"), { ...sheet, name: "Roland again", pendingEdits: { stats: { primary: { justice: 3 } } } }));
  await assertSucceeds(updateDoc(ref("p1"), { name: "Roland the Black Silence" }));
  // Switching Ammo from the inventory never waits for approval, even with the inventory locked.
  await assertSucceeds(updateDoc(ref("p1"), { loadedAmmo: "bullets" }));
  // Keeping their character out of Discord posts never waits for approval either.
  await assertSucceeds(updateDoc(ref("p1"), { discordQuiet: true }));
  // The GM approves: the change takes effect and the proposal goes.
  await assertSucceeds(updateDoc(ref("gm"), { "primary.justice": 3, pendingEdits: deleteField() }));
  // On (the default), players change those parts directly.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playerEdit.stats": true }));
  await assertSucceeds(updateDoc(ref("p1"), { "primary.justice": 4 }));
  await assertFails(updateDoc(ref("p1"), { ahn: 1 }));
});

test("a player's new sheet starts blank in the parts the GM approves, so deleting it can't skip approval", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "characters", "p1");
  const blank = {
    ownerId: "p1", name: "Roland", rank: 9,
    primary: { fortitude: 0, prudence: 0, justice: 0, temperance: 0 }, secondary: { speed: 0 },
    proficiencies: [], augment: { name: "", description: "", passives: [] }, weapons: [], armor: null,
    ahn: 0, inventory: { slotCount: 9, items: [], trinket: null }, deck: [], ego: [],
  };
  const lock = (playerEdit: Record<string, boolean>) =>
    env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { settings: { playerEdit } }));
  // Default (all parts free): a new sheet can start with anything, as before.
  await assertSucceeds(setDoc(ref("p1"), { ...blank, primary: { justice: 5 }, ahn: 900, deck: [{ pageId: "a", copies: 12 }] }));
  await assertSucceeds(deleteDoc(ref("p1")));
  await lock({ stats: false, inventory: false, augment: false, equipment: false });
  await assertFails(setDoc(ref("p1"), { ...blank, primary: { ...blank.primary, justice: 5 } }));
  await assertFails(setDoc(ref("p1"), { ...blank, secondary: { speed: 3 } }));
  await assertFails(setDoc(ref("p1"), { ...blank, ahn: 900 }));
  await assertFails(setDoc(ref("p1"), { ...blank, inventory: { slotCount: 40, items: [], trinket: null } }));
  await assertFails(setDoc(ref("p1"), { ...blank, inventory: { slotCount: 9, items: [{ id: "x" }], trinket: null } }));
  await assertFails(setDoc(ref("p1"), { ...blank, augment: { name: "Gloves", description: "", passives: [] } }));
  await assertFails(setDoc(ref("p1"), { ...blank, proficiencies: [{ id: "p" }] }));
  await assertFails(setDoc(ref("p1"), { ...blank, weapons: [{ id: "w" }] }));
  await assertFails(setDoc(ref("p1"), { ...blank, armor: { id: "a" } }));
  await assertFails(setDoc(ref("p1"), { ...blank, deck: [{ pageId: "a", copies: 12 }] }));
  await assertFails(setDoc(ref("p1"), { ...blank, ego: [{ id: "e" }] }));
  // A blank sheet (or one leaving those parts out) is fine, and the free parts can be filled in.
  await assertSucceeds(setDoc(ref("p1"), { ...blank, name: "Roland", details: { age: "30" } }));
  await assertSucceeds(deleteDoc(ref("p1")));
  await assertSucceeds(setDoc(ref("p1"), { ownerId: "p1", name: "Roland", rank: 9 }));
  await assertSucceeds(deleteDoc(ref("p1")));
  // Only the locked parts must start blank.
  await lock({ stats: false });
  await assertFails(setDoc(ref("p1"), { ...blank, primary: { ...blank.primary, justice: 5 } }));
  await assertSucceeds(setDoc(ref("p1"), { ...blank, ahn: 900, weapons: [{ id: "w" }] }));
});

test("a sheet made during combat starts with an empty Combat Deck", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "characters", "p1");
  const sheet = { ownerId: "p1", name: "Roland", rank: 9 };
  await env.withSecurityRulesDisabled((ctx) =>
    setDoc(doc(ctx.firestore(), "games", GAME, "table", "state"), { map: {}, tokens: {}, log: [], combat: { round: 1, order: [], turn: 0, movementLeft: 3 } }),
  );
  await assertFails(setDoc(ref("p1"), { ...sheet, deck: [{ pageId: "a", copies: 12 }] }));
  await assertSucceeds(setDoc(ref("p1"), { ...sheet, deck: [] }));
});

test("invite-code attempt counts are for the Cloud Functions only", async () => {
  await assertFails(getDoc(doc(as("p1"), "joinAttempts", "p1")));
  await assertFails(setDoc(doc(as("p1"), "joinAttempts", "p1"), { since: 0, failures: 0 }));
  await assertFails(setDoc(doc(as("p1"), "inviteCodes", "ZZZ999"), { gameId: GAME }));
});

test("only the GM's hosting tab can save the table", async () => {
  const table = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: ["saved"] };
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), table));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "table", "state"), table));
  await assertFails(setDoc(doc(as("stranger"), "games", GAME, "table", "state"), table));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, extra: 1 }));
  // The GM's map folders are saved with the table.
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, mapFolders: { a: { name: "District 23" } } }));
  // The latest Story Roll stays on the table, so autosave keeps working after one.
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, storyRoll: { id: "r", tokenId: "t", stat: "justice", roll: 12, bonus: 2 } }));
  // Clocks, timers and the calendar (shared/clocks.ts) are saved with the table.
  await assertSucceeds(
    setDoc(doc(as("gm"), "games", GAME, "table", "state"), {
      ...table,
      clocks: [{ id: "c", name: "The Index finds you", segments: 6, filled: 2 }],
      timers: [{ id: "t", name: "Train", durationMs: 60000, leftMs: 60000 }],
      tableRoll: { id: "r", by: "The GM", lines: ["Loot (d6): 3 → Coins"], at: 1 },
      sound: { volume: { music: 0.7, ambience: 0.5, effects: 0.8 }, music: { tracks: [{ id: "t", name: "Theme", url: "https://example.com/a.mp3" }], order: [0], startedAt: 1 } },
      scenes: [{ id: "s1", name: "Arrival", mapId: "m", fog: "cover", music: "p1" }],
      sceneAt: "s1",
      sceneLast: { sceneId: "s1", name: "Arrival", at: 1, warnings: ["Music: its playlist is gone or empty."] },
      encounter: { id: "e", name: "Alley ambush", mapId: "m", placedAt: 1, waiting: [], difficulty: "hard" },
      calendar: { year: 1, month: 0, day: 1, minute: 480, months: [{ name: "January", days: 31 }] },
    }),
  );
  // So are the popups the GM sent players.
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, popups: [{ id: "p", text: "A letter", sentAt: 1 }] }));
  // And item trades and crafting requests waiting for the GM (shared/transfers.ts, shared/crafting.ts).
  await assertSucceeds(
    setDoc(doc(as("gm"), "games", GAME, "table", "state"), {
      ...table,
      transfers: [{ id: "t", from: "p1", to: "p2", itemId: "i", itemName: "Rope", count: 1, at: 1 }],
      crafts: [{ id: "c", uid: "p1", who: "Mira", schematicId: "s", templateId: "plan", name: "Harpoon", state: "asked", at: 1 }],
      stash: [{ id: "st", name: "Scrap Metal", description: "", kind: "item", stacking: true, count: 2, maxStack: 9 }],
    }),
  );
  // And players' questions to the GM (shared/questions.ts).
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, questions: [{ id: "q", uid: "p1", who: "Mira", text: "Locked?", at: 1 }] }));
  // Autosave while combat is running.
  const combat = { round: 1, order: [], turn: 0, movementLeft: 3 };
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, combat }));
  // The GM's other maps are saved with the table.
  const maps = { b: { id: "b", name: "Backstreets", width: 8, height: 6, tokens: {}, positions: {} } };
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { ...table, maps }));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "other"), table));
});

test("the standalone Map editor saves only the parts it changed, and can close a running table", async () => {
  const state = (who: string) => doc(as(who), "games", GAME, "table", "state");
  await assertSucceeds(setDoc(state("gm"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: ["kept"] }));
  const maps = { b: { id: "b", name: "Backstreets", width: 8, height: 6, tokens: {}, positions: {} } };
  await assertSucceeds(updateDoc(state("gm"), { maps, mapFolders: deleteField() }));
  await assertFails(updateDoc(state("p1"), { maps }));
  await assertFails(updateDoc(state("gm"), { extra: 1 }));
  // Closing the table removes the session; only a GM can.
  const session = (who: string) => doc(as(who), "games", GAME, "session", "host");
  await assertSucceeds(setDoc(session("gm"), { sessionId: "s", hostUid: "gm", startedAt: 1 }));
  await assertFails(deleteDoc(session("p1")));
  await assertSucceeds(deleteDoc(session("gm")));
});

test("once a game is deleted, nobody can write into what's left of it, not even a GM tab still hosting", async () => {
  // deleteGame (functions/src) removes the game document first, then everything under it.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await deleteDoc(doc(ctx.firestore(), "games", GAME));
  });
  const table = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] };
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "state"), table));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "status"), { combat: false }));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "session", "host"), { sessionId: "s" }));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "characters", "gm"), { ownerId: "gm", rank: 9 }));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "characters", "p1"), { ownerId: "p1", rank: 9 }));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "characters", "p1")));
});

test("members read whether combat is running, not the saved table; only the GM writes it", async () => {
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "status"), { combat: true }));
  await assertSucceeds(getDoc(doc(as("p1"), "games", GAME, "table", "status")));
  await assertFails(getDoc(doc(as("stranger"), "games", GAME, "table", "status")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "table", "status"), { combat: false }));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "status"), { combat: true, tokens: {} }));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "status"), { combat: "yes" }));
});

test("session: only the GM announces hosting; members can see it", async () => {
  const session = { sessionId: "s1", hostUid: "gm", startedAt: 1 };
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "session", "host"), session));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "session", "host"), { ...session, hostUid: "p1" }));
  await assertSucceeds(getDoc(doc(as("p1"), "games", GAME, "session", "host")));
  await assertFails(getDoc(doc(as("stranger"), "games", GAME, "session", "host")));
  await assertSucceeds(deleteDoc(doc(as("gm"), "games", GAME, "session", "host")));
});

test("signals: members ask to connect as themselves; only the GM answers", async () => {
  const offer = { uid: "p1", sessionId: "s1", offer: "sdp", createdAt: 1 };
  const ref = (uid: string) => doc(as(uid), "games", GAME, "signals", "sig1");
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "signals", "x"), { ...offer, uid: "gm" }));
  await assertFails(setDoc(doc(as("stranger"), "games", GAME, "signals", "x"), { ...offer, uid: "stranger" }));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "signals", "x"), { ...offer, answer: "forged" }));
  await assertSucceeds(setDoc(ref("p1"), offer));
  await assertSucceeds(getDoc(ref("p1")));
  await assertSucceeds(getDocs(query(collection(as("gm"), "games", GAME, "signals"), where("sessionId", "==", "s1"))));
  await assertFails(updateDoc(ref("p1"), { answer: "self-answered" }));
  await assertFails(updateDoc(ref("gm"), { offer: "changed" }));
  await assertSucceeds(updateDoc(ref("gm"), { answer: "sdp-answer" }));
  await assertSucceeds(deleteDoc(ref("p1")));
  // A handshake may say when Firestore deletes it if it's left behind; that must be a date.
  await assertSucceeds(setDoc(ref("p1"), { ...offer, expireAt: new Date(Date.now() + 86_400_000) }));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "signals", "y"), { ...offer, expireAt: "tomorrow" }));
});

test("characters: players edit their own, the GM edits any and sets Rank", async () => {
  const sheet = { ownerId: "p1", name: "Roland", rank: 9 };
  const ref = (who: string, owner = "p1") => doc(as(who), "games", GAME, "characters", owner);
  await assertFails(setDoc(ref("p1"), { ...sheet, rank: 1 }));
  await assertFails(setDoc(ref("p1", "gm"), { ...sheet, ownerId: "gm" }));
  await assertFails(setDoc(ref("stranger", "stranger"), { ...sheet, ownerId: "stranger" }));
  await assertSucceeds(setDoc(ref("p1"), sheet));
  await assertSucceeds(updateDoc(ref("p1"), { name: "Roland the Black Silence" }));
  await assertFails(updateDoc(ref("p1"), { rank: 8 }));
  await assertFails(updateDoc(ref("p1"), { ownerId: "gm" }));
  await assertSucceeds(updateDoc(ref("gm"), { rank: 8 }));
  await assertSucceeds(getDoc(ref("gm")));
  await assertFails(getDoc(ref("stranger")));
  await assertSucceeds(deleteDoc(ref("p1")));
});

test("size limits: players can't fill their sheets, items or effects with megabytes; the GM isn't limited", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "characters", "p1");
  const long = (n: number) => "x".repeat(n);
  const sheet = { ownerId: "p1", name: "Roland", rank: 9, details: { appearance: "Tall." }, inventory: { slotCount: 9, items: [], trinket: null }, weapons: [], updatedAt: 1 };
  // New fields must be ones a sheet has.
  await assertFails(setDoc(ref("p1"), { ...sheet, junk: long(100) }));
  await assertSucceeds(setDoc(ref("p1"), sheet));
  await assertFails(updateDoc(ref("p1"), { junk: 1 }));
  await assertFails(updateDoc(ref("p1"), { name: long(121) }));
  await assertFails(updateDoc(ref("p1"), { "details.appearance": long(8001) }));
  await assertSucceeds(updateDoc(ref("p1"), { "details.appearance": long(8000) }));
  await assertFails(updateDoc(ref("p1"), { weapons: Array.from({ length: 31 }, () => ({})) }));
  await assertSucceeds(updateDoc(ref("p1"), { weapons: Array.from({ length: 30 }, () => ({})) }));
  await assertFails(updateDoc(ref("p1"), { "inventory.items": Array.from({ length: 201 }, () => ({})) }));
  await assertFails(updateDoc(ref("p1"), { deck: Array.from({ length: 301 }, () => ({})) }));
  // Token looks (shared/tokenLooks.ts): a player adds their own, up to MAX_LOOKS.
  await assertSucceeds(updateDoc(ref("p1"), { looks: Array.from({ length: 8 }, (_, i) => ({ name: `L${i}`, url: "https://example.com/a.png" })) }));
  await assertFails(updateDoc(ref("p1"), { looks: Array.from({ length: 9 }, () => ({ name: "L", url: "https://example.com/a.png" })) }));
  // A field an older sheet already holds stays, and the player can still save around it.
  await assertSucceeds(updateDoc(ref("gm"), { legacyField: true, notesFromOldVersion: long(20) }));
  await assertSucceeds(updateDoc(ref("p1"), { name: "Roland of the Library" }));
  // The GM writes what they like.
  await assertSucceeds(updateDoc(ref("gm"), { name: long(500), anything: 1 }));

  // Items and effects a player makes.
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersCreateItems": true, "settings.playersCreateEffects": true });
  });
  const item = (id: string, data: object) => setDoc(doc(as("p1"), "games", GAME, "items", id), { name: "Rope", kind: "item", createdBy: "p1", ...data });
  await assertSucceeds(item("ok", { description: long(8000) }));
  await assertFails(item("long", { description: long(8001) }));
  await assertFails(item("many", Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, 1]))));
  const effect = (id: string, data: object) => setDoc(doc(as("p1"), "games", GAME, "effects", id), { name: "Grit", kind: "passive", createdBy: "p1", rules: [], approved: true, ...data });
  await assertSucceeds(effect("ok", { note: long(1000) }));
  await assertFails(effect("long", { note: long(4001) }));
  await assertFails(effect("rules", { rules: Array.from({ length: 13 }, () => ({})) }));
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "effects", "gm"), { name: long(300), kind: "passive", rules: [] }));
});

test("decks lock for players during combat; the GM can still edit them", async () => {
  const sheet = { ownerId: "p1", name: "Roland", rank: 9, deck: [{ pageId: "a", copies: 12 }], inventory: { items: [] } };
  const ref = (who: string) => doc(as(who), "games", GAME, "characters", "p1");
  const table = (combat: unknown) =>
    env.withSecurityRulesDisabled((ctx) =>
      setDoc(doc(ctx.firestore(), "games", GAME, "table", "state"), { map: {}, tokens: {}, log: [], ...(combat ? { combat } : {}) }),
    );
  await assertSucceeds(setDoc(ref("p1"), sheet));
  await table({ round: 1, order: [], turn: 0, movementLeft: 3 });
  await assertFails(updateDoc(ref("p1"), { deck: [{ pageId: "b", copies: 12 }] }));
  await assertSucceeds(updateDoc(ref("p1"), { name: "Roland (in combat)" }));
  await assertSucceeds(updateDoc(ref("p1"), { "inventory.items": [{ id: "x" }] }));
  await assertSucceeds(updateDoc(ref("gm"), { deck: [{ pageId: "c", copies: 12 }] }));
  await table(null);
  await assertSucceeds(updateDoc(ref("p1"), { deck: [{ pageId: "b", copies: 12 }] }));
});

test("enemy templates are GM-only", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "enemies", "thug");
  await assertSucceeds(setDoc(ref("gm"), { name: "Thug", maxHp: 12 }));
  await assertSucceeds(getDoc(ref("gm")));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "enemies")));
  await assertFails(getDoc(ref("p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "enemies")));
  await assertFails(setDoc(ref("p1"), { name: "Weak Thug", maxHp: 1 }));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("map asset library is GM-only and holds just an image's url, name and date", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "mapAssets", "a1");
  await assertSucceeds(setDoc(ref("gm"), { url: "https://x/a.png", name: "Tree", addedAt: 1 }));
  await assertSucceeds(getDoc(ref("gm")));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "mapAssets")));
  await assertFails(getDoc(ref("p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "mapAssets")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "mapAssets", "a2"), { url: "https://x/b.png", name: "Mine", addedAt: 1 }));
  await assertFails(setDoc(doc(as("stranger"), "games", GAME, "mapAssets", "a2"), { url: "https://x/b.png", name: "Mine", addedAt: 1 }));
  await assertFails(setDoc(ref("gm"), { url: "https://x/a.png", name: "Tree", addedAt: 1, extra: true }));
  await assertFails(setDoc(ref("gm"), { url: "", name: "Tree", addedAt: 1 }));
  await assertFails(setDoc(ref("gm"), { url: "https://x/a.png", name: "x".repeat(61), addedAt: 1 }));
  await assertFails(setDoc(ref("gm"), { url: "https://x/a.png", name: "Tree", addedAt: 1, removed: "yes" }));
  await assertSucceeds(setDoc(ref("gm"), { url: "https://x/a.png", name: "Tree", addedAt: 1, removed: true }));
  await assertFails(deleteDoc(ref("p1")));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("Page library is GM-only, one small Page per document under its own id", async () => {
  const ref = (who: string, id = "pg1") => doc(as(who), "games", GAME, "pages", id);
  const page = { id: "pg1", name: "Jab", kind: "basic", cost: 0, type: "melee", dice: [{ id: "d", kind: "blunt", counter: false, sides: 4, basePower: 2 }], effect: "", updatedAt: 1 };
  await assertSucceeds(setDoc(ref("gm"), page));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "pages")));
  await assertFails(getDoc(ref("p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "pages")));
  await assertFails(setDoc(ref("p1", "pg2"), { ...page, id: "pg2" }));
  await assertFails(setDoc(ref("gm", "pg3"), page));
  await assertFails(setDoc(ref("gm"), { ...page, extra: 1 }));
  await assertFails(setDoc(ref("gm"), { ...page, name: "x".repeat(121) }));
  await assertFails(setDoc(ref("gm"), { ...page, dice: Array(9).fill(page.dice[0]) }));
  await assertFails(setDoc(ref("gm"), { ...page, type: "laser" }));
  await assertSucceeds(setDoc(ref("gm"), { ...page, image: "https://x/a.png", credit: "From the Workshop, by Ada" }));
  // On Use effects slotted on the Page: a short list of effect ids.
  await assertSucceeds(setDoc(ref("gm"), { ...page, effectIds: ["focus", "mark"] }));
  await assertFails(setDoc(ref("gm"), { ...page, effectIds: ["a", "b", "c", "d"] }));
  await assertFails(setDoc(ref("gm"), { ...page, effectIds: "focus" }));
  // Several VFX that play when the Page is used: up to four.
  await assertSucceeds(setDoc(ref("gm"), { ...page, vfxIds: ["glow", "slash"] }));
  await assertSucceeds(setDoc(ref("gm"), { ...page, vfxIds: ["glow"], vfxHue: 120 }));
  await assertFails(setDoc(ref("gm"), { ...page, vfxIds: ["a", "b", "c", "d", "e"] }));
  await assertFails(deleteDoc(ref("p1")));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("Equipment library is GM-only, one small Weapon or Armor per document under its own id", async () => {
  const ref = (who: string, id = "eq1") => doc(as(who), "games", GAME, "equipment", id);
  const weapon = { id: "eq1", kind: "weapon", name: "Sword", description: "", passives: [], pages: [], hands: 1, updatedAt: 1 };
  const armor = { id: "eq2", kind: "armor", name: "Coat", description: "", passives: [], pages: [], resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, rank: 7, updatedAt: 1 };
  await assertSucceeds(setDoc(ref("gm"), weapon));
  await assertSucceeds(setDoc(ref("gm", "eq2"), armor));
  // A Weapon's VFX (the VFX Studio): a library id.
  await assertSucceeds(setDoc(ref("gm"), { ...weapon, vfxId: "blade" }));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "equipment")));
  await assertFails(getDoc(ref("p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "equipment")));
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "equipment")));
  await assertFails(setDoc(ref("p1", "eq3"), { ...weapon, id: "eq3" }));
  await assertFails(setDoc(ref("gm", "eq4"), weapon));
  await assertFails(setDoc(ref("gm"), { ...weapon, extra: 1 }));
  await assertFails(setDoc(ref("gm"), { ...weapon, kind: "shield" }));
  await assertFails(setDoc(ref("gm"), { ...weapon, name: "x".repeat(121) }));
  await assertFails(setDoc(ref("gm"), { ...weapon, pages: Array(31).fill({}) }));
  await assertSucceeds(setDoc(ref("gm"), { ...weapon, property: "heavy", category: "melee", style: "offensive", meleeRange: 2, credit: "From the Workshop, by Ada" }));
  // Set bonuses (shared/sets.ts): a short set name.
  await assertSucceeds(setDoc(ref("gm"), { ...weapon, set: "Ashen Vow" }));
  await assertFails(setDoc(ref("gm"), { ...weapon, set: "x".repeat(41) }));
  await assertFails(setDoc(ref("gm"), { ...weapon, set: 3 }));
  // Card art and a melee/ranged hybrid (design/item-editors).
  await assertSucceeds(setDoc(ref("gm"), { ...weapon, image: "https://example.com/blade.png", hybrid: true, rangedRange: 4 }));
  await assertSucceeds(setDoc(ref("gm", "eq2"), { ...armor, image: "https://example.com/coat.png" }));
  await assertFails(setDoc(ref("gm"), { ...weapon, image: "x".repeat(2001) }));
  await assertFails(setDoc(ref("gm"), { ...weapon, image: 3 }));
  await assertFails(setDoc(ref("gm"), { ...weapon, hybrid: "yes" }));
  await assertFails(deleteDoc(ref("p1")));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("Load gear from your libraries: players read the Equipment and Page libraries only with it on, and never write them", async () => {
  const eq = (who: string) => doc(as(who), "games", GAME, "equipment", "eq1");
  const page = (who: string) => doc(as(who), "games", GAME, "pages", "pg1");
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "games", GAME, "equipment", "eq1"), { id: "eq1", kind: "weapon", name: "Sword", description: "", passives: [], pages: [], hands: 1, updatedAt: 1 });
    await setDoc(doc(ctx.firestore(), "games", GAME, "pages", "pg1"), { id: "pg1", name: "Slash", kind: "basic", cost: 1, type: "melee", dice: [], effect: "", updatedAt: 1 });
  });
  // Off (the default): the GM's alone.
  await assertFails(getDoc(eq("p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "pages")));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersLoadLibraryGear": true }));
  await assertSucceeds(getDoc(eq("p1")));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "equipment")));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "pages")));
  await assertSucceeds(getDoc(page("p1")));
  // Members only, and reading isn't writing.
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "equipment")));
  await assertFails(getDoc(page("stranger")));
  await assertFails(updateDoc(eq("p1"), { name: "Better Sword" }));
  await assertFails(deleteDoc(eq("p1")));
  await assertFails(deleteDoc(page("p1")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "pages", "pg2"), { id: "pg2", name: "Mine", kind: "basic", cost: 1, type: "melee", dice: [], effect: "" }));
});

test("item library: members browse it; only the GM edits items that aren't theirs", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "items", "potion");
  await assertSucceeds(setDoc(ref("gm"), { name: "Potion", kind: "item", stacking: true, maxStack: 3 }));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "items")));
  await assertSucceeds(getDoc(ref("p1")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "items", "homebrew"), { name: "Infinite Ahn" }));
  await assertFails(setDoc(ref("p1"), { name: "Potion", maxStack: 99 }));
  await assertFails(deleteDoc(ref("p1")));
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "items")));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("players' items need the GM's approval unless the GM lets players make items; they change only their own", async () => {
  const items = (who: string) => collection(as(who), "games", GAME, "items");
  const item = (who: string, id: string) => doc(as(who), "games", GAME, "items", id);
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "games", GAME, "items", "gmItem"), { name: "Ore", kind: "item" }));
  // Off (the default): a player's new or changed item must wait for approval.
  await assertFails(setDoc(item("p1", "mine"), { name: "Salve", kind: "tool", createdBy: "p1" }));
  await assertSucceeds(setDoc(item("p1", "mine"), { name: "Salve", kind: "tool", createdBy: "p1", pending: true }));
  await assertFails(updateDoc(item("p1", "mine"), { pending: false }));
  await assertSucceeds(updateDoc(item("p1", "mine"), { name: "Better Salve" }));
  await assertSucceeds(updateDoc(item("gm", "mine"), { pending: deleteField() }));
  // Approved: the player can't change it without approval again, or delete it.
  await assertFails(updateDoc(item("p1", "mine"), { name: "Infinite Salve" }));
  await assertFails(deleteDoc(item("p1", "mine")));
  await assertSucceeds(updateDoc(item("p1", "mine"), { name: "Strong Salve", pending: true }));
  await assertSucceeds(updateDoc(item("gm", "mine"), { pending: deleteField() }));
  await assertFails(updateDoc(item("p1", "gmItem"), { name: "Gold", pending: true }));
  await assertFails(setDoc(item("p1", "fake"), { name: "Fake", kind: "item", createdBy: "gm", pending: true }));
  await assertFails(setDoc(item("stranger", "s"), { name: "S", kind: "item", createdBy: "stranger", pending: true }));
  // On: players' items go straight into use.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersCreateItems": true }));
  await assertSucceeds(setDoc(item("p1", "free"), { name: "Bandage", kind: "tool", createdBy: "p1" }));
  await assertSucceeds(updateDoc(item("p1", "mine"), { name: "Better Salve" }));
  await assertFails(setDoc(item("p1", "none"), { name: "None", kind: "item" }));
  await assertFails(updateDoc(item("p1", "mine"), { createdBy: "gm" }));
  await assertFails(updateDoc(item("p1", "gmItem"), { name: "Gold" }));
  await assertFails(deleteDoc(item("p1", "gmItem")));
  await assertSucceeds(updateDoc(item("gm", "mine"), { name: "GM's tweak" }));
  await assertSucceeds(getDocs(items("p1")));
  await assertSucceeds(deleteDoc(item("p1", "free")));
});

test("hidden library entries: only the GM reads or writes effectsGm and itemsGm", async () => {
  for (const col of ["effectsGm", "itemsGm"]) {
    const gm = doc(as("gm"), "games", GAME, col, "boss");
    await assertSucceeds(setDoc(gm, { name: "Boss secret" }));
    await assertSucceeds(getDoc(gm));
    await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, col)));
    await assertFails(getDoc(doc(as("p1"), "games", GAME, col, "boss")));
    await assertFails(getDocs(collection(as("p1"), "games", GAME, col)));
    await assertFails(setDoc(doc(as("p1"), "games", GAME, col, "mine"), { name: "x", createdBy: "p1" }));
    await assertFails(getDoc(doc(as("stranger"), "games", GAME, col, "boss")));
    await assertSucceeds(deleteDoc(gm));
  }
});

test("teasers of hidden effects: members read them, only the GM writes the one document", async () => {
  const gm = doc(as("gm"), "games", GAME, "teasers", "effects");
  await assertSucceeds(setDoc(gm, { list: [{ k: "passive", slot: "weapon", s: { burn: "g" } }] }));
  await assertSucceeds(getDoc(doc(as("p1"), "games", GAME, "teasers", "effects")));
  await assertFails(getDoc(doc(as("stranger"), "games", GAME, "teasers", "effects")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "teasers", "effects"), { list: [] }));
  await assertFails(setDoc(gm, { list: [], name: "leak" }), "only the list");
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "teasers", "other"), { list: [] }));
  await assertFails(setDoc(gm, { list: Array.from({ length: 301 }, () => ({ k: "passive", s: {} })) }));
  await assertSucceeds(deleteDoc(gm));
});

test("effect library: members read it; players' effects need the GM's approval unless the GM lets players make effects", async () => {
  const fx = (who: string, id: string) => doc(as(who), "games", GAME, "effects", id);
  const burn = { name: "Burn", kind: "status", decay: "halfAtTurnEnd", rules: [] };
  const rule = { id: "r", when: "turnStart", checks: [], actions: [{ do: "heal", amount: { kind: "number", value: 1 }, who: "me" }] };
  await assertSucceeds(setDoc(fx("gm", "burn"), burn));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "effects")));
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "effects")));
  // Off (the default): players make any effect, automated too, but can't approve it.
  await assertSucceeds(setDoc(fx("p1", "mine"), { ...burn, name: "Frostbite", rules: [rule], createdBy: "p1", approved: false }));
  await assertSucceeds(setDoc(fx("p1", "die"), { name: "Bleed on hit", kind: "die", decay: "none", rules: [rule], createdBy: "p1" }));
  await assertFails(setDoc(fx("p1", "sneaky"), { ...burn, createdBy: "p1", approved: true }));
  await assertFails(setDoc(fx("p1", "fake"), { ...burn, createdBy: "gm" }));
  await assertFails(updateDoc(fx("p1", "mine"), { approved: true }));
  await assertFails(updateDoc(fx("p1", "burn"), { name: "Weak Burn" }));
  await assertFails(deleteDoc(fx("p1", "burn")));
  await assertSucceeds(updateDoc(fx("gm", "mine"), { approved: true }));
  // Any change by the player sends it back for approval, and they can't delete an approved one.
  await assertFails(updateDoc(fx("p1", "mine"), { name: "Deep Frostbite" }));
  await assertFails(deleteDoc(fx("p1", "mine")));
  await assertSucceeds(updateDoc(fx("p1", "mine"), { name: "Deep Frostbite", approved: false }));
  await assertSucceeds(deleteDoc(fx("p1", "mine")));
  // On: players' effects work right away.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersCreateEffects": true }));
  await assertSucceeds(setDoc(fx("p1", "free"), { ...burn, name: "Chill", rules: [rule], createdBy: "p1", approved: true }));
  await assertSucceeds(updateDoc(fx("p1", "free"), { name: "Deep Chill", approved: true }));
  await assertFails(updateDoc(fx("p1", "burn"), { name: "Weak Burn", approved: true }));
  await assertFails(setDoc(fx("p1", "fake2"), { ...burn, createdBy: "gm", approved: true }));
  await assertSucceeds(deleteDoc(fx("p1", "free")));
  await assertFails(setDoc(fx("stranger", "s"), { ...burn, createdBy: "stranger" }));
});

test("Proficiency tree: with \"Approve changes to the Proficiency tree\" on, players' Proficiencies wait for the GM", async () => {
  const fx = (who: string, id: string) => doc(as(who), "games", GAME, "effects", id);
  const prof = { name: "Bladework", kind: "proficiency", decay: "none", rules: [], requires: [], createdBy: "p1" };
  const settings = (on: boolean) =>
    env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.approveProficiencies": on, "settings.playersCreateEffects": false }));
  // Off (the default): players add Proficiencies to the tree as before.
  await settings(false);
  await assertSucceeds(setDoc(fx("p1", "p-old"), { ...prof, approved: false }));
  await assertSucceeds(updateDoc(fx("p1", "p-old"), { name: "Bladework II" }));
  // On: a player's new or changed Proficiency must be pending and not approved.
  await settings(true);
  await assertFails(setDoc(fx("p1", "p-new"), { ...prof, approved: false }));
  await assertSucceeds(setDoc(fx("p1", "p-new"), { ...prof, approved: false, pending: true }));
  await assertFails(updateDoc(fx("p1", "p-new"), { pending: false }));
  await assertFails(updateDoc(fx("p1", "p-old"), { name: "Bladework III" }));
  await assertSucceeds(updateDoc(fx("p1", "p-old"), { name: "Bladework III", pending: true }));
  // Turning a Proficiency into another kind doesn't get around it.
  await assertSucceeds(updateDoc(fx("gm", "p-old"), { pending: false }));
  await assertFails(updateDoc(fx("p1", "p-old"), { kind: "passive" }));
  // Only the GM approves it, and players can delete only their pending ones.
  await assertSucceeds(updateDoc(fx("gm", "p-new"), { pending: false, approved: true }));
  await assertFails(deleteDoc(fx("p1", "p-old")));
  await assertSucceeds(updateDoc(fx("p1", "p-old"), { pending: true }));
  await assertSucceeds(deleteDoc(fx("p1", "p-old")));
  // Other kinds of effects aren't affected.
  await assertSucceeds(setDoc(fx("p1", "status"), { name: "Chill", kind: "status", decay: "none", rules: [], createdBy: "p1", approved: false }));
  // The GM's own Proficiencies never wait.
  await assertSucceeds(setDoc(fx("gm", "gm-prof"), { name: "Drills", kind: "proficiency", decay: "none", rules: [] }));
  await settings(false);
});

test("VFX library: members read it; only the GM makes, changes and deletes VFX, kept small", async () => {
  const v = (who: string, id: string) => doc(as(who), "games", GAME, "vfx", id);
  const layer = { id: "l1", type: "aura", color: "#ff8a3d", size: 1, speed: 1, opacity: 0.8, aura: "glow" };
  const flames = { name: "Flames", layers: [layer], statuses: ["preset:burn"], play: "loop", updatedAt: 1 };
  await assertSucceeds(setDoc(v("gm", "flames"), flames));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "vfx")));
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "vfx")));
  await assertFails(setDoc(v("p1", "mine"), flames));
  await assertFails(updateDoc(v("p1", "flames"), { name: "Mine now" }));
  await assertFails(deleteDoc(v("p1", "flames")));
  // Only small data: no unknown fields (like rendered media), and a cap on layers and status links.
  await assertFails(setDoc(v("gm", "video"), { ...flames, video: "data:video/mp4;base64,AAAA" }));
  await assertFails(setDoc(v("gm", "many"), { ...flames, layers: Array(13).fill(layer) }));
  await assertSucceeds(setDoc(v("gm", "twelve"), { ...flames, layers: Array(12).fill(layer) }));
  await assertFails(setDoc(v("gm", "odd"), { ...flames, play: "sometimes" }));
  await assertSucceeds(updateDoc(v("gm", "flames"), { play: "gain", scaleWithStacks: true }));
  await assertSucceeds(updateDoc(v("gm", "flames"), { play: "proc" }));
  await assertSucceeds(updateDoc(v("gm", "flames"), { play: "end" }));
  await assertSucceeds(updateDoc(v("gm", "flames"), { play: "clash" }));
  // On Dice effects it can play on the one the die goes off against; nothing else goes there.
  await assertSucceeds(updateDoc(v("gm", "flames"), { target: "them", statuses: ["preset:burn", "slashFx"] }));
  await assertFails(updateDoc(v("gm", "flames"), { target: "everyone" }));
  // Image particles and timed motion are layer fields, saved like the rest.
  const image = { id: "l2", type: "particles", color: "#ffffff", size: 6, speed: 0, opacity: 0, count: 40, shape: "image", flow: "rise", image: "https://firebasestorage.googleapis.com/v0/b/demo-solp.appspot.com/o/games%2Fgame1%2Fassets%2Fvfx%2Fa.webp?alt=media" };
  const motion = { id: "l3", type: "motion", color: "#ff8a3d", size: 4, speed: 8, opacity: 0.8, motion: "shake", duration: 2.5 };
  await assertSucceeds(updateDoc(v("gm", "flames"), { layers: [image, motion] }));
  // Keyframe curves (the editor's Advanced mode) are layer fields too: a few numbers per layer.
  const curved = { ...layer, curves: { seconds: 1.5, opacity: [{ t: 0, v: 0, ease: "out" }, { t: 1, v: 1 }], scale: [{ t: 0, v: 0.5 }, { t: 1, v: 2 }] } };
  await assertSucceeds(updateDoc(v("gm", "flames"), { layers: [curved, motion] }));
  await assertFails(updateDoc(v("p1", "flames"), { layers: [curved] }));
  // Color over life, emitter, spark trails and layer timing are layer fields; screen shake and flash
  // is one small map on the VFX, with nothing else in it.
  const sparks = { ...image, shape: "spark", trail: 2, delay: 0.3, length: 1, colors: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#ff0000" }], emitter: { cone: 90, gravity: 1, spin: 2 } };
  await assertSucceeds(updateDoc(v("gm", "flames"), { layers: [sparks, motion], screen: { shake: 4, flash: "#ffffff", flashOpacity: 0.4 } }));
  // Board VFX: Travel and Strike layers, and dimming the map.
  await assertSucceeds(updateDoc(v("gm", "flames"), { layers: [{ id: "t", type: "travel", path: "bolt", impact: true }, { id: "s", type: "strike", strike: "slash", angle: -25 }], screen: { dim: 0.5 } }));
  await assertFails(updateDoc(v("gm", "flames"), { screen: { blackout: 1 } }));
  await assertFails(updateDoc(v("gm", "flames"), { screen: { shake: 4, video: "x" } }));
  await assertFails(updateDoc(v("gm", "flames"), { screen: "shake" }));
  await assertFails(updateDoc(v("p1", "flames"), { screen: { shake: 1 } }));
  // The VFX Studio: a kind, an Attack set with variants, growing with damage, hit-stop, an E.G.O. cinematic.
  await assertSucceeds(updateDoc(v("gm", "flames"), { kind: "attack", perHit: true, grow: 1.6, variants: { blunt: { strike: "impact" }, evade: { off: true } }, screen: { shake: 2, hitStop: 120 } }));
  await assertSucceeds(updateDoc(v("gm", "flames"), { kind: "ego", cinematic: { seconds: 2.6, from: "right", tilt: -8, colors: ["#d4213d", "#7a0f20", "#f3d9a4"], lines: true, dim: 0.7 } }));
  await assertFails(updateDoc(v("gm", "flames"), { kind: "video" }));
  await assertFails(updateDoc(v("gm", "flames"), { perHit: "yes" }));
  await assertFails(updateDoc(v("gm", "flames"), { grow: 50 }));
  await assertFails(updateDoc(v("gm", "flames"), { variants: "all" }));
  await assertFails(updateDoc(v("p1", "flames"), { kind: "attack" }));
  await assertSucceeds(deleteDoc(v("gm", "flames")));
});

test("Status effect VFX is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.statusVfx": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.statusVfx": true }));
});

test("Players can make Story Rolls is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playerStoryRolls": false }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playerStoryRolls": false }));
});

test("Ranged Pages use Ammo is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.rangedAmmo": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.rangedAmmo": true }));
});

test("only the GM sees the invite code and GM notes", async () => {
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME, "gm", "meta")));
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME, "gm", "notes")));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "meta")));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "notes")));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME, "gm", "notes"), { "tokens.t1": "weak to fire" }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME, "gm", "notes"), { "tokens.t1": "x" }));
  await assertFails(updateDoc(doc(as("gm"), "games", GAME, "gm", "meta"), { inviteCode: "ZZZZZZ" }));
});

test("only the GM sees and edits the folders for their characters", async () => {
  const ref = (who: string) => doc(as(who), "games", GAME, "gm", "npcFolders");
  const folders = { smoke: { name: "Smoke War", color: "#d9534f" } };
  await assertSucceeds(setDoc(ref("gm"), { folders }));
  await assertSucceeds(getDoc(ref("gm")));
  await assertFails(getDoc(ref("p1")));
  await assertFails(setDoc(ref("p1"), { folders: {} }));
  await assertFails(setDoc(ref("gm"), { folders, extra: true }));
  await assertFails(setDoc(ref("gm"), { folders: "Smoke War" }));
  await assertFails(setDoc(ref("gm"), { folders: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`f${i}`, { name: "x", color: "#000000" }])) }));
});

test("users: you can read and write only your own profile", async () => {
  await assertSucceeds(setDoc(doc(as("p1"), "users", "p1"), { displayName: "P1", email: "p1@x.com" }));
  await assertSucceeds(getDoc(doc(as("p1"), "users", "p1")));
  await assertFails(getDoc(doc(as("gm"), "users", "p1")));
  await assertFails(setDoc(doc(as("gm"), "users", "p1"), { displayName: "Gotcha", email: "x" }));
  await assertFails(setDoc(doc(as("p1"), "users", "p1"), { displayName: "", email: "p1@x.com" }));
  await assertFails(setDoc(doc(as("p1"), "users", "p1"), { displayName: "P1", email: "e", admin: true }));
});

test("storage: GM uploads game images, members view, others can't", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const path = `games/${GAME}/assets/map.png`;
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), path), png, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), path), png, { contentType: "image/png" }));
  await assertFails(
    uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), `games/${GAME}/assets/x.html`), png, { contentType: "text/html" }),
  );
  // SVGs can carry scripts, so only raster images go up.
  await assertFails(
    uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), `games/${GAME}/assets/map.svg`), png, { contentType: "image/svg+xml" }),
  );
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), `games/${GAME}/assets/map.webp`), png, { contentType: "image/webp" }));
  // Particle images for the VFX editor go under the game's assets too: the GM uploads, players can't.
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), `games/${GAME}/assets/vfx/spark.webp`), png, { contentType: "image/webp" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/assets/vfx/spark.webp`), png, { contentType: "image/webp" }));
  await assertSucceeds(getBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), path)));
  await assertFails(getBytes(ref(env.authenticatedContext("stranger", { email_verified: true }).storage(), path)));
});

test("storage: uploading needs a confirmed email address; deleting doesn't", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const pdf = new Uint8Array([37, 80, 68, 70]);
  const unconfirmed = (uid: string) => env.authenticatedContext(uid, { email_verified: false }).storage();
  const confirmed = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  // Older tokens carry no email_verified claim at all: those count as unconfirmed.
  const noClaim = (uid: string) => env.authenticatedContext(uid).storage();
  const tries: [string, (uid: string) => ReturnType<typeof confirmed>, string, Uint8Array, string][] = [
    ["gm", unconfirmed, `games/${GAME}/assets/a.png`, png, "image/png"],
    ["gm", noClaim, `games/${GAME}/assets/b.png`, png, "image/png"],
    ["p1", unconfirmed, `games/${GAME}/users/p1/portrait.png`, png, "image/png"],
    ["gm", unconfirmed, `games/${GAME}/library/rules.pdf`, pdf, "application/pdf"],
    ["gm", unconfirmed, `games/${GAME}/sessions/s1/log.json`, png, "application/json"],
    ["p1", unconfirmed, "workshopUploads/p1/upload.solp", png, "application/zip"],
  ];
  for (const [uid, as, path, bytes, contentType] of tries) await assertFails(uploadBytes(ref(as(uid), path), bytes, { contentType }));
  // Confirmed, the same uploads go through.
  for (const [uid, , path, bytes, contentType] of tries) await assertSucceeds(uploadBytes(ref(confirmed(uid), path), bytes, { contentType }));
  // Someone who hasn't confirmed can still clean up their own files.
  await assertSucceeds(deleteObject(ref(unconfirmed("gm"), `games/${GAME}/assets/a.png`)));
  await assertSucceeds(deleteObject(ref(unconfirmed("p1"), `games/${GAME}/users/p1/portrait.png`)));
  await assertSucceeds(deleteObject(ref(unconfirmed("p1"), "workshopUploads/p1/upload.solp")));
});

test("storage: each game's uploads fit in its 500 MB; members read the total, nobody writes it", async () => {
  const png = new Uint8Array(1000);
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  // No total yet: the game counts as empty.
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/assets/a.png`), png, { contentType: "image/png" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "gameStorage", GAME), { bytes: 500 * 1024 * 1024 - 999, updatedAt: 1 });
  });
  for (const [uid, path] of [
    ["gm", `games/${GAME}/assets/b.png`],
    ["p1", `games/${GAME}/users/p1/c.png`],
  ]) {
    await assertFails(uploadBytes(ref(st(uid), path), png, { contentType: "image/png" }));
    await assertSucceeds(uploadBytes(ref(st(uid), path), png.slice(0, 999), { contentType: "image/png" }));
  }
  // Deleting always works, full or not.
  await assertSucceeds(deleteObject(ref(st("gm"), `games/${GAME}/assets/a.png`)));
  // Workshop uploads aren't part of a game.
  await assertSucceeds(uploadBytes(ref(st("p1"), "workshopUploads/p1/upload.solp"), png, { contentType: "application/zip" }));
  await assertSucceeds(getDoc(doc(as("p1"), "gameStorage", GAME)));
  await assertFails(getDoc(doc(as("stranger"), "gameStorage", GAME)));
  await assertFails(setDoc(doc(as("gm"), "gameStorage", GAME), { bytes: 0, updatedAt: 2 }));
});

test("storage: members open a game's files by path, but only the GM lists its folders", async () => {
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/assets/hidden-map.png`), png, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/library/secret.pdf`), png, { contentType: "application/pdf" }));
  await assertSucceeds(uploadBytes(ref(st("p1"), `games/${GAME}/users/p1/portrait.png`), png, { contentType: "image/png" }));
  await assertSucceeds(getBytes(ref(st("p1"), `games/${GAME}/assets/hidden-map.png`)), "a file shown to them, by its link");
  for (const folder of ["assets", "library", "users/p1", "party/p1"]) {
    await assertFails(listAll(ref(st("p1"), `games/${GAME}/${folder}`)), `players can't list ${folder}`);
    await assertSucceeds(listAll(ref(st("gm"), `games/${GAME}/${folder}`)));
  }
  await assertFails(listAll(ref(st("stranger"), `games/${GAME}/assets`)));
});

test("storage: only the GM uploads the game's image; members can view it", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const path = `games/${GAME}/assets/cover/a.jpg`;
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), path), png, { contentType: "image/jpeg" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/assets/cover/b.jpg`), png, { contentType: "image/jpeg" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("stranger", { email_verified: true }).storage(), `games/${GAME}/assets/cover/c.jpg`), png, { contentType: "image/jpeg" }));
  await assertSucceeds(getBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), path)));
  await assertFails(getBytes(ref(env.authenticatedContext("stranger", { email_verified: true }).storage(), path)));
});

test("storage: players (and the GM) upload a player's portrait and Page art; other players can view but not overwrite", async () => {
  const png = new Uint8Array([137, 80, 78, 71]);
  const path = `games/${GAME}/users/p1/portrait.png`;
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), path), png, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), path), png, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/users/gm/portrait.png`), png, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/users/p1/x.js`), png, { contentType: "text/javascript" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/users/p1/x.svg`), png, { contentType: "image/svg+xml" }));
  await assertSucceeds(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/users/p1/art.jpg`), png, { contentType: "image/jpeg" }));
  await assertSucceeds(getBytes(ref(env.authenticatedContext("gm", { email_verified: true }).storage(), path)));
  await assertFails(getBytes(ref(env.authenticatedContext("stranger", { email_verified: true }).storage(), path)));
});

// ---- Campaign library (shared/library.ts) ----

const libEntry = (over: Record<string, unknown> = {}) => ({
  kind: "doc",
  name: "The Backstreets",
  visibility: "gm",
  sharedWith: [],
  body: "Dangerous at night.",
  createdAt: 1,
  updatedAt: 1,
  ...over,
});

/** The GM's library: a secret, one for everyone, one for p1 only, and a folder. */
async function seedLibrary() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "games", GAME, "library", "secret"), libEntry({ name: "Plot twist" }));
    await setDoc(doc(db, "games", GAME, "library", "all"), libEntry({ name: "Map of the City", visibility: "all" }));
    await setDoc(doc(db, "games", GAME, "library", "p1only"), libEntry({ name: "Your letter", visibility: "some", sharedWith: ["p1"] }));
    await setDoc(doc(db, "games", GAME, "library", "folder"), libEntry({ kind: "folder", name: "Lore", body: "" }));
  });
}
const libDoc = (who: string, id: string) => doc(as(who), "games", GAME, "library", id);
const libraryOn = () =>
  env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersReadLibrary": true }));

test("library: only the GM reads and writes it while Players can read shared library entries is off (the default)", async () => {
  await seedLibrary();
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "library")));
  await assertSucceeds(getDoc(libDoc("gm", "secret")));
  await assertFails(getDoc(libDoc("p1", "all")), "shared, but the setting is off");
  await assertFails(getDocs(query(collection(as("p1"), "games", GAME, "library"), where("visibility", "==", "all"))));
  await assertFails(setDoc(libDoc("p1", "mine"), libEntry()));
  await assertFails(updateDoc(libDoc("p1", "all"), { name: "Changed" }));
  await assertFails(deleteDoc(libDoc("p1", "all")));
  await assertFails(getDoc(libDoc("stranger", "all")));
});

test("library: with the setting on, players read what's shared with everyone or with them, nothing else", async () => {
  await seedLibrary();
  await libraryOn();
  await assertSucceeds(getDoc(libDoc("p1", "all")));
  await assertSucceeds(getDoc(libDoc("p1", "p1only")));
  await assertFails(getDoc(libDoc("p1", "secret")));
  await assertFails(getDoc(libDoc("p1", "folder")), "folders are never shared");
  // The two queries the player's Library makes.
  const all = await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "library"), where("visibility", "==", "all"))));
  assert.deepEqual(all.docs.map((d) => d.id), ["all"]);
  const mine = await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "library"), where("sharedWith", "array-contains", "p1"))));
  assert.deepEqual(mine.docs.map((d) => d.id), ["p1only"]);
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "library")), "a query for everything is refused");
  await assertFails(getDoc(libDoc("stranger", "all")), "only members");
  await assertFails(setDoc(libDoc("p1", "mine"), libEntry()), "still read-only for players");
});

test("library: the GM's entries are checked for shape and size", async () => {
  await assertSucceeds(setDoc(libDoc("gm", "a"), libEntry()));
  await assertSucceeds(setDoc(libDoc("gm", "f"), libEntry({ kind: "folder", body: "", parent: "" })));
  await assertSucceeds(setDoc(libDoc("gm", "pdf"), libEntry({ kind: "pdf", body: "", url: "https://firebasestorage.googleapis.com/x.pdf", contentType: "application/pdf", size: 10 })));
  await assertSucceeds(setDoc(libDoc("gm", "some"), libEntry({ visibility: "some", sharedWith: ["p1"] })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "script" })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ name: "" })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ name: "x".repeat(81) })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ body: "x".repeat(100_001) })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ extra: true })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ visibility: "public" })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ url: "javascript:alert(1)" })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "folder", visibility: "all" })), "folders stay the GM's");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ visibility: "all", sharedWith: ["p1"] })), "only a 'some' entry names players");
  await assertSucceeds(deleteDoc(libDoc("gm", "a")));
});

test("library: tags are an optional list of at most 12 (shared/libraryBrowse.ts)", async () => {
  await assertSucceeds(setDoc(libDoc("gm", "t"), libEntry({ tags: ["clue", "Act I"] })));
  await assertSucceeds(setDoc(libDoc("gm", "t0"), libEntry({ tags: [] })));
  await assertSucceeds(setDoc(libDoc("gm", "t12"), libEntry({ tags: Array.from({ length: 12 }, (_, i) => `t${i}`) })));
  await assertFails(setDoc(libDoc("gm", "t13"), libEntry({ tags: Array.from({ length: 13 }, (_, i) => `t${i}`) })));
  await assertFails(setDoc(libDoc("gm", "ts"), libEntry({ tags: "clue" })));
});

test("library: random tables are entries with a die and rows (shared/randomTables.ts)", async () => {
  const rolls = { die: 20, rows: [{ id: "r", from: 1, to: 20, weight: 1, text: "Coins", ahn: 20 }] };
  await assertSucceeds(setDoc(libDoc("gm", "t"), libEntry({ kind: "table", body: "", rolls })));
  await assertSucceeds(setDoc(libDoc("gm", "w"), libEntry({ kind: "table", body: "", rolls: { die: "weighted", rows: [], playersRoll: true } })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "table", rolls: { die: 7, rows: [] } })), "no such die");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "table", rolls: { ...rolls, extra: 1 } })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "table", rolls: { die: 6, rows: Array.from({ length: 101 }, () => ({})) } })), "at most 100 rows");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "doc", rolls })), "only tables have rows");
  // Players never write tables, even with shared notes on.
  await libraryOn();
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersEditLibrary": true }));
  await assertFails(setDoc(libDoc("p1", "mine"), libEntry({ kind: "table", visibility: "all", createdBy: "p1", editedBy: "p1", rolls })));
});

test("library: prepared encounters are entries that stay the GM's (shared/encounters.ts)", async () => {
  const encounter = { mapId: "m", groups: [{ id: "g", templateId: "thug", name: "Thug", count: 2, positions: [{ x: 3, y: 4 }], round: 2 }], reward: { ahn: 50 }, notes: "They flee at half Health." };
  await assertSucceeds(setDoc(libDoc("gm", "e"), libEntry({ kind: "encounter", body: "", encounter })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "encounter", body: "", encounter, visibility: "all" })), "never shared");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "encounter", body: "", encounter, visibility: "some", sharedWith: ["p1"] })), "never shared");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "encounter", encounter: { ...encounter, extra: 1 } })));
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "encounter", encounter: { groups: Array.from({ length: 21 }, () => ({})) } })), "at most 20 groups");
  await assertFails(setDoc(libDoc("gm", "b"), libEntry({ kind: "doc", encounter })), "only encounters have a plan");
  // Players never read or write them, even with the library open and shared notes on.
  await libraryOn();
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersEditLibrary": true }));
  await assertFails(getDoc(libDoc("p1", "e")));
  await assertFails(setDoc(libDoc("p1", "mine"), libEntry({ kind: "encounter", visibility: "all", createdBy: "p1", editedBy: "p1", encounter })));
});

test("Play music on players' phones is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersHearMusic": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersHearMusic": true }));
});

test("Show encounter difficulty to players is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersSeeDifficulty": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersSeeDifficulty": true }));
});

test("Players can roll on shared tables is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersRollTables": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersRollTables": true }));
});

test("Players can read shared library entries is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersReadLibrary": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersReadLibrary": true }));
});

test("storage: the GM uploads library PDFs within their limits; audio can't be uploaded; members can view", async () => {
  const bytes = new Uint8Array([37, 80, 68, 70]);
  const gmStorage = () => env.authenticatedContext("gm", { email_verified: true }).storage();
  const path = `games/${GAME}/library/rules.pdf`;
  await assertSucceeds(uploadBytes(ref(gmStorage(), path), bytes, { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(gmStorage(), `games/${GAME}/library/theme.mp3`), bytes, { contentType: "audio/mpeg" }), "audio is added by link");
  await assertFails(uploadBytes(ref(gmStorage(), `games/${GAME}/library/theme.ogg`), bytes, { contentType: "audio/ogg" }));
  await assertFails(uploadBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), `games/${GAME}/library/mine.pdf`), bytes, { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(gmStorage(), `games/${GAME}/library/page.html`), bytes, { contentType: "text/html" }));
  await assertFails(uploadBytes(ref(gmStorage(), `games/${GAME}/library/x.svg`), bytes, { contentType: "image/svg+xml" }));
  await assertFails(uploadBytes(ref(gmStorage(), `games/${GAME}/library/big.pdf`), new Uint8Array(20 * 1024 * 1024 + 1), { contentType: "application/pdf" }));
  await assertSucceeds(getBytes(ref(env.authenticatedContext("p1", { email_verified: true }).storage(), path)));
  await assertFails(getBytes(ref(env.authenticatedContext("stranger", { email_verified: true }).storage(), path)));
});

test("library: audio is a secure link only the GM saves or changes; players can't add, edit or repoint one", async () => {
  await partyOn();
  const audio = (over: Record<string, unknown> = {}) => libEntry({ kind: "audio", name: "Rain", body: undefined, url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", ...over });
  const strip = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined));
  await assertSucceeds(setDoc(libDoc("gm", "a1"), strip(audio({ visibility: "all" }))));
  await assertFails(setDoc(libDoc("gm", "a2"), strip(audio({ url: "http://example.com/a.mp3" }))), "plain http");
  await assertFails(setDoc(libDoc("gm", "a2"), strip(audio({ url: undefined }))), "an audio entry needs its link");
  await assertSucceeds(updateDoc(libDoc("gm", "a1"), { url: "https://soundcloud.com/a/b", updatedAt: 2 }));
  // Players, even with shared notes on.
  await assertFails(setDoc(libDoc("p1", "a3"), strip(audio({ visibility: "all", createdBy: "p1", editedBy: "p1" }))));
  await assertFails(updateDoc(libDoc("p1", "a1"), { url: "https://evil.example/x.mp3", editedBy: "p1", updatedAt: 3 }), "a player can't repoint the GM's link");
  await assertFails(updateDoc(libDoc("p1", "a1"), { name: "Mine", editedBy: "p1", updatedAt: 3 }), "nor rename it");
  await assertFails(deleteDoc(libDoc("p1", "a1")));
});

// ---- People and factions (shared/people.ts) ----

const gmHalf = (who: string, id: string) => doc(as(who), "games", GAME, "libraryGm", id);
const repOf = (who: string, id: string) => doc(as(who), "games", GAME, "reputation", id);
const reputationOn = () =>
  env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { "settings.playersSeeReputation": true }));
const LABELS = ["Hostile", "Unfriendly", "Wary", "Neutral", "Friendly", "Trusted", "Allied"];

/** A faction shared with everyone, one kept secret, and a shared person with a hidden profile. */
async function seedPeople() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "games", GAME, "library", "hana"), libEntry({ kind: "faction", name: "Hana", visibility: "all", card: {} }));
    await setDoc(doc(db, "games", GAME, "library", "thumb"), libEntry({ kind: "faction", name: "The Thumb", card: {} }));
    await setDoc(doc(db, "games", GAME, "library", "olivier"), libEntry({ kind: "person", name: "Olivier", visibility: "all", card: { role: "Fixer" } }));
    await setDoc(doc(db, "games", GAME, "libraryGm", "olivier"), { profile: { role: "Fixer", faction: "thumb" }, reveal: {}, notes: "Secretly a Thumb" });
    await setDoc(doc(db, "games", GAME, "reputation", "hana"), { value: 2, labels: LABELS });
    await setDoc(doc(db, "games", GAME, "reputation", "thumb"), { value: -3, labels: LABELS });
    await setDoc(doc(db, "games", GAME, "library", "doc"), libEntry({ name: "Not a faction", visibility: "all" }));
    await setDoc(doc(db, "games", GAME, "reputation", "doc"), { value: 1, labels: LABELS });
  });
}

test("people: a person's GM half (whole profile, notes) is the GM's alone, even with the library open", async () => {
  await seedPeople();
  await libraryOn();
  await reputationOn();
  await assertSucceeds(getDoc(gmHalf("gm", "olivier")));
  await assertSucceeds(getDoc(libDoc("p1", "olivier")), "players read the shared person's card");
  await assertFails(getDoc(gmHalf("p1", "olivier")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "libraryGm")));
  await assertFails(setDoc(gmHalf("p1", "olivier"), { notes: "mine" }));
  await assertSucceeds(setDoc(gmHalf("gm", "olivier"), { profile: { role: "Fixer" }, reveal: { role: true }, notes: "x" }));
  await assertFails(setDoc(gmHalf("gm", "olivier"), { notes: "x".repeat(20_001) }));
  await assertFails(setDoc(gmHalf("gm", "olivier"), { secret: true }));
  await assertSucceeds(deleteDoc(gmHalf("gm", "olivier")));
});

test("people: cards are only for people and factions, with known fields and safe pictures", async () => {
  await assertSucceeds(setDoc(libDoc("gm", "p"), libEntry({ kind: "person", card: { role: "Fixer", faction: "hana", portrait: "https://x/p.png" } })));
  await assertSucceeds(setDoc(libDoc("gm", "f"), libEntry({ kind: "faction", card: { emblem: "https://x/e.png" } })));
  await assertFails(setDoc(libDoc("gm", "d"), libEntry({ kind: "doc", card: { role: "Fixer" } })), "documents have no card");
  await assertFails(setDoc(libDoc("gm", "p"), libEntry({ kind: "person", card: { notes: "secret" } })));
  await assertFails(setDoc(libDoc("gm", "p"), libEntry({ kind: "person", card: { portrait: "javascript:alert(1)" } })));
  await assertFails(setDoc(libDoc("gm", "p"), libEntry({ kind: "person", card: { role: "x".repeat(121) } })));
});

test("reputation: players see none while Players can see faction reputation is off (the default)", async () => {
  await seedPeople();
  await libraryOn();
  await assertSucceeds(getDoc(repOf("gm", "hana")));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "reputation")));
  await assertFails(getDoc(repOf("p1", "hana")), "shared faction, but the setting is off");
});

test("reputation: with the setting on, players read it for factions shared with them, one at a time", async () => {
  await seedPeople();
  await reputationOn();
  await assertFails(getDoc(repOf("p1", "hana")), "the library itself must be open to players too");
  await libraryOn();
  await assertSucceeds(getDoc(repOf("p1", "hana")));
  await assertFails(getDoc(repOf("p1", "thumb")), "not shared with them");
  await assertFails(getDoc(repOf("p1", "doc")), "only factions have a reputation");
  await assertFails(getDoc(repOf("p1", "nothing")), "no such faction");
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "reputation")), "no listing every faction's standing");
  await assertFails(getDoc(repOf("stranger", "hana")));
  await assertFails(setDoc(repOf("p1", "hana"), { value: 3, labels: LABELS }), "only the GM moves it");
});

test("reputation: the GM's meter stays between −3 and +3 with seven labels", async () => {
  await assertSucceeds(setDoc(repOf("gm", "hana"), { value: -3, labels: LABELS }));
  await assertSucceeds(setDoc(repOf("gm", "hana"), { value: 3, labels: LABELS }));
  await assertFails(setDoc(repOf("gm", "hana"), { value: 4, labels: LABELS }));
  await assertFails(setDoc(repOf("gm", "hana"), { value: -4, labels: LABELS }));
  await assertFails(setDoc(repOf("gm", "hana"), { value: 1.5, labels: LABELS }));
  await assertFails(setDoc(repOf("gm", "hana"), { value: 0, labels: LABELS.slice(1) }));
  await assertFails(setDoc(repOf("gm", "hana"), { value: 0, labels: LABELS, extra: 1 }));
  await assertSucceeds(deleteDoc(repOf("gm", "hana")));
});

test("Players can see faction reputation is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersSeeReputation": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersSeeReputation": true }));
});

// ---- Shared party notes ("Players can add and edit shared notes", shared/library.ts) ----

/** Turns shared notes on, with a second player, p2, in the game. */
const partyOn = () =>
  env.withSecurityRulesDisabled((ctx) =>
    updateDoc(doc(ctx.firestore(), "games", GAME), {
      "settings.playersReadLibrary": true,
      "settings.playersEditLibrary": true,
      memberIds: ["gm", "p1", "p2"],
      "members.p2": { displayName: "P2", role: "player" },
    }),
  );
const note = (by: string, over: Record<string, unknown> = {}) => libEntry({ name: "Party note", visibility: "all", createdBy: by, editedBy: by, ...over });

test("party notes: players can't add or edit anything while the setting is off (the default)", async () => {
  await seedLibrary();
  await libraryOn();
  await assertFails(setDoc(libDoc("p1", "n1"), note("p1")));
  await assertFails(updateDoc(libDoc("p1", "all"), { body: "Mine now", editedBy: "p1", updatedAt: 2 }));
});

test("party notes: with it on, a player adds a note, person or faction for everyone, signed as theirs", async () => {
  await partyOn();
  await assertSucceeds(setDoc(libDoc("p1", "n1"), note("p1")));
  await assertSucceeds(setDoc(libDoc("p1", "n2"), note("p1", { kind: "person", card: { role: "Fixer" } })));
  await assertSucceeds(setDoc(libDoc("p1", "n3"), note("p1", { kind: "faction", card: {} })));
  await assertFails(setDoc(libDoc("p1", "x"), note("p2")), "signed as someone else");
  await assertFails(setDoc(libDoc("p1", "x"), note("p1", { visibility: "gm" })), "notes are for the whole party");
  await assertFails(setDoc(libDoc("p1", "x"), note("p1", { visibility: "some", sharedWith: ["p1"] })));
  await assertFails(setDoc(libDoc("p1", "x"), note("p1", { kind: "folder", body: "" })), "folders are the GM's");
  await assertFails(setDoc(libDoc("p1", "x"), note("p1", { parent: "lore" })), "they can't file into the GM's folders");
  await assertFails(setDoc(libDoc("p1", "x"), note("p1", { kind: "pdf", url: "https://x/a.pdf" })), "no uploads");
  await assertFails(setDoc(libDoc("stranger", "x"), note("stranger")), "only people in the game");
  // Everyone reads it with the query their Library makes.
  const all = await assertSucceeds(getDocs(query(collection(as("p2"), "games", GAME, "library"), where("visibility", "==", "all"))));
  assert.deepEqual(all.docs.map((d) => d.id).sort(), ["n1", "n2", "n3"]);
});

test("party notes: anyone edits the name and description of what's shared with everyone; cards and deleting only their own", async () => {
  await seedLibrary();
  await partyOn();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "games", GAME, "library", "annsPerson"), note("p1", { kind: "person", card: { role: "Fixer" } }));
    await setDoc(doc(ctx.firestore(), "games", GAME, "library", "gmPerson"), libEntry({ kind: "person", name: "Olivier", visibility: "all", card: { role: "Clerk" } }));
  });
  const edit = (who: string, id: string, patch: Record<string, unknown>) => updateDoc(libDoc(who, id), { editedBy: who, updatedAt: 2, ...patch });
  await assertSucceeds(edit("p2", "all", { body: "Ben was here", name: "Map of the City (annotated)" }), "the GM's entry shared with everyone");
  await assertSucceeds(edit("p2", "annsPerson", { body: "Owes Ben money" }), "another player's person");
  await assertSucceeds(edit("p2", "gmPerson", { body: "Seen at the noodle shop" }));
  await assertFails(edit("p2", "gmPerson", { card: { role: "Spy" } }), "the GM's card comes from their hidden profile");
  await assertFails(edit("p2", "annsPerson", { card: { role: "Spy" } }), "only the player who made it changes its card");
  await assertSucceeds(edit("p1", "annsPerson", { card: { role: "Spy", faction: "hana" } }));
  await assertFails(edit("p2", "all", { body: "x", editedBy: "p1" }), "edits are signed by who made them");
  await assertFails(edit("p2", "all", { visibility: "gm" }), "they can't unshare it");
  await assertFails(edit("p2", "all", { parent: "folder" }));
  await assertFails(edit("p1", "p1only", { body: "x" }), "only what's shared with the whole party");
  await assertFails(edit("p1", "secret", { body: "x" }));
  await assertFails(deleteDoc(libDoc("p2", "annsPerson")), "only who made it deletes it");
  await assertFails(deleteDoc(libDoc("p1", "all")), "the GM's entries stay");
  await assertSucceeds(deleteDoc(libDoc("p1", "annsPerson")));
  // The GM's hidden details stay out of reach.
  await assertFails(setDoc(gmHalf("p1", "gmPerson"), { notes: "x" }));
  await assertFails(setDoc(repOf("p1", "hana"), { value: 3, labels: LABELS }));
});

test("Players can add and edit shared notes is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersEditLibrary": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersEditLibrary": true }));
});

test("storage: with shared notes on, players upload pictures to their own party folder only", async () => {
  const bytes = new Uint8Array([137, 80, 78, 71]);
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/party/p1/a.png`), bytes, { contentType: "image/png" }), "setting off");
  await partyOn();
  await assertSucceeds(uploadBytes(ref(st("p1"), `games/${GAME}/party/p1/a.png`), bytes, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/party/p2/a.png`), bytes, { contentType: "image/png" }), "someone else's folder");
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/party/p1/a.svg`), bytes, { contentType: "image/svg+xml" }));
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/party/p1/big.png`), new Uint8Array(5 * 1024 * 1024 + 1), { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/assets/library/a.png`), bytes, { contentType: "image/png" }), "the GM's assets stay the GM's");
  await assertSucceeds(getBytes(ref(st("p2"), `games/${GAME}/party/p1/a.png`)), "everyone in the game sees it");
  await assertFails(getBytes(ref(st("stranger"), `games/${GAME}/party/p1/a.png`)));
});

// ---- Quests and clues (shared/quests.ts) ----

const pubQuest = (over: Record<string, unknown> = {}) => ({
  title: "The stolen prototype",
  status: "active",
  body: "",
  visibility: "all",
  sharedWith: [],
  objectives: [{ id: "o1", text: "Find the buyer", done: false }],
  clues: [],
  log: [],
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const questDoc = (who: string, id: string) => doc(as(who), "games", GAME, "quests", id);
const questGmDoc = (who: string, id: string) => doc(as(who), "games", GAME, "questsGm", id);

async function seedQuests() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "games", GAME, "quests", "open"), pubQuest());
    await setDoc(doc(db, "games", GAME, "quests", "secret"), pubQuest({ title: "The GM's plan", visibility: "gm" }));
    await setDoc(doc(db, "games", GAME, "quests", "p1only"), pubQuest({ title: "Ann's errand", visibility: "some", sharedWith: ["p1"] }));
    await setDoc(doc(db, "games", GAME, "questsGm", "open"), { ...pubQuest(), objectives: [{ id: "o2", text: "Hidden goal", done: false, hidden: true }], notes: "Secret" });
  });
}

test("quests: players read the quests shared with them in every game, even one saved with the old setting off", async () => {
  await seedQuests();
  await setSetting("playersSeeQuests", false);
  await assertSucceeds(getDoc(questDoc("p1", "open")));
});

test("quests: players read the quests shared with them, never the GM's half", async () => {
  await seedQuests();
  await assertSucceeds(getDoc(questDoc("p1", "open")));
  await assertSucceeds(getDoc(questDoc("p1", "p1only")));
  await assertFails(getDoc(questDoc("p1", "secret")));
  const all = await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "quests"), where("visibility", "==", "all"))));
  assert.deepEqual(all.docs.map((d) => d.id), ["open"]);
  const mine = await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "quests"), where("sharedWith", "array-contains", "p1"))));
  assert.deepEqual(mine.docs.map((d) => d.id), ["p1only"]);
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "quests")), "no asking for everything");
  await assertFails(getDoc(questGmDoc("p1", "open")), "hidden objectives, clues and notes are the GM's");
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "questsGm")));
  await assertFails(getDoc(questDoc("stranger", "open")));
  await assertFails(setDoc(questDoc("p1", "open"), pubQuest({ status: "done" })), "players can't change quests");
  await assertFails(setDoc(questGmDoc("p1", "open"), pubQuest()));
});

test("quests: the GM's quests are checked for shape and size", async () => {
  await assertSucceeds(setDoc(questDoc("gm", "q"), pubQuest()));
  await assertSucceeds(setDoc(questGmDoc("gm", "q"), { ...pubQuest(), notes: "x", paidAt: 5, reward: { ahn: 5 } }));
  await assertFails(setDoc(questDoc("gm", "q"), pubQuest({ status: "won" })));
  await assertFails(setDoc(questDoc("gm", "q"), pubQuest({ title: "" })));
  await assertFails(setDoc(questDoc("gm", "q"), pubQuest({ notes: "leak" })), "notes don't belong where players read");
  await assertFails(setDoc(questDoc("gm", "q"), pubQuest({ visibility: "all", sharedWith: ["p1"] })));
  await assertFails(setDoc(questDoc("gm", "q"), pubQuest({ objectives: Array.from({ length: 31 }, (_, i) => ({ id: `o${i}`, text: "x", done: false })) })));
  await assertFails(setDoc(questGmDoc("gm", "q"), { ...pubQuest(), notes: "x".repeat(20_001) }));
  await assertSucceeds(deleteDoc(questDoc("gm", "q")));
  await assertSucceeds(deleteDoc(questGmDoc("gm", "q")));
});

test("the host's table save can record which quests it paid", async () => {
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], questsPaid: { q1: 5 } }));
});

test("Players can see the quest log is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersSeeQuests": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersSeeQuests": true }));
});

test("Players can open the rules reference is a Game setting only the GM changes", async () => {
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersOpenRules": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersOpenRules": true }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.playersSeeCalendar": true }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.playersSeeCalendar": true }));
});

// ---- Sessions and recaps (shared/sessions.ts) ----

const FRI = Date.UTC(2026, 11, 4, 19, 0);
const planned = (over: Record<string, unknown> = {}) => ({
  title: "Session 5",
  options: [{ id: "a", at: FRI }, { id: "b", at: FRI + 86_400_000 }],
  rsvps: {},
  status: "planned",
  createdAt: 1,
  updatedAt: 1,
  ...over,
});
const sessionDoc = (who: string, id = "s1") => doc(as(who), "games", GAME, "sessions", id);
const setSetting = (key: string, on: boolean) =>
  env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { [`settings.${key}`]: on }));
const addP2 = () =>
  env.withSecurityRulesDisabled((ctx) =>
    updateDoc(doc(ctx.firestore(), "games", GAME), { memberIds: ["gm", "p1", "p2"], "members.p2": { displayName: "P2", role: "player" } }),
  );

test("sessions: the GM plans them; players read them in every game, even one saved with the old setting off", async () => {
  await assertSucceeds(setDoc(sessionDoc("gm"), planned()));
  await assertFails(setDoc(sessionDoc("p1", "s2"), planned()), "players can't plan sessions");
  await setSetting("playersSeeSchedule", false);
  await assertSucceeds(getDoc(sessionDoc("p1")));
  await assertSucceeds(updateDoc(sessionDoc("p1"), { "rsvps.p1": { a: "yes" } }));
  await assertFails(getDoc(sessionDoc("stranger")));
  // Checked for shape.
  await assertFails(setDoc(sessionDoc("gm", "s3"), planned({ status: "lost" })));
  // An availability poll offers up to ten times, and players answer up to ten.
  await assertSucceeds(setDoc(sessionDoc("gm", "s4"), planned({ options: Array.from({ length: 10 }, (_, i) => ({ id: `o${i}`, at: FRI + i * 86_400_000 })) })));
  await assertSucceeds(updateDoc(sessionDoc("p1", "s4"), { "rsvps.p1": Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`o${i}`, "yes"])) }));
  await assertFails(updateDoc(sessionDoc("p1", "s4"), { "rsvps.p1": Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`o${i}`, "yes"])) }));
  await assertFails(setDoc(sessionDoc("gm", "s3"), planned({ options: Array.from({ length: 11 }, (_, i) => i) })));
  await assertFails(setDoc(sessionDoc("gm", "s3"), planned({ secret: true })));
});

test("sessions: only members RSVP, and only to their own answers", async () => {
  await assertSucceeds(setDoc(sessionDoc("gm"), planned()));
  await addP2();
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "sessions")));
  await assertSucceeds(updateDoc(sessionDoc("p1"), { "rsvps.p1": { a: "yes", b: "maybe" } }));
  await assertSucceeds(updateDoc(sessionDoc("p2"), { "rsvps.p2": { a: "no" } }));
  await assertFails(updateDoc(sessionDoc("p1"), { "rsvps.p2": { a: "yes" } }), "someone else's answer");
  await assertFails(updateDoc(sessionDoc("p1"), { "rsvps.p1": { a: "definitely" } }));
  await assertFails(updateDoc(sessionDoc("p1"), { title: "Mine now" }));
  await assertFails(updateDoc(sessionDoc("p1"), { chosen: "a" }), "only the GM picks the time");
  await assertFails(getDoc(sessionDoc("stranger")));
  await assertFails(updateDoc(sessionDoc("stranger"), { "rsvps.stranger": { a: "yes" } }), "only members RSVP");
  // A played session's answers are settled.
  await assertSucceeds(updateDoc(sessionDoc("gm"), { status: "played", endedAt: 5, attended: ["p1"], logLines: 3 }));
  await assertFails(updateDoc(sessionDoc("p1"), { "rsvps.p1": { a: "no" } }));
  // A kicked player loses access.
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { memberIds: ["gm", "p1"], "members.p2": deleteField() }));
  await assertFails(getDoc(sessionDoc("p2")));
});

test("sessions: the next session on the game doc is the GM's to set, and checked; gm/schedule is the GM's alone", async () => {
  const next = { id: "s1", title: "Session 5", at: FRI, proposed: true, options: 2 };
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { nextSession: next }));
  await assertFails(updateDoc(doc(as("gm"), "games", GAME), { nextSession: { ...next, extra: 1 } }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { nextSession: { ...next, title: "Mine" } }));
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { nextSession: deleteField() }));
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "gm", "schedule"), { nextSession: next }));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "schedule")));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "gm", "schedule"), { nextSession: next }));
});

const recapEntry = (over: Record<string, unknown> = {}) => ({
  kind: "doc", name: "Session 5 recap (4 Dec)", visibility: "gm", sharedWith: [], body: "Notes", recap: true, sessionId: "s1", createdAt: 1, updatedAt: 1, ...over,
});

test("recaps: players read a recap once it's shared with everyone, even in a game saved with the old setting off", async () => {
  await assertSucceeds(setDoc(libDoc("gm", "r1"), recapEntry()));
  await assertSucceeds(setDoc(libDoc("gm", "r2"), recapEntry({ visibility: "all" })));
  await assertSucceeds(setDoc(libDoc("gm", "lore"), recapEntry({ recap: false, sessionId: "", visibility: "all", name: "Lore" })));
  await assertFails(setDoc(libDoc("gm", "bad"), recapEntry({ kind: "image" })), "only documents are recaps");
  await setSetting("playersReadRecaps", false);
  await assertSucceeds(getDoc(libDoc("p1", "r2")));
  await assertFails(getDoc(libDoc("p1", "r1")), "not shared yet");
  await assertFails(getDoc(libDoc("p1", "lore")), "the rest of the library stays closed");
  await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "library"), where("recap", "==", true), where("visibility", "==", "all"))));
  await assertFails(getDoc(libDoc("stranger", "r2")));
  await assertFails(updateDoc(libDoc("p1", "r2"), { body: "edited" }));
});

test("storage: the GM saves a session's log as JSON; only the GM reads it (it keeps what the GM hid)", async () => {
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  const json = new TextEncoder().encode(JSON.stringify({ lines: ["a"] }));
  const path = `games/${GAME}/sessions/s1/log.json`;
  await assertFails(uploadBytes(ref(st("p1"), path), json, { contentType: "application/json" }));
  await assertFails(uploadBytes(ref(st("gm"), path), json, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(ref(st("gm"), path), json, { contentType: "application/json" }));
  await assertSucceeds(getBytes(ref(st("gm"), path)));
  await assertFails(getBytes(ref(st("p1"), path)));
  await assertFails(listAll(ref(st("p1"), `games/${GAME}/sessions/s1`)));
  await assertFails(getBytes(ref(st("stranger"), path)));
});

// ---- Private messages (shared/messages.ts) ----

const threadDoc = (who: string, id = "t1") => doc(as(who), "games", GAME, "messages", id);
const postDoc = (who: string, id: string, thread = "t1") => doc(as(who), "games", GAME, "messages", thread, "posts", id);
const newThread = (members: string[], by = "gm", over: Record<string, unknown> = {}) => ({ members, createdBy: by, createdAt: 1, updatedAt: 1, ...over });
const post = (by: string, text = "hello") => ({ by, text, at: 2 });

test("messages: the GM messages any player; only the people in a thread read it", async () => {
  await addP2();
  await assertSucceeds(setDoc(threadDoc("gm"), newThread(["gm", "p1"])));
  await assertSucceeds(setDoc(postDoc("gm", "m1"), post("gm")));
  await assertSucceeds(getDoc(threadDoc("p1")));
  await assertSucceeds(getDoc(postDoc("p1", "m1")));
  await assertSucceeds(getDocs(query(collection(as("p1"), "games", GAME, "messages"), where("members", "array-contains", "p1"))));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "messages", "t1", "posts")));
  await assertFails(getDoc(threadDoc("p2")), "not in the thread");
  await assertFails(getDoc(postDoc("p2", "m1")));
  await assertFails(getDocs(collection(as("p2"), "games", GAME, "messages", "t1", "posts")));
  await assertFails(getDoc(postDoc("stranger", "m1")));
  // Threads hold only people in the game, the GM always among them.
  await assertFails(setDoc(threadDoc("gm", "t2"), newThread(["gm", "stranger"])));
  await assertFails(setDoc(threadDoc("gm", "t2"), newThread(["p1", "p2"])));
  await assertFails(setDoc(postDoc("gm", "m2"), post("p1")), "signed as someone else");
});

test("messages: players write to the GM in every game, never player to player, and kicked players lose access", async () => {
  await addP2();
  await setSetting("playersMessageGm", false);
  await assertSucceeds(setDoc(threadDoc("p1"), newThread(["gm", "p1"], "p1")));
  await assertSucceeds(setDoc(postDoc("p1", "m1"), post("p1")));
  await assertSucceeds(updateDoc(threadDoc("p1"), { last: { by: "p1", text: "hello", at: 2 }, "readAt.p1": 2, updatedAt: 2 }));
  await assertFails(setDoc(threadDoc("p1", "t2"), newThread(["p1", "p2"], "p1")), "no player-to-player threads");
  await assertFails(setDoc(threadDoc("p1", "t3"), newThread(["gm", "p1", "p2"], "p1")), "players don't start groups");
  await assertFails(setDoc(postDoc("p2", "m2"), post("p2")), "not in the thread");
  await assertFails(updateDoc(threadDoc("p1"), { members: ["gm", "p1", "p2"] }));
  await assertFails(updateDoc(threadDoc("p1"), { "readAt.gm": 99 }), "only your own read mark");
  await assertFails(updateDoc(threadDoc("p1"), { last: { by: "gm", text: "forged", at: 9 } }));
  await env.withSecurityRulesDisabled((ctx) => updateDoc(doc(ctx.firestore(), "games", GAME), { memberIds: ["gm", "p2"], "members.p1": deleteField() }));
  await assertFails(getDoc(threadDoc("p1")));
  await assertFails(getDoc(postDoc("p1", "m1")));
  await assertFails(setDoc(postDoc("p1", "m3"), post("p1")));
});

test("messages: the host can't save them in the table, so they never reach the board or the log", async () => {
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], messages: [] }));
});

// ---- Package imports (shared/packages.ts) ----

test("package imports: only the GM leaves maps, scenes and playlists in the inbox for the GM screen", async () => {
  const inbox = (who: string) => doc(as(who), "games", GAME, "inbox", "i1");
  const parts = { parts: { maps: [{ id: "m9", name: "Imported", width: 8, height: 6, tokens: {}, positions: {} }] }, from: "Warehouse pack", createdAt: 1 };
  await assertFails(setDoc(inbox("p1"), parts));
  await assertSucceeds(setDoc(inbox("gm"), parts));
  await assertFails(getDoc(inbox("p1")));
  await assertSucceeds(getDoc(inbox("gm")));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "inbox", "i2"), { ...parts, extra: true }));
  await assertSucceeds(deleteDoc(inbox("gm")));
});

test("storage: imported images and PDFs land in the GM's folders only; audio isn't uploaded", async () => {
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  const png = new Uint8Array([137, 80, 78, 71]);
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/assets/imports/a.png`), png, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/library/imports/a.pdf`), png, { contentType: "application/pdf" }));
  await assertFails(uploadBytes(ref(st("gm"), `games/${GAME}/library/imports/a.mp3`), png, { contentType: "audio/mpeg" }));
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/assets/imports/b.png`), png, { contentType: "image/png" }));
});

// ---- The public Workshop (shared/workshop.ts): only the Cloud Functions write it. ----

async function seedWorkshop() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    const base = { title: "T", creatorUid: "ada", type: "map", version: 1, hidden: false, unlisted: false, updatedAt: 1 };
    await setDoc(doc(db, "workshop", "open"), { ...base, visible: true, listed: true });
    await setDoc(doc(db, "workshop", "unlisted"), { ...base, unlisted: true, visible: true, listed: false });
    await setDoc(doc(db, "workshop", "hidden"), { ...base, hidden: true, visible: false, listed: false });
    await setDoc(doc(db, "workshop", "pending"), { ...base, version: 0, visible: false, listed: false });
    await setDoc(doc(db, "workshop", "open", "comments", "c1"), { by: "p1", text: "Nice", at: 1 });
    await setDoc(doc(db, "workshop", "hidden", "comments", "c1"), { by: "p1", text: "Nice", at: 1 });
    await setDoc(doc(db, "workshopRatings", "open_p1"), { listingId: "open", uid: "p1", stars: 4 });
    await setDoc(doc(db, "reports", "r1"), { listingId: "open", by: "p1", open: true, at: 1 });
    await setDoc(doc(db, "publicProfiles", "ada"), { name: "Ada", adds: 0, trusted: false, bytes: 0 });
  });
}
const asAdmin = (uid: string) => env.authenticatedContext(uid, { admin: true }).firestore();

test("workshop: no client writes listings, comments, ratings, reports or profiles, not even an admin", async () => {
  await seedWorkshop();
  for (const who of [as("ada"), as("p1"), asAdmin("boss")]) {
    await assertFails(setDoc(doc(who, "workshop", "new"), { title: "X", creatorUid: "ada", visible: true, listed: true }));
    await assertFails(updateDoc(doc(who, "workshop", "open"), { adds: 999 }));
    await assertFails(deleteDoc(doc(who, "workshop", "open")));
    await assertFails(setDoc(doc(who, "workshop", "open", "comments", "c2"), { by: "p1", text: "Hi", at: 2 }));
    await assertFails(setDoc(doc(who, "workshopRatings", "open_p1"), { listingId: "open", uid: "p1", stars: 5 }));
    await assertFails(setDoc(doc(who, "reports", "r2"), { listingId: "open", by: "p1", open: true }));
    await assertFails(setDoc(doc(who, "publicProfiles", "ada"), { name: "Ada", trusted: true }));
    await assertFails(setDoc(doc(who, "workshopLimits", "p1"), {}));
  }
});

test("workshop: hidden and pending listings aren't readable; an unlisted one opens by its link only", async () => {
  await seedWorkshop();
  await assertSucceeds(getDoc(doc(as("p1"), "workshop", "open")));
  await assertSucceeds(getDoc(doc(as("p1"), "workshop", "unlisted")));
  await assertFails(getDoc(doc(as("p1"), "workshop", "hidden")));
  await assertFails(getDoc(doc(as("p1"), "workshop", "pending")));
  await assertFails(getDoc(doc(anon(), "workshop", "open")));
  // Browse and search ask for listed ones: the unlisted one isn't among them, and asking for all is refused.
  const listed = await assertSucceeds(getDocs(query(collection(as("p1"), "workshop"), where("listed", "==", true))));
  assert.deepEqual(listed.docs.map((d) => d.id), ["open"]);
  await assertFails(getDocs(collection(as("p1"), "workshop")));
  // Its creator sees all of theirs (pending and hidden too), and an admin sees everything.
  await assertSucceeds(getDoc(doc(as("ada"), "workshop", "hidden")));
  await assertSucceeds(getDocs(query(collection(as("ada"), "workshop"), where("creatorUid", "==", "ada"))));
  await assertSucceeds(getDocs(query(collection(asAdmin("boss"), "workshop"), where("pending", "==", true))));
  // Comments follow their listing.
  await assertSucceeds(getDoc(doc(as("p1"), "workshop", "open", "comments", "c1")));
  await assertFails(getDoc(doc(as("p1"), "workshop", "hidden", "comments", "c1")));
});

test("workshop: your own rating only; reports for admins only; public profiles for anyone signed in", async () => {
  await seedWorkshop();
  await assertSucceeds(getDoc(doc(as("p1"), "workshopRatings", "open_p1")));
  await assertFails(getDoc(doc(as("p2"), "workshopRatings", "open_p1")));
  await assertFails(getDoc(doc(as("p1"), "reports", "r1")));
  await assertSucceeds(getDoc(doc(asAdmin("boss"), "reports", "r1")));
  await assertSucceeds(getDoc(doc(as("p1"), "publicProfiles", "ada")));
  await assertFails(getDoc(doc(anon(), "publicProfiles", "ada")));
});

test("workshop: only the GM reads which listings a game added; nobody writes it", async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "games", GAME, "gm", "workshop"), { added: {} }));
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME, "gm", "workshop")));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "workshop")));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "gm", "workshop"), { added: {} }));
});

test("workshop storage: creators upload only to their own folder, in its one slot; nobody reads packages", async () => {
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  const zip = new Uint8Array([0x50, 0x4b, 3, 4]);
  await assertSucceeds(uploadBytes(ref(st("ada"), "workshopUploads/ada/upload.solp"), zip, { contentType: "application/zip" }));
  // Publishing again replaces the upload rather than adding another file.
  await assertSucceeds(uploadBytes(ref(st("ada"), "workshopUploads/ada/upload.solp"), zip, { contentType: "application/zip" }));
  await assertFails(uploadBytes(ref(st("ada"), "workshopUploads/ada/u2.solp"), zip, { contentType: "application/zip" }), "one slot per account");
  await assertFails(uploadBytes(ref(st("p1"), "workshopUploads/ada/upload.solp"), zip, { contentType: "application/zip" }));
  await assertFails(uploadBytes(ref(st("ada"), "workshopUploads/ada/upload.solp"), zip, { contentType: "image/svg+xml" }));
  await assertSucceeds(uploadBytes(ref(st("ada"), "workshopUploads/ada/upload.thumb"), new Uint8Array([0x89, 0x50]), { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("ada"), "workshopUploads/ada/other.thumb"), new Uint8Array([0x89, 0x50]), { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("ada"), "workshopUploads/ada/upload.thumb"), new Uint8Array(600 * 1024), { contentType: "image/png" }));
  await assertFails(getBytes(ref(st("ada"), "workshopUploads/ada/upload.solp")));
  await assertFails(uploadBytes(ref(st("ada"), "workshop/l1/1/package.solp"), zip, { contentType: "application/zip" }));
  await assertFails(getBytes(ref(st("ada"), "workshop/l1/1/package.solp")));
});

// ---- Co-GMs (shared/gms.ts): a member whose role is "gm" is a GM everywhere but ownership. ----

async function addCoGm() {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "games", GAME), {
      memberIds: ["gm", "p1", "co"],
      "members.co": { displayName: "Co", role: "gm" },
    });
  });
}

test("co-GMs: read and save the table, host it, answer connections, and use the GM's documents", async () => {
  await addCoGm();
  const co = as("co");
  await assertSucceeds(getDoc(doc(co, "games", GAME, "table", "state")));
  await assertSucceeds(setDoc(doc(co, "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [] }));
  await assertSucceeds(getDoc(doc(co, "games", GAME, "gm", "notes")));
  await assertSucceeds(getDoc(doc(co, "games", GAME, "gm", "meta")));
  await assertSucceeds(setDoc(doc(co, "games", GAME, "session", "host"), { sessionId: "s", hostUid: "co", startedAt: 1 }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "games", GAME, "signals", "sig"), { uid: "p1", sessionId: "s", offer: "x", createdAt: 1 });
  });
  await assertSucceeds(updateDoc(doc(co, "games", GAME, "signals", "sig"), { answer: "y" }));
  await assertSucceeds(setDoc(doc(co, "games", GAME, "items", "sword"), { name: "Sword" }));
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "games", GAME, "characters", "p1"), { ownerId: "p1", rank: 9 });
  });
  await assertSucceeds(updateDoc(doc(co, "games", GAME, "characters", "p1"), { rank: 8 }));
  // A player still can't.
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "table", "state")));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "notes")));
});

test("co-GMs: change the game's name and settings, but not who's in it or their roles", async () => {
  await addCoGm();
  const game = doc(as("co"), "games", GAME);
  await assertSucceeds(updateDoc(game, { name: "Renamed" }));
  await assertSucceeds(updateDoc(game, { "settings.fog": true }));
  await assertFails(updateDoc(game, { memberIds: ["gm", "co"], members: { gm: { displayName: "GM", role: "gm" }, co: { displayName: "Co", role: "gm" } } }));
  await assertFails(updateDoc(game, { "members.p1.role": "gm" }));
  await assertFails(updateDoc(game, { gmId: "co" }));
  // Nor can a co-GM make themselves the owner, or a player make themselves a GM.
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "members.p1.role": "gm" }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.fog": false }));
});

test("co-GMs: storage like the GM: upload maps, list folders, read session logs", async () => {
  await addCoGm();
  const st = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).storage();
  const png = new Uint8Array([137, 80, 78, 71]);
  await assertSucceeds(uploadBytes(ref(st("co"), `games/${GAME}/assets/maps/a.png`), png, { contentType: "image/png" }));
  await assertSucceeds(listAll(ref(st("co"), `games/${GAME}/assets`)));
  await assertSucceeds(uploadBytes(ref(st("co"), `games/${GAME}/sessions/s1/log.json`), png, { contentType: "application/json" }));
  await assertSucceeds(getBytes(ref(st("co"), `games/${GAME}/sessions/s1/log.json`)));
  // The owner's files stay editable by every GM (a handed-over game keeps them).
  await assertSucceeds(uploadBytes(ref(st("gm"), `games/${GAME}/users/gm/messages/x.png`), png, { contentType: "image/png" }));
  await assertSucceeds(uploadBytes(ref(st("co"), `games/${GAME}/users/gm/messages/x.png`), png, { contentType: "image/png" }));
  await assertFails(uploadBytes(ref(st("p1"), `games/${GAME}/assets/maps/b.png`), png, { contentType: "image/png" }));
  await assertFails(getBytes(ref(st("p1"), `games/${GAME}/sessions/s1/log.json`)));
});

test("after a handover, the new owner reads and edits everything the old GM made", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, "games", GAME, "enemies", "boss"), { name: "Boss" });
    await setDoc(doc(db, "games", GAME, "libraryGm", "e1"), { notes: "secret" });
    await updateDoc(doc(db, "games", GAME), { gmId: "p1", "members.p1.role": "gm", "members.gm.role": "player" });
  });
  const p1 = as("p1");
  await assertSucceeds(getDoc(doc(p1, "games", GAME, "table", "state")));
  await assertSucceeds(getDoc(doc(p1, "games", GAME, "gm", "notes")));
  await assertSucceeds(setDoc(doc(p1, "games", GAME, "enemies", "boss"), { name: "Big boss" }));
  await assertSucceeds(getDoc(doc(p1, "games", GAME, "libraryGm", "e1")));
  // The old GM, now a player, can't.
  await assertFails(getDoc(doc(as("gm"), "games", GAME, "table", "state")));
  await assertFails(getDoc(doc(as("gm"), "games", GAME, "libraryGm", "e1")));
  await assertFails(setDoc(doc(as("gm"), "games", GAME, "enemies", "boss"), { name: "Mine" }));
});

test("Discord: nobody reads or writes the webhook secret from a browser, a GM included; GMs turn events on", async () => {
  await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "games", GAME, "secret", "discord"), { url: "https://discord.com/api/webhooks/1/x", by: "gm", at: 1 }));
  for (const uid of ["gm", "p1", "stranger"]) {
    await assertFails(getDoc(doc(as(uid), "games", GAME, "secret", "discord")));
    await assertFails(setDoc(doc(as(uid), "games", GAME, "secret", "discord"), { url: "https://evil.example/hook" }));
    await assertFails(deleteDoc(doc(as(uid), "games", GAME, "secret", "discord")));
  }
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.discord.events.combat": true }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.discord.events.combat": false }));
});

// ---- Spectators and the watch link (shared/watch.ts) ----

const CODE = "abcdefghjkmnpqrstuvw";
const spectator = (uid: string) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore();

test("an anonymous sign-in isn't an account: it can't read games or write its own user doc", async () => {
  await assertFails(getDoc(doc(spectator("p1"), "games", GAME)));
  await assertFails(setDoc(doc(spectator("anon1"), "users", "anon1"), { displayName: "x" }));
});

test("watch links: only the game's GM makes, replaces or removes one; anyone signed in opens one by code, never lists them", async () => {
  await assertFails(setDoc(doc(as("p1"), "watch", CODE), { gameId: GAME, createdAt: 1 }));
  await assertFails(setDoc(doc(as("gm"), "watch", "short"), { gameId: GAME, createdAt: 1 }));
  await assertFails(setDoc(doc(as("gm"), "watch", CODE), { gameId: GAME, createdAt: 1, extra: true }));
  await assertSucceeds(setDoc(doc(as("gm"), "watch", CODE), { gameId: GAME, createdAt: 1 }));
  await assertSucceeds(getDoc(doc(spectator("anon1"), "watch", CODE)));
  await assertFails(getDocs(collection(spectator("anon1"), "watch")));
  await assertFails(getDoc(doc(anon(), "watch", CODE)));
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "gm", "watch"), { code: CODE }));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "gm", "watch")));
  await assertFails(deleteDoc(doc(as("p1"), "watch", CODE)));
  await assertSucceeds(deleteDoc(doc(as("gm"), "watch", CODE)));
});

test("a spectator registers with the current code, then may read the session and ask to connect; a dead code stops it", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), "watch", CODE), { gameId: GAME, createdAt: 1 });
    await setDoc(doc(ctx.firestore(), "games", GAME, "session", "host"), { sessionId: "s1" });
  });
  const s = spectator("anon1");
  const offer = { uid: "anon1", sessionId: "s1", offer: "sdp", createdAt: 1 };
  await assertFails(getDoc(doc(s, "games", GAME, "session", "host")));
  await assertFails(setDoc(doc(s, "games", GAME, "signals", "w1"), offer));
  await assertFails(setDoc(doc(s, "games", GAME, "watchers", "anon1"), { code: "zzzzzzzzzzzzzzzzzzzz", at: 1 }));
  await assertFails(setDoc(doc(s, "games", GAME, "watchers", "other"), { code: CODE, at: 1 }));
  await assertSucceeds(setDoc(doc(s, "games", GAME, "watchers", "anon1"), { code: CODE, at: 1 }));
  await assertSucceeds(getDoc(doc(s, "games", GAME, "session", "host")));
  await assertSucceeds(setDoc(doc(s, "games", GAME, "signals", "w1"), offer));
  await assertFails(getDoc(doc(s, "games", GAME, "table", "state")));
  await assertFails(getDoc(doc(s, "games", GAME, "characters", "p1")));
  await assertSucceeds(getDoc(doc(as("gm"), "games", GAME, "watchers", "anon1")));
  await assertFails(getDoc(doc(as("p1"), "games", GAME, "watchers", "anon1")));
  // The GM makes a new link: the old registration no longer opens anything.
  await assertSucceeds(deleteDoc(doc(as("gm"), "watch", CODE)));
  await assertFails(getDoc(doc(s, "games", GAME, "session", "host")));
  await assertFails(setDoc(doc(s, "games", GAME, "signals", "w2"), offer));
});

test("the saved table may hold area templates", async () => {
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], areas: [] }));
});

test("the saved table may hold combat teams", async () => {
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], teams: [{ id: "watch", name: "City Watch", color: "#8fb35a", peace: ["party"] }] }));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "table", "state"), { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], teams: [] }));
});

test("starting kits: members read them, only the GM writes them, within limits", async () => {
  const kit = { name: "Blade", description: "Quick blade", build: { weapons: [] }, createdAt: 1 };
  const ref = (who: string, id = "k1") => doc(as(who), "games", GAME, "kits", id);
  await assertSucceeds(setDoc(ref("gm"), kit));
  await assertSucceeds(getDocs(collection(as("p1"), "games", GAME, "kits")));
  await assertFails(getDocs(collection(as("stranger"), "games", GAME, "kits")));
  await assertFails(setDoc(ref("p1", "k2"), kit));
  await assertFails(deleteDoc(ref("p1")));
  await assertFails(setDoc(ref("gm", "k3"), { ...kit, name: "x".repeat(61) }));
  await assertFails(setDoc(ref("gm", "k4"), { ...kit, secret: true }));
  await assertSucceeds(deleteDoc(ref("gm")));
});

test("session zero: a player writes only their own answers; only they and the GM read them", async () => {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "games", GAME), { memberIds: ["gm", "p1", "p2"], "members.p2": { displayName: "P2", role: "player" } });
  });
  const ref = (who: string, uid = who) => doc(as(who), "games", GAME, "sessionZero", uid);
  const answers = { answers: { q1: "Grim and hopeful", q2: "No spiders" }, updatedAt: 1 };
  await assertSucceeds(setDoc(ref("p1"), answers));
  await assertSucceeds(getDoc(ref("p1")));
  await assertSucceeds(getDoc(ref("gm", "p1")));
  await assertSucceeds(getDocs(collection(as("gm"), "games", GAME, "sessionZero")));
  // Other players never read them, not even one at a time.
  await assertFails(getDoc(ref("p2", "p1")));
  await assertFails(getDocs(collection(as("p1"), "games", GAME, "sessionZero")));
  await assertFails(getDoc(ref("stranger", "p1")));
  // Nobody writes someone else's, not even the GM; strangers can't answer.
  await assertFails(setDoc(ref("p2", "p1"), answers));
  await assertFails(setDoc(ref("gm", "p1"), answers));
  await assertFails(setDoc(ref("stranger"), answers));
  // Only answers and a time, within limits.
  await assertFails(setDoc(ref("p2"), { ...answers, extra: true }));
  await assertFails(setDoc(ref("p2"), { answers: "lots", updatedAt: 1 }));
  await assertFails(setDoc(ref("p2"), { answers: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`q${i}`, "a"])), updatedAt: 1 }));
  await assertSucceeds(deleteDoc(ref("p1")));
});

test("session zero: the GM's questions live in the game's settings, which players can't change", async () => {
  const z = { questions: [{ id: "q1", text: "Tone?" }] };
  await assertSucceeds(updateDoc(doc(as("gm"), "games", GAME), { "settings.sessionZero": z }));
  await assertFails(updateDoc(doc(as("p1"), "games", GAME), { "settings.sessionZero": { questions: [{ id: "q1", text: "Changed?" }] } }));
});

test("the session chat saves with the table, from the GM's hosting tab only", async () => {
  const state = { map: { name: "m", width: 4, height: 4 }, tokens: {}, log: [], chat: [{ id: "c1", by: "p1", name: "Mira", text: "Hi", at: 1 }] };
  await assertSucceeds(setDoc(doc(as("gm"), "games", GAME, "table", "state"), state));
  await assertFails(setDoc(doc(as("p1"), "games", GAME, "table", "state"), state));
});
