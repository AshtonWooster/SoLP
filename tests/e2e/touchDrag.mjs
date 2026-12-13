// End-to-end check that every drag-into-a-folder and drag-onto-the-map works with a finger as well as
// a mouse (src/components/dragDrop.ts): characters into folders, library entries into folders, an
// asset onto the map, maps into folders, and a Page onto another weapon. A quick swipe must still
// scroll instead of picking anything up. Run with `node scripts/test-e2e.mjs tests/e2e/touchDrag.mjs`.
// SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankNpc, blankPage, blankWeapon } from "../../shared/ruleset.ts";
import { newEntry } from "../../shared/library.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Drag GM" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await updateProfile(cred.user, { displayName: GM.name });
await setDoc(doc(db, "users", cred.user.uid), { displayName: GM.name, email: GM.email });
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Drag ${run}` });
const gameId = made.id;

// Two maps and a folder for them.
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "hall", name: "Mead hall", width: 12, height: 8 },
  maps: { cave: { id: "cave", name: "Wet cave", width: 10, height: 8, tokens: {} } },
  mapFolders: { dungeons: { name: "Dungeons" } },
  tokens: {},
  log: ["Table created."],
});
// A character folder, and a character with two weapons: one with a Page, one without.
await setDoc(doc(db, "games", gameId, "gm", "npcFolders"), { folders: { smoke: { name: "Smoke War", color: "#5b7fd6" } } });
const npc = blankNpc();
const slash = { ...blankPage("melee"), name: "Upward Slash" };
npc.name = "Rat";
npc.weapons = [
  { ...blankWeapon(), name: "Knife", pages: [slash] },
  { ...blankWeapon(), name: "Pipe", pages: [] },
];
await setDoc(doc(db, "games", gameId, "enemies", "rat"), { ...npc, updatedAt: Date.now() });
for (let i = 0; i < 4; i++) await setDoc(doc(db, "games", gameId, "enemies", `goon${i}`), { ...blankNpc(), name: `Goon ${String(i).padStart(2, "0")}`, updatedAt: Date.now() });
// A library folder and a document.
const now = Date.now();
await setDoc(doc(db, "games", gameId, "library", "lore"), newEntry("folder", { name: "Lore", now }));
await setDoc(doc(db, "games", gameId, "library", "rumours"), newEntry("doc", { name: "Rumours", now, body: "Whispers." }));
console.log(`game ${gameId}`);

const browser = await chromium.launch();
const errors = [];
const desktop = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark" };
// A tablet: touch only, no mouse.
const tablet = { viewport: { width: 1180, height: 820 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark", hasTouch: true, isMobile: true };
async function signedIn(opts) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", GM.email);
  await page.fill("input[type=password]", GM.password);
  await page.locator("button.big-button").click();
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });
const middle = async (locator) => {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  assert.ok(b, "on screen");
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

/** A real finger, through Chrome's touch input: press, hold (or not), slide to `to`, lift. */
async function fingerDrag(page, from, to, { hold = 450, before } = {}) {
  const cdp = await page.context().newCDPSession(page);
  // The target first, then the item, so the item is surely under the finger.
  const b = typeof to.x === "number" ? to : await middle(to);
  const a = await middle(from);
  const touch = (type, p) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [{ x: Math.round(p.x), y: Math.round(p.y) }] : [] });
  await touch("touchStart", a);
  await page.waitForTimeout(hold);
  for (let i = 1; i <= 12; i++) {
    await touch("touchMove", { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 });
    await page.waitForTimeout(16);
  }
  if (before) await before();
  await touch("touchEnd");
  await cdp.detach();
}
/** A mouse drag: press, move in steps, let go. */
async function mouseDrag(page, from, to) {
  const a = await middle(from);
  const b = await middle(to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 12 });
  await page.mouse.up();
}

try {
  // ---- Characters into folders, with a finger. ----
  const pad = await signedIn(tablet);
  await pad.goto(`${SITE}/games/${gameId}/npcs`);
  const folder = pad.getByRole("region", { name: "Folder Smoke War" });
  await folder.waitFor({ timeout: 30_000 });
  const rat = pad.locator(".npc-preview", { hasText: "Rat" });
  await rat.waitFor();

  // A quick swipe over a character scrolls the list; it doesn't pick the character up.
  await fingerDrag(pad, rat, folder, { hold: 0 });
  await pad.waitForTimeout(300);
  assert.equal(await folder.locator(".npc-preview", { hasText: "Rat" }).count(), 0, "a swipe doesn't file the character");
  assert.equal(await pad.locator("[data-drag-lifted], .drag-ghost").count(), 0, "nothing is left picked up");

  // Press and hold, then slide onto the folder: it lights up and takes the character.
  await rat.scrollIntoViewIfNeeded();
  await fingerDrag(pad, rat, folder, {
    before: async () => {
      assert.equal(await folder.getAttribute("data-drop-over"), "", "the folder lights up under the finger");
      assert.equal(await pad.locator(".drag-ghost").count(), 1, "a copy follows the finger");
      await shot(pad, "touch-drag-character");
    },
  });
  await folder.locator(".npc-preview", { hasText: "Rat" }).waitFor({ timeout: 10_000 });
  assert.equal(await pad.locator(".drag-ghost, [data-drop-over]").count(), 0, "letting go tidies up");

  // ---- A Page onto another weapon, with a finger. ----
  await folder.locator(".npc-preview", { hasText: "Rat" }).click();
  await pad.getByRole("tab", { name: "Weapons & Armor" }).click();
  const pipe = pad.locator(".equip-box.weapon", { hasText: "Pipe" });
  const knife = pad.locator(".equip-box.weapon", { hasText: "Knife" });
  await pipe.waitFor({ timeout: 10_000 });
  // Open the Knife: its Page tabs sit just under the loadout row, and drag like its Page cards.
  await knife.locator(".equip-head").click();
  await fingerDrag(pad, pad.locator(".item-tabs [role=tab]", { hasText: "Upward Slash" }), pipe.locator(".equip-head"));
  // The copy opens in the Page designer, and the character saves with it on both weapons.
  let weapons = [];
  for (let i = 0; i < 40 && weapons[1]?.pages?.length !== 1; i++) {
    await pad.waitForTimeout(250);
    weapons = (await getDoc(doc(db, "games", gameId, "enemies", "rat"))).data().weapons;
  }
  assert.equal(weapons[1].pages[0]?.name, "Upward Slash", "the Page is copied onto the Pipe");
  assert.equal(weapons[0].pages.length, 1, "the Page is copied, not moved");

  // ---- Library entries into folders, with a finger. ----
  await pad.goto(`${SITE}/library/${gameId}`);
  const lore = pad.locator(".lib-row", { hasText: "Lore" });
  const rumours = pad.locator(".lib-row", { hasText: "Rumours" });
  await rumours.waitFor({ timeout: 30_000 });
  await fingerDrag(pad, rumours, lore);
  // Inside the folder now: open it, and the document sits under it.
  await pad.getByRole("button", { name: "Open Lore" }).click();
  await pad.locator(".lib-tree li", { hasText: "Lore" }).locator("ul .lib-row", { hasText: "Rumours" }).waitFor({ timeout: 10_000 });

  // ---- An asset onto the map, with a finger. ----
  await pad.goto(`${SITE}/games/${gameId}/gm`);
  await pad.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await pad.getByRole("button", { name: /Edit Mode/ }).click();
  await pad.getByRole("button", { name: /Asset library|^Assets/ }).first().click();
  await pad.locator(".me-starter summary").click();
  const asset = pad.locator(".me-starter .me-library-thumb").first();
  await asset.waitFor();
  const canvas = pad.locator(".me-canvas");
  const before = await canvas.locator(".me-item, img").count();
  const box = await canvas.boundingBox();
  // Somewhere on the map the menu doesn't cover: its right-hand side.
  await fingerDrag(pad, asset, { x: box.x + box.width * 0.85, y: box.y + box.height * 0.5 });
  await pad.waitForFunction(([n]) => document.querySelectorAll(".me-canvas .me-item, .me-canvas img").length > n, [before], { timeout: 10_000 });
  await shot(pad, "touch-drag-asset");
  await pad.context().close();

  // ---- Maps into folders, with a mouse. ----
  const gm = await signedIn(desktop);
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  // The tablet's GM screen was the last one open: take the table over from it.
  await gm.getByRole("button", { name: "Move hosting here" }).click({ timeout: 30_000 });
  await gm.locator(".me-canvas, .gm-map-frame").first().waitFor({ timeout: 30_000 });
  if (!(await gm.locator(".me-canvas").count())) await gm.getByRole("button", { name: /Edit Mode/ }).click();
  // Let the screen settle as it takes over, or it closes the menu as it reloads the table.
  await gm.getByText("Hosting", { exact: true }).waitFor({ timeout: 30_000 });
  await gm.waitForTimeout(1500);
  await gm.getByRole("button", { name: /^Maps/ }).first().click();
  const dungeons = gm.locator(".map-folder", { hasText: "Dungeons" });
  const cave = gm.locator(".map-thumbs > li", { hasText: "Wet cave" });
  await cave.waitFor({ timeout: 10_000 });
  // A click still previews, a drag files it.
  await mouseDrag(gm, cave, dungeons);
  await dungeons.locator("li", { hasText: "Wet cave" }).waitFor({ timeout: 10_000 });
  assert.equal(await gm.getByRole("dialog", { name: "Preview of Wet cave" }).count(), 0, "dropping doesn't open the preview");
  await dungeons.locator("li", { hasText: "Wet cave" }).getByRole("button", { name: "Preview Wet cave" }).click();
  await gm.getByRole("dialog", { name: "Preview of Wet cave" }).waitFor({ timeout: 10_000 });
  await shot(gm, "mouse-drag-map");
  await gm.context().close();

  assert.deepEqual(errors, []);
  console.log("touch drag: ok");
} finally {
  await browser.close();
}
process.exit(0);
