// End-to-end check of building and sharing maps: picking several pins and lining them up, copying
// and pasting them, a room of walls in two clicks, tile painting, .uvtt export, and dungeon
// generator presets. Run with `node scripts/test-e2e.mjs tests/e2e/mapBuilding.mjs`. SHOTS=<folder>
// saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";
import { readFileSync } from "node:fs";
import { parseUvtt } from "../../shared/uvtt.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Builder GM" };
const PLAYER = { email: `player-${run}@example.com`, password: "password123", name: "Ryoshu" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Builders ${run}` });
const gameId = made.id;

// A map with three pins scattered at different heights, a wall and a door.
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: {
    id: "hall",
    name: "Mead hall",
    width: 20,
    height: 12,
    items: [
      { id: "p1", kind: "pin", x: 3.5, y: 2.5, name: "Barrel", color: "#e0b04f" },
      { id: "p2", kind: "pin", x: 7.5, y: 5.5, name: "Table", color: "#9b7ede" },
      { id: "p3", kind: "pin", x: 12.5, y: 8.5, name: "Hearth", color: "#d9534f" },
    ],
    walls: [
      { id: "w1", x1: 15, y1: 0, x2: 15, y2: 5 },
      { id: "w2", x1: 15, y1: 5, x2: 15, y2: 6, door: true },
    ],
  },
  tokens: {},
  log: ["Table created."],
});
console.log(`game ${gameId}`);

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts = { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark" }) {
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
  await gm.context().grantPermissions(["clipboard-read", "clipboard-write"], { origin: SITE });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  await gm.getByRole("button", { name: /Edit Mode/ }).click();
  const pin = (name) => gm.locator(".me-pin-wrap", { hasText: name });
  await pin("Barrel").waitFor({ state: "attached", timeout: 30_000 });
  const press = async (name, shiftKey = false) => {
    await pin(name).dispatchEvent("pointerdown", { button: 0, isPrimary: true, pointerId: 1, shiftKey });
    await gm.dispatchEvent("body", "pointerup", { button: 0, isPrimary: true, pointerId: 1 }).catch(() => {});
  };

  // Pick all three with Shift, and line their tops up.
  await press("Barrel");
  await press("Table", true);
  await press("Hearth", true);
  const panel = gm.locator(".arrange-panel");
  await panel.getByText("3 picked").waitFor({ timeout: 10_000 });
  await shot(gm, "editor-arrange");
  await panel.getByRole("button", { name: "Line up top edges" }).click();
  await gm.waitForFunction(() => {
    const ys = [...document.querySelectorAll(".me-pin-wrap")].map((e) => Math.round(e.getBoundingClientRect().top));
    return ys.length === 3 && new Set(ys).size === 1;
  }, null, { timeout: 10_000 });
  console.log("Three pins picked and lined up");

  // Copy and paste them: three more pins, nudged.
  await gm.keyboard.press("Control+c");
  await panel.getByText("3 copied").waitFor();
  await gm.keyboard.press("Control+v");
  await gm.waitForFunction(() => document.querySelectorAll(".me-pin-wrap").length === 6, null, { timeout: 10_000 });
  console.log("Copied and pasted");
  await gm.keyboard.press("Escape");

  // A room of walls in two clicks.
  const wallsBefore = await gm.locator(".walls .wall").count();
  await gm.getByRole("button", { name: "Walls and doors" }).first().click();
  await gm.getByRole("button", { name: "Room", exact: true }).click();
  const draw = gm.locator(".wall-draw");
  const box = await draw.boundingBox();
  await draw.click({ position: { x: box.width * 0.6, y: box.height * 0.6 } });
  await draw.click({ position: { x: box.width * 0.85, y: box.height * 0.9 } });
  await gm.waitForFunction((n) => document.querySelectorAll(".walls .wall").length >= n + 4, wallsBefore, { timeout: 10_000 });
  await shot(gm, "editor-room-walls");
  await gm.keyboard.press("Escape");
  console.log("A room drawn in two clicks");

  // The stamp brush can paint whole tiles.
  await gm.getByRole("button", { name: "Stamp brush" }).first().click();
  await gm.getByText("Paint whole tiles").click();
  assert.equal(await gm.getByText("Turn each one at random").count(), 0, "tile painting has no turning");
  await shot(gm, "stamp-tiles", gm.locator(".stamp-tools").first());
  await gm.keyboard.press("Escape");

  // Map settings: export a .uvtt and read it back.
  await gm.getByRole("button", { name: "Map settings" }).click();
  const [dl] = await Promise.all([gm.waitForEvent("download"), gm.getByRole("button", { name: "Export .uvtt" }).click()]);
  const uvtt = parseUvtt(readFileSync(await dl.path(), "utf8").replace(/}$/, ',"image":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="}'));
  assert.equal(uvtt.width, 20);
  assert.ok(uvtt.walls.length >= 5, "the wall and the room's four");
  assert.equal(uvtt.doors.length, 1);
  await shot(gm, "map-settings-export", gm.locator(".map-export").first());
  console.log("Exported a .uvtt with walls and the door");
  await gm.keyboard.press("Escape");

  // Generator presets: save one and copy its code.
  await gm.getByRole("button", { name: /^Maps/ }).first().click();
  await gm.getByRole("button", { name: "Generate a dungeon…" }).click();
  const dialog = gm.getByRole("dialog", { name: "Generate a dungeon" });
  await dialog.getByLabel("Map name").fill("Goblin warren");
  await dialog.getByRole("button", { name: "Save as preset" }).click();
  await dialog.getByText("Saved “Goblin warren” on this device.").waitFor();
  await dialog.getByRole("button", { name: "Copy code" }).click();
  await dialog.getByText(/Preset code copied|Copy the code/).waitFor();
  const code = await gm.evaluate(() => navigator.clipboard.readText()).catch(() => "");
  assert.match(code || (await dialog.getByLabel("Preset code").inputValue()), /^SOLP-DUNGEON:/);
  assert.equal(await dialog.getByLabel("Load a preset").locator("option", { hasText: "Goblin warren" }).count(), 1);
  await shot(gm, "generator-presets", dialog);
  console.log("Saved a generator preset and copied its code");

  assert.deepEqual(errors, []);
  console.log("Map building test passed");
} finally {
  await browser.close();
}
process.exit(0);
