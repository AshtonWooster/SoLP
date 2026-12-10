// End-to-end: the redesigned Campaign library (design/library-redesign) on the Firebase emulators,
// in a real browser. The GM browses the Shelves layout (rail, folders, list, reading drawer), opens an
// entry read-first and tags it, pins one (this device only), finds things with Quick find (Ctrl K,
// filters, game assets), opens Weapons & Armor and Pages from the rail, switches to the Card catalog
// in Settings, and uses the phone layout. A player reads a shared entry.
// Run with `npm run test:e2e -- tests/e2e/libraryRedesign.mjs`. Set SHOTS_DIR to save screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-lib-${run}@example.com`, password: "password123", name: "Ashen GM" };
const PLAYER = { email: `pl-lib-${run}@example.com`, password: "password123", name: "Wren" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account(who) {
  const cred = await createUserWithEmailAndPassword(auth, who.email, who.password);
  await updateProfile(cred.user, { displayName: who.name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: who.name, email: who.email });
  return cred.user.uid;
}

const gmUid = await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: "The Ashen City" });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), { "settings.playersReadLibrary": true }).catch(() => {});

// A library big enough to need organising.
let t = Date.now() - 50 * 86_400_000;
const E = (id, kind, name, parent = "", extra = {}) =>
  setDoc(doc(db, "games", gameId, "library", id), { kind, name, ...(parent ? { parent } : {}), visibility: "gm", sharedWith: [], createdAt: t, updatedAt: (t += 3_600_000), createdBy: gmUid, ...extra });
const folders = [["loc", "Locations", ""], ["dist", "Districts", "loc"], ["lore", "Lore", ""], ["npcs", "NPCs", ""], ["hand", "Handouts", ""], ["sess", "Session notes", ""], ["act1", "Act I: The Smoke", "sess"]];
for (const [id, name, parent] of folders) await E(id, "folder", name, parent);
const body = (name, more = "") => `# ${name}\nAsh falls like snow on the stalls. ${more}`;
await E("cinder", "doc", "Cinder Market", "dist", { body: body("The market under the bellows", "Ask for [[Mara Vell]] at the lamp-oil seller. Roll on [[Street rumours d12]]."), tags: ["clue"] });
await E("salt", "doc", "Saltgate Docks", "dist", { body: body("The docks", "A crate of seed-glass went missing from the salt warehouses."), visibility: "all" });
await E("bellows", "doc", "The Bellows", "dist", { body: body("The Bellows", "Furnaces and the Union.") });
await E("ruins", "doc", "Old Library ruins", "loc", { body: body("Ruins") });
await E("seed", "doc", "History of the Seed", "lore", { body: body("Before the city, there was the tree.") });
await E("lamps", "doc", "The Thirteen Lamps", "lore", { body: body("Each lamp guards one root of the Seed. See [[Cinder Market]].") });
for (let i = 1; i <= 3; i++) await E(`s${i}`, "doc", `Session ${i} recap`, "act1", { body: body(`Session ${i}`, i === 2 ? "We chased Quill across the Saltgate bridge. [[Cinder Market]]" : "[[Cinder Market]]"), tags: ["Act I"] });
await E("threads", "doc", "Plot threads", "sess", { body: body("Threads", "The Syndicate wants the seed-glass back. [[Cinder Market]]") });
await E("mara", "person", "Mara Vell", "npcs", { body: "Rumour-seller at the Cinder Market.", card: {}, tags: ["clue"] });
await E("quill", "person", "Harbourmaster Quill", "npcs", { body: "Runs Saltgate for the Syndicate.", card: {} });
await E("syn", "faction", "Ash Syndicate", "", { body: "Takes a tithe from every third stall.", card: {} });
await E("rumours", "table", "Street rumours d12", "", { rolls: { die: 12, rows: [{ id: "r1", text: "The lamps burn blue at midnight" }, { id: "r2", text: "A ghost walks the salt flats" }] } });
await E("ambush", "encounter", "Ambush at Saltgate", "act1", { encounter: { groups: [] } });
await E("primer", "audio", "Tavern ambience", "", { url: "https://www.youtube.com/watch?v=abc" });
await setDoc(doc(db, "games", gameId, "enemies", "dock"), { name: "Dockhand of Saltgate", side: "enemy", rank: 8, pages: [], deck: [], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "items", "bread"), { name: "Salted bread", kind: "consumable", description: "Keeps for weeks.", updatedAt: 1 });
const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
await setDoc(doc(db, "games", gameId, "pages", "cut"), { id: "cut", name: "Saltwater Cut", kind: "basic", cost: 1, type: "melee", dice: [die("d1", "slash", 6, 1)], effect: "", updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "equipment", "coat"), {
  id: "coat", kind: "armor", name: "Patched Coat", rank: 8, description: "", passives: [], pages: [],
  resistances: { slash: 1, pierce: 1.5, blunt: 0.5 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1,
});
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
// The checks below read as the GM.
await signInWithEmailAndPassword(auth, GM.email, GM.password);

async function eventually(check, ms = 10_000) {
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
const context = async (viewport, extra = {}) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1, ...extra });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library"] }));
    localStorage.setItem("solp-theme", "library");
  });
  return ctx;
};
const login = async (page, who) => {
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
};
const shot = async (page, name) => SHOTS && page.screenshot({ path: join(SHOTS, name) });

