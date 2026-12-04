// End-to-end check of the dungeon generator: a GM tries the cave and building layouts, makes a room
// dungeon with shaped rooms, a room type stocked from a random table, traps, secret doors and an
// entrance, and opens Remake from Map settings.
// Run with `node scripts/test-e2e.mjs tests/e2e/dungeonGen.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { newEntry } from "../../shared/library.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Dungeon GM" };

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
const gmUid = await account(GM);
// Uploading needs a confirmed email: confirm it in the Auth emulator.
await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-solp/accounts:update", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
  body: JSON.stringify({ localId: gmUid, emailVerified: true }),
}).then((r) => assert.ok(r.ok, "email confirmed"));
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Dungeons ${run}` });
const gameId = made.id;


// A random table to stock the rooms with: every roll finds coins.
await setDoc(
  doc(db, "games", gameId, "library", "finds"),
  newEntry("table", { name: "Crypt finds", now: Date.now(), by: gmUid, rolls: { die: 4, rows: [{ id: "r1", from: 1, to: 4, weight: 1, text: "Old bones and a purse", ahn: 15 }] } }),
);
console.log(`game ${gameId}`);
const tableState = async () => (await getDoc(doc(db, "games", gameId, "table", "state"))).data();

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts = { viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark" }) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}
const shot = async (page, name, locator) => SHOTS && (locator ? locator.screenshot({ path: `${SHOTS}/${name}.png` }) : page.screenshot({ path: `${SHOTS}/${name}.png` }));

try {
  const gm = await signedIn(GM);
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await gm.getByRole("button", { name: /Edit Mode/ }).click();
  await gm.getByRole("button", { name: /^Maps/ }).first().click();
  await gm.getByRole("button", { name: "Generate a dungeon…" }).click();
  const dialog = gm.getByRole("dialog", { name: "Generate a dungeon" });
  await dialog.waitFor();
  const layout = dialog.getByLabel("Layout");

  await layout.selectOption("cave");
  await dialog.getByLabel("Chambers").waitFor();
  assert.ok(await dialog.getByText("Smooth cave walls").locator("input").isChecked(), "caves start smooth");
  await shot(gm, "generator-cave", dialog);
  await layout.selectOption("building");
  await dialog.getByLabel("Extra doors").waitFor();
  const canvas = dialog.locator(".dungeon-preview canvas");
  const rooms = () => canvas.getAttribute("data-rooms");
  /** Clicks across the preview until a room is kept; the layout mustn't change while doing it. */
  const keepARoom = async () => {
    const before = await rooms();
    const box = await canvas.boundingBox();
    for (let i = 0; i < 40 && !(await dialog.getByText(/Let go of 1 kept room/).count()); i++) {
      await canvas.click({ position: { x: (box.width * ((i % 8) + 0.5)) / 8, y: (box.height * (Math.floor(i / 8) + 0.5)) / 5 } });
    }
    await dialog.getByText("Let go of 1 kept room").waitFor();
    assert.equal(await rooms(), before, "keeping a room doesn't roll the map");
  };
  await keepARoom();
  const buildingBefore = (await rooms()).split(" ");
  await dialog.getByRole("button", { name: "Roll again" }).click();
  await gm.waitForFunction((b) => document.querySelector(".dungeon-preview canvas").getAttribute("data-rooms") !== b, buildingBefore.join(" "));
  const buildingAfter = (await rooms()).split(" ");
  assert.ok(buildingBefore.some((r) => buildingAfter.includes(r)), "the building kept the clicked room");
  await shot(gm, "generator-building", dialog);
  console.log("A building keeps a clicked room through a re-roll");
  await layout.selectOption("rooms");

  // Width and height take any number typed, digit by digit.
  const width = dialog.getByLabel("Width", { exact: true });
  await width.click();
  await width.press("Control+a");
  await width.pressSequentially("45");
  assert.equal(await width.inputValue(), "45");
  await width.press("Tab");
  await dialog.locator("canvas[aria-label*='on a 45×']").waitFor();
  await width.click();
  await width.press("Control+a");
  await width.pressSequentially("30");
  await width.press("Tab");
  console.log("Typed a width of 45 digit by digit");
  console.log("Cave and building layouts preview");

  await dialog.getByLabel("Map name").fill("Old crypt");
  await dialog.getByText("Round and cross-shaped rooms too").click();
  await dialog.getByLabel("Winding corridors").fill("0.6");
  // Keep a room of this roll, then roll again.
  await keepARoom();
  await dialog.getByRole("button", { name: "Roll again" }).click();
  await dialog.getByText("Let go of 1 kept room").waitFor();
  console.log("A clicked room is kept through a re-roll");

  await dialog.getByRole("button", { name: "Scatter Crate in the rooms" }).click();
  await dialog.getByRole("button", { name: "Scatter Bookshelf in the rooms" }).click();
  assert.equal(await dialog.getByLabel("Where Bookshelf goes").inputValue(), "wall", "starter props come with a place");
  await dialog.getByLabel("Detail").fill("0.8");
  await dialog.getByText("Stock the rooms").click();
  await dialog.getByRole("button", { name: "Add a kind of room" }).click();
  await dialog.getByLabel("Guard room table").selectOption({ label: "Crypt finds" });
  await dialog.getByRole("button", { name: "Add a kind of room" }).click();
  await dialog.getByLabel("Shrine floor").selectOption("marble");
  await dialog.getByLabel("Write a dungeon key").check();
  await dialog.getByLabel("Secret doors").fill("0.5");
  await dialog.getByLabel("Traps").fill("3");
  await dialog.getByText("Room 1 is the entrance").click();
  await shot(gm, "generator-rooms", dialog);

  // Two floors: each has its own preview, and rolling one leaves the other alone.
  await dialog.getByLabel("Floors", { exact: true }).fill("2");
  await dialog.getByText("Floor 1 of 2").waitFor();
  const floor1 = await rooms();
  await dialog.getByRole("button", { name: "Floor below" }).click();
  await dialog.getByText("Floor 2 of 2").waitFor();
  const floor2 = await rooms();
  assert.notEqual(floor2, floor1);
  await dialog.getByRole("button", { name: "Roll floor 2 again" }).click();
  await gm.waitForFunction((b) => document.querySelector(".dungeon-preview canvas").getAttribute("data-rooms") !== b, floor2);
  await shot(gm, "generator-floor-2", dialog);
  await dialog.getByRole("button", { name: "Floor above" }).click();
  assert.equal(await rooms(), floor1, "floor 1 stayed as it was");
  await dialog.getByLabel("Floors", { exact: true }).fill("1");
  console.log("Each floor previews and rolls on its own");
  await dialog.getByRole("button", { name: "Create map" }).click();
  await Promise.race([
    dialog.waitFor({ state: "detached", timeout: 30_000 }),
    dialog.locator(".error").waitFor({ timeout: 30_000 }).then(async () => {
      throw new Error(`The generator said: ${await dialog.locator(".error").innerText()}`);
    }),
  ]);

  let state;
  let crypt;
  for (let i = 0; i < 40; i++) {
    state = await tableState();
    crypt = Object.values(state.maps ?? {}).find((m) => m.name === "Old crypt") ?? (state.map.name === "Old crypt" ? state.map : undefined);
    if (crypt?.items?.length) break;
    await gm.waitForTimeout(500);
  }
  assert.ok(crypt, "the map was saved");
  assert.equal(crypt.dungeon.traps, 3);
  assert.equal(crypt.dungeon.options.shapes, true);
  assert.equal(crypt.dungeon.options.keep.length, 1);
  assert.ok(crypt.items.every((i) => i.gen), "all generated");
  assert.equal(crypt.items.filter((i) => i.name === "Trap").length, 3);
  assert.ok(crypt.items.some((i) => i.name === "Cache" && i.thing?.ahn === 15), "a cache of the table's loot");
  assert.ok(crypt.walls.some((w) => w.secret), "secret doors");
  assert.equal(crypt.dungeon.detail, 0.8);
  assert.equal(crypt.dungeon.themes[1].floor, "marble");
  assert.ok(crypt.items.some((i) => i.kind === "image" && i.url.endsWith("/starter/crate.svg")), "starter props placed");
  console.log("The map has traps, caches, secret doors and its recipe");
  await gm.keyboard.press("Escape");
  await gm.waitForTimeout(800);
  await shot(gm, "editor-generated");

  // Remake opens from Map settings on the map's own recipe (that it keeps hand-made pins is in tests/dungeonStock.test.ts).
  await gm.getByRole("button", { name: "Map settings" }).click();
  await gm.getByRole("button", { name: "Remake this dungeon…" }).click();
  const remake = gm.getByRole("dialog", { name: "Remake this dungeon" });
  await remake.waitFor();
  assert.equal(await remake.getByLabel("Traps").inputValue(), "3", "opens on the map's recipe");
  await shot(gm, "remake", remake);
  console.log("Remake opens on the map's recipe");
  await remake.getByRole("button", { name: "Close" }).click();

  assert.deepEqual(errors, []);
  console.log("Dungeon generator test passed");
} finally {
  await browser.close();
}
process.exit(0);
