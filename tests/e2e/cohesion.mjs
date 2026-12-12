// End-to-end: the one game shell (design/cohesion-audit) on the Firebase emulators, in a real browser.
// The GM finds the game rail on every game page with the current page marked, makes an item from the
// header's New button, renames the game by leaving the field (no Save button), and on a phone gets the
// top bar's menu (no wrapped Ctrl K) and the bottom tab bar. A player's rail has no GM pages, and their
// table view waits on a card that says who it waits for. Run with
// `npm run test:e2e -- tests/e2e/cohesion.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-co-${run}@example.com`, password: "password123", name: "Shell GM" };
const PL = { email: `pl-co-${run}@example.com`, password: "password123", name: "Shell Player" };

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
  await setDoc(doc(db, "users", cred.user.uid), { displayName: who.name, email: who.email, theme: "library" });
  return cred.user.uid;
}
await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Shell ${run}` });
const gameId = made.id;
await setDoc(doc(db, "games", gameId, "items", "ration"), { name: "Ration Bar", kind: "usable", description: "Eat it to recover 6 Health.", effects: [], updatedAt: 1 });
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
await account(PL);
await httpsCallable(fns, "joinGame")({ code });

const eventually = async (check, ms = 10_000) => {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
};

const browser = await chromium.launch();
const errors = [];
async function signIn(who, viewport) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}

try {
  const gm = await signIn(GM, { width: 1440, height: 900 });
  const rail = gm.locator("nav.game-rail");

  // Every game page has the rail, with the page you're on marked.
  for (const [path, label] of [["", "Overview"], ["/items", "Items"], ["/effects", "Effects"], ["/npcs", "Characters"], ["/equipment", "Weapons & Armor"], ["/settings", "Game settings"]]) {
    await gm.goto(`${SITE}/games/${gameId}${path}`);
    await rail.waitFor({ timeout: 20_000 });
    assert.equal((await rail.locator("[aria-current=page]").innerText()).trim(), label, `${path || "/"} marks ${label}`);
  }
  await gm.goto(`${SITE}/library/${gameId}`);
  await rail.locator("[aria-current=page]").waitFor({ timeout: 20_000 });
  // The Library has shelves of its own, so the game rail starts folded to icons there.
  assert.equal(await rail.locator("[aria-current=page]").getAttribute("data-place"), "library");
  await gm.getByRole("button", { name: "Show the page names" }).waitFor();
  console.log("The rail is on every game page, the current page marked");

  // One page header: the title, and New top right makes an item.
  await gm.goto(`${SITE}/games/${gameId}/items`);
  await gm.locator(".page-head h1", { hasText: "Items" }).waitFor({ timeout: 20_000 });
  await gm.locator(".items-studio >> text=Ration Bar").first().waitFor();
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "1-items.png") });
  await gm.locator(".page-head").getByRole("button", { name: "New item" }).click();
  await eventually(async () => assert.equal((await getDocs(collection(db, "games", gameId, "items"))).size, 2));
  console.log("New item from the page header");

  // Game settings: the name saves when you leave the field.
  await gm.goto(`${SITE}/games/${gameId}/settings`);
  const name = gm.locator('input[aria-label="Game name"]');
  await name.waitFor({ timeout: 20_000 });
  assert.equal(await gm.getByRole("button", { name: "Save name" }).count(), 0, "no Save button");
  await name.fill("The Ashen City");
  await name.blur();
  await eventually(async () => assert.equal((await getDoc(doc(db, "games", gameId))).data().name, "The Ashen City"));
  await gm.locator(".save-state.saved").first().waitFor();
  console.log("The game's name saves on leaving the field");

  // Hiding the rail's names sticks.
  await gm.getByRole("button", { name: "Hide the page names" }).click();
  await gm.locator(".shell.rail-collapsed, .game-rail.collapsed").first().waitFor();
  await gm.reload();
  await gm.getByRole("button", { name: "Show the page names" }).waitFor({ timeout: 20_000 });
  await gm.getByRole("button", { name: "Show the page names" }).click();
  console.log("The rail folds to icons and remembers it");

  // A phone: no Ctrl K hint, a menu for the links, and the tab bar instead of the rail.
  await gm.setViewportSize({ width: 390, height: 844 });
  await gm.goto(`${SITE}/games/${gameId}/items`);
  await gm.locator("nav.game-tabbar").waitFor({ timeout: 20_000 });
  assert.equal(await rail.isVisible(), false, "no rail on a phone");
  for (const kbd of await gm.locator(".topbar .lib-kbd").all()) assert.equal(await kbd.isVisible(), false, "no Ctrl K on a phone");
  const bar = await gm.locator(".topbar").boundingBox();
  assert.ok(bar.height < 90, `the top bar stays one row (${bar.height}px)`);
  await gm.getByRole("button", { name: "Menu" }).click();
  await gm.getByRole("menuitem", { name: "Log out" }).waitFor();
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "2-phone-menu.png") });
  await gm.getByRole("button", { name: "Menu" }).click();
  await gm.locator("nav.game-tabbar").getByRole("button", { name: "More" }).click();
  const sheet = gm.getByRole("dialog", { name: "All of this game's pages" });
  await sheet.getByRole("link", { name: "Game settings" }).click();
  await gm.waitForURL(`${SITE}/games/${gameId}/settings`);
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "3-phone-settings.png") });
  console.log("Phone: top bar menu and the bottom tab bar");

  // A player: no GM pages on the rail, and a waiting card that names the GM.
  const pl = await signIn(PL, { width: 1440, height: 900 });
  await pl.goto(`${SITE}/games/${gameId}/items`);
  await pl.locator("nav.game-rail").waitFor({ timeout: 20_000 });
  const links = await pl.locator("nav.game-rail a").allInnerTexts();
  for (const gmOnly of ["Run the game", "Game settings", "Maps", "VFX", "Export & import"]) assert.ok(!links.some((l) => l.includes(gmOnly)), `players don't see ${gmOnly}`);
  await pl.goto(`${SITE}/games/${gameId}/play`);
  const card = pl.locator(".waiting-card");
  await card.waitFor({ timeout: 20_000 });
  await card.locator("text=Waiting for your GM").waitFor();
  await card.getByRole("link", { name: "Back to the game" }).waitFor();
  if (SHOTS) await card.screenshot({ path: join(SHOTS, "4-waiting.png") });
  console.log("Player: their rail and the waiting card");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("cohesion: all good");
} finally {
  await browser.close();
}
process.exit(0);