try {
  const ctx = await context({ width: 1440, height: 900 });
  const gm = await ctx.newPage();
  await login(gm, GM);

  // Shelves: the rail counts what the library already loaded; folders are left-aligned and nest.
  await gm.goto(`${SITE}/library/${gameId}`);
  const rail = gm.locator(".lib-rail");
  await rail.locator(".lib-rail-item", { hasText: "Documents" }).waitFor({ timeout: 20_000 });
  assert.match(await rail.locator(".lib-rail-item", { hasText: "Documents" }).innerText(), /Documents\s*10/);
  assert.match(await rail.locator(".lib-rail-item", { hasText: "People & factions" }).innerText(), /3/);
  await rail.getByRole("button", { name: "Open Locations" }).click();
  await rail.locator(".lib-rail-name", { hasText: "Districts" }).click();
  await gm.locator(".lib-crumbs >> text=Districts").waitFor();
  assert.deepEqual(await gm.locator(".lib-rows-open").allInnerTexts(), ["Cinder Market", "Saltgate Docks", "The Bellows"]);
  const align = await rail.locator(".lib-rail-name", { hasText: "Districts" }).evaluate((el) => getComputedStyle(el).justifyContent);
  assert.notEqual(align, "center", "folder names line up on the left");
  console.log("Shelves: rail counts, folders and the list");

  // Read first: the entry opens to read, with Linked from; Edit opens the editor, where tags are added.
  await gm.click(".lib-rows-open >> text=Cinder Market");
  await gm.locator(".lib-drawer-title", { hasText: "Cinder Market" }).waitFor();
  assert.equal(await gm.locator(".lib-drawer textarea.lib-body").count(), 0, "it opens to read, not to edit");
  assert.match(await gm.locator(".lib-drawer-links").innerText(), /Linked from 5/);
  await shot(gm, "1-shelves.png");
  await gm.click(".lib-drawer-actions >> text=Edit");
  await gm.fill('input[aria-label="Add a tag"]', "market");
  await gm.keyboard.press("Enter");
  await eventually(async () => assert.deepEqual((await getDoc(doc(db, "games", gameId, "library", "cinder"))).data().tags, ["clue", "market"]));
  await gm.click(".lib-drawer-actions >> text=Done");
  await gm.locator(".lib-drawer-tags >> text=#market").waitFor();
  console.log("Read first, then Edit; tags save");

  // Tags group across folders.
  await rail.locator(".lib-tag", { hasText: "#clue" }).click();
  await gm.locator(".lib-place-title >> text=#clue").waitFor();
  assert.deepEqual((await gm.locator(".lib-rows-open").allInnerTexts()).sort(), ["Cinder Market", "Mara Vell"]);

  // Pins stay on this device: no write.
  await gm.click(".lib-rows-open >> text=Mara Vell");
  await gm.getByRole("button", { name: "Pin", exact: true }).click();
  await rail.locator(".lib-rail-head", { hasText: "Pinned" }).waitFor();
  const pins = await gm.evaluate((g) => localStorage.getItem(`solp-library-pins:${g}`), gameId);
  assert.deepEqual(JSON.parse(pins), ["mara"]);
  console.log("Tags and pins");

  // Weapons & Armor and Pages are in the rail, and open their own editors.
  await rail.locator(".lib-rail-item", { hasText: "Weapons & Armor" }).click();
  await gm.locator(".lib-rows-open >> text=Patched Coat").click();
  await gm.locator(".lib-drawer >> text=Edit this weapon or armor").waitFor();
  assert.equal(await gm.locator(".lib-drawer a.big-button").getAttribute("href"), `/games/${gameId}/equipment?open=lib%3Acoat`);
  await rail.locator(".lib-rail-item", { hasText: "Pages" }).click();
  await gm.locator(".lib-rows-open >> text=Saltwater Cut").waitFor();
  console.log("Weapons & Armor and Pages in the library");

  // Quick find: Ctrl K, words found in text, filters, and game assets on request.
  await gm.goto(`${SITE}/library/${gameId}`);
  await rail.waitFor();
  await gm.keyboard.press("Control+k");
  const qf = gm.locator(".qf");
  await qf.waitFor();
  await gm.keyboard.type("salt");
  await qf.locator(".qf-hit >> text=Saltgate Docks").waitFor();
  const names = await qf.locator(".qf-name").allInnerTexts();
  assert.ok(names.includes("Session 2 recap"), "found in a document's text");
  assert.ok(!names.includes("Salted bread"), "assets only when asked");
  await qf.locator(".qf-switch input").check();
  await qf.locator(".qf-name >> text=Salted bread").waitFor({ timeout: 15_000 });
  await qf.locator(".qf-name >> text=Dockhand of Saltgate").waitFor();
  await shot(gm, "3-quick-find.png");
  await gm.fill(".qf-box input", "kind:person in:NPCs");
  await eventually(async () => assert.deepEqual((await qf.locator(".qf-name").allInnerTexts()).sort(), ["Harbourmaster Quill", "Mara Vell"]));
  await gm.fill(".qf-box input", "tag:act i");
  await gm.fill(".qf-box input", 'tag:"Act I"');
  await eventually(async () => assert.equal(await qf.locator(".qf-name").count(), 3));
  await gm.fill(".qf-box input", "thirteen");
  await gm.keyboard.press("Enter");
  await gm.waitForURL(/entry=lamps/);
  await gm.locator(".lib-drawer-title", { hasText: "The Thirteen Lamps" }).waitFor();
  console.log("Quick find: text, filters, assets, Enter opens");

  // Quick find works on the game's other pages too, from the top bar's Find button.
  await gm.goto(`${SITE}/games/${gameId}`);
  await gm.click(".topbar-find");
  await qf.waitFor();
  await gm.keyboard.type("bellows");
  await qf.locator(".qf-name", { hasText: "The Bellows" }).click();
  await gm.waitForURL(/\/library\/.*entry=bellows/);
  console.log("Quick find from the game page");

  // The Card catalog, picked in Settings.
  await gm.goto(`${SITE}/settings`);
  await gm.getByRole("radio", { name: /Card catalog/ }).click();
  await eventually(async () => assert.equal((await getDoc(doc(db, "users", gmUid))).data().prefs.libraryCards, true));
  await gm.goto(`${SITE}/library/${gameId}`);
  await gm.locator(".lib-shelf h2 >> text=People & factions").waitFor({ timeout: 20_000 });
  assert.match(await gm.locator(".lib-shelf").first().innerText(), /Pinned & recent/);
  await shot(gm, "2-card-catalog.png");
  await gm.locator(".lib-card", { hasText: "Saltgate Docks" }).first().click();
  await gm.locator(".lib-side-sheet .lib-drawer-title >> text=Saltgate Docks").waitFor();
  await gm.keyboard.press("Escape");
  await gm.locator(".lib-side-sheet .lib-icon-btn[aria-label=Close]").click();
  await gm.locator(".lib-shelf", { hasText: "Documents" }).getByRole("button", { name: "See all ›" }).click();
  await gm.locator(".lib-catalog-place .lib-card-name", { hasText: "History of the Seed" }).waitFor();
  console.log("Card catalog");
  await ctx.close();

  // Phones: the rail is home, a shelf is one list, an entry opens as a sheet.
  const phoneCtx = await context({ width: 390, height: 844 }, { isMobile: true, hasTouch: true });
  const phone = await phoneCtx.newPage();
  await login(phone, GM);
  await phone.goto(`${SITE}/settings`);
  await phone.getByRole("radio", { name: /^Shelves/ }).click();
  await eventually(async () => assert.equal((await getDoc(doc(db, "users", gmUid))).data().prefs.libraryCards, false));
  await phone.goto(`${SITE}/library/${gameId}`);
  await phone.locator(".lib-phone-home .lib-rail-item", { hasText: "Documents" }).waitFor({ timeout: 20_000 });
  await shot(phone, "4-phone-home.png");
  await phone.locator(".lib-phone-home .lib-rail-name", { hasText: "Lore" }).click();
  await phone.locator(".lib-rows-open >> text=The Thirteen Lamps").click();
  await phone.locator(".lib-sheet .lib-drawer-title >> text=The Thirteen Lamps").waitFor();
  await shot(phone, "5-phone-sheet.png");
  await phone.locator(".lib-sheet .lib-icon-btn[aria-label=Close]").click();
  await phone.locator(".lib-phone-back").click();
  await phone.locator(".lib-phone-home").waitFor();
  console.log("Phone layout");
  await phoneCtx.close();

  // A player reads what's shared, in the same layout, with no folders or assets.
  const pctx = await context({ width: 1440, height: 900 });
  const pl = await pctx.newPage();
  await login(pl, PLAYER);
  await pl.goto(`${SITE}/library/${gameId}`);
  const prail = pl.locator(".lib-rail");
  await prail.waitFor({ timeout: 20_000 });
  await pl.locator(".lib-rows-open >> text=Saltgate Docks").click();
  await pl.locator(".lib-drawer-title >> text=Saltgate Docks").waitFor();
  assert.equal(await prail.locator(".lib-rail-head", { hasText: "Game assets" }).count(), 0);
  assert.equal(await pl.locator(".lib-rows-open").count(), 1, "only what's shared");
  console.log("Player library");
  await pctx.close();

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Library redesign test passed");
} finally {
  await browser.close();
}
process.exit(0);
