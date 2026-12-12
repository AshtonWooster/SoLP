// End-to-end: crafting extras on the Firebase emulators. Mira's phone shows who in the party has a
// material she's missing (and asks Dov for it), combines Schematic fragments, and uses the party
// stash. The GM's Item library shows the recipe book and gives a Schematic to a player.
// Run with `npm run test:e2e -- tests/e2e/craftingPlus.mjs`. Set SHOTS_DIR for screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-craft-${run}@example.com`, password: "password123", name: "Choice GM" };
const DOV = { email: `dov-craft-${run}@example.com`, password: "password123", name: "Dov" };
const PLAYER = { email: `mira-craft-${run}@example.com`, password: "password123", name: "Mira" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account({ email, password, name }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email });
  return cred.user.uid;
}

await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Craft ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
const T = (name, extra = {}) => ({ name, description: "", kind: "item", stacking: true, maxStack: 9, updatedAt: 1, ...extra });
const recipe = (out) => ({ output: { kind: "item", itemId: out, name: "Hookline Harpoon", count: 1 }, materials: [{ itemId: "scrap", name: "Scrap Metal", count: 3 }, { itemId: "lure", name: "Lake-glass Lure", count: 1 }], ahn: 0, stats: ["smithing"], need: 12, fail: { lose: "half", ahn: false } });
const items = {
  scrap: T("Scrap Metal"),
  lure: T("Lake-glass Lure"),
  harpoon: T("Hookline Harpoon", { stacking: false, maxStack: 1 }),
  plan: T("Harpoon Schematic", { stacking: false, maxStack: 1, recipe: recipe("harpoon") }),
  rapier: T("Thorn Rapier Schematic", { stacking: false, maxStack: 1, recipe: { ...recipe("harpoon"), output: { kind: "repair", what: "any" } } }),
  torn: T("Torn plans: Thorn Rapier", { fragmentOf: "rapier", fragments: 3 }),
};
await updateDoc(doc(db, "games", gameId), { "settings.crafting": true, "settings.partyStash": true });
for (const [id, t] of Object.entries(items)) await setDoc(doc(db, "games", gameId, "items", id), t);
const inv = (list) => ({ slotCount: 9, items: list.map(([id, tid, count]) => ({ ...items[tid], updatedAt: undefined, id, templateId: tid, count })).map(({ updatedAt: _u, recipe: _r, ...i }) => i), trinket: null });
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await setDoc(doc(db, "games", gameId, "characters", miraUid), { ...blankCharacter(miraUid, "Mira"), inventory: inv([["p1", "plan", 1], ["s1", "scrap", 3], ["t1", "torn", 3]]) });
await signOut(auth);
const dovUid = await account(DOV);
await httpsCallable(fns, "joinGame")({ code });
await setDoc(doc(db, "games", gameId, "characters", dovUid), { ...blankCharacter(dovUid, "Dov"), inventory: inv([["l1", "lure", 2], ["r1", "scrap", 2]]) });
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "camp", name: "Camp", width: 10, height: 6 },
  tokens: {
    mira: { id: "mira", name: "Mira", side: "player", x: 2, y: 2, color: "#2f6a9b", ownerId: miraUid, justice: 0, resources: res },
    dov: { id: "dov", name: "Dov", side: "player", x: 3, y: 2, color: "#2f9b6a", ownerId: dovUid, justice: 0, resources: res },
  },
  log: [],
});

async function eventually(check, ms = 20_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > end) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts) {
  const bctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await bctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await bctx.newPage();
  p.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", who.email);
  await p.fill("input[type=password]", who.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));
const sheetOf = async (uid) => (await getDoc(doc(db, "games", gameId, "characters", uid))).data();

try {
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.getByRole("button", { name: "Crafting" }).click();
  const panel = phone.locator(".crafting-panel");
  await panel.locator(".craft-where-row", { hasText: "Dov has 2 Lake-glass Lure." }).waitFor({ timeout: 20_000 });
  await panel.getByRole("button", { name: "Ask Dov" }).click();
  await gm.locator(".gm-log", { hasText: "Mira asks Dov for Lake-glass Lure." }).waitFor({ timeout: 10_000 });
  console.log("Mira sees Dov has the Lure she's missing, and asks him");

  // Fragments: 3 of 3, combined into the Schematic.
  const frag = panel.locator(".craft-fragment", { hasText: "Torn plans: Thorn Rapier" });
  await frag.getByText("3 of 3 · combine into Thorn Rapier Schematic").waitFor();
  await shot(phone, "g7-craft-1-phone");
  await frag.getByRole("button", { name: "Combine" }).click();
  await eventually(async () => {
    const names = (await sheetOf(miraUid)).inventory.items.map((i) => i.name);
    assert.ok(names.includes("Thorn Rapier Schematic"));
    assert.ok(!names.includes("Torn plans: Thorn Rapier"));
  }, 30_000);
  console.log("Mira combines her fragments into the Schematic");

  // The party stash: put Scrap Metal in.
  const stash = panel.locator(".party-stash");
  await stash.scrollIntoViewIfNeeded();
  await stash.getByLabel("Something from your inventory…").selectOption({ label: "Scrap Metal ×3" });
  await stash.getByRole("button", { name: "Put 1 in" }).click();
  await stash.locator(".stash-list li", { hasText: "Scrap Metal" }).waitFor({ timeout: 15_000 });
  await gm.locator(".gm-log", { hasText: "Mira puts Scrap Metal in the party stash." }).waitFor({ timeout: 10_000 });
  await shot(phone, "g7-craft-2-stash");
  await eventually(async () => assert.equal((await sheetOf(miraUid)).inventory.items.find((i) => i.name === "Scrap Metal").count, 2), 30_000);
  console.log("Mira puts Scrap Metal in the party stash");

  // The GM's recipe book.
  await gm.goto(`${SITE}/games/${gameId}/items`);
  await gm.getByRole("button", { name: "Recipe book" }).click();
  const book = gm.locator(".recipe-book");
  await book.locator(".recipe-book-row", { hasText: "Harpoon Schematic" }).getByText("Known by Mira").waitFor({ timeout: 20_000 });
  await book.locator(".recipe-book-row", { hasText: "Thorn Rapier Schematic" }).getByText("Known by Mira").waitFor();
  await book.getByLabel("Give Harpoon Schematic to").selectOption({ label: "Dov" });
  await book.getByText("Gave Harpoon Schematic to Dov.").waitFor({ timeout: 10_000 });
  await book.locator(".recipe-book-row", { hasText: "Harpoon Schematic" }).getByText("Known by Dov, Mira").waitFor({ timeout: 10_000 });
  await shot(gm, "g7-craft-3-recipe-book", gm.locator(".equip-list"));
  console.log("The GM's recipe book shows who knows each Schematic, and gives one to Dov");

  assert.deepEqual(errors, []);
  console.log("Crafting extras e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
