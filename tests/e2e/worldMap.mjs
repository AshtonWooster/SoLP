// End-to-end: the GM's world map (src/components/maps/WorldMap.tsx) and exits between maps on the
// Firebase emulators. A campaign with a city, wilds, a three-floor mine, scenes and one loose map:
// Game Mode shows the current map's exits above the board, the World overlay draws every link and
// takes the party to a neighbouring map, and in Edit Mode a pin's Use section leads to another map.
// Run with `npm run test:e2e -- tests/e2e/worldMap.mjs`. Set SHOTS_DIR for dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-world-${run}@example.com`, password: "password123", name: "World GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `World ${run}` });
const gameId = made.id;

const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
const tok = (id, name, side, x, y, color) => ({ id, name, side, x, y, color, justice: 0, resources: res });
const exit = (id, name, to, x, y, extra = {}) => ({ id, kind: "pin", x, y, name, thing: { kind: "portal", map: to, to: { x: 2, y: 2 } }, ...extra });
const saved = (id, name, extra = {}) => ({ id, name, width: 14, height: 10, tokens: {}, positions: {}, ...extra });
const level = (floor) => ({ floor, floors: 3, options: { width: 20, height: 14, rooms: 6, seed: floor }, style: "stone" });
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "square", name: "Market Square", width: 16, height: 10, folder: "city", items: [exit("e1", "Front door", "tavern", 2.5, 2.5), exit("e2", "Main road", "gate", 14.5, 5.5)] },
  tokens: { rook: tok("rook", "Rook", "player", 7, 5, "#2f6a9b"), wren: tok("wren", "Wren", "player", 8, 5, "#2f6a9b"), vendor: tok("vendor", "Vendor", "neutral", 4, 7, "#8a7350") },
  maps: {
    tavern: saved("tavern", "Ember Tavern", { folder: "city", items: [exit("e3", "Front door", "square", 1.5, 1.5), exit("e4", "Trapdoor", "cellar", 10.5, 7.5, { hidden: true })] }),
    cellar: saved("cellar", "Tavern Cellar", { folder: "city" }),
    gate: saved("gate", "North Gate", { folder: "city", items: [exit("e5", "Gate road", "road", 7.5, 0.5)], tokens: { g1: tok("g1", "Guard", "enemy", 6, 3, "#9b2f27"), g2: tok("g2", "Guard 2", "enemy", 8, 3, "#9b2f27") } }),
    road: saved("road", "Ashwood Road", { folder: "wilds", items: [exit("e6", "Trail", "camp", 13.5, 4.5), exit("e7", "Mine shaft", "f1", 6.5, 9.5)] }),
    camp: saved("camp", "Bandit Camp", { folder: "wilds" }),
    f1: saved("f1", "Old Mine, floor 1", { folder: "mine", dungeon: level(1) }),
    f2: saved("f2", "Old Mine, floor 2", { folder: "mine", dungeon: level(2) }),
    f3: saved("f3", "Old Mine, floor 3", { folder: "mine", dungeon: level(3) }),
    dream: saved("dream", "Dream Sequence"),
  },
  mapFolders: { city: { name: "The Ashen City" }, wilds: { name: "Ashwood Wilds" }, mine: { name: "Old Mine" } },
  scenes: [
    { id: "s1", name: "Arrival in the city", group: "Act 1", mapId: "square" },
    { id: "s2", name: "A drink", group: "Act 1", mapId: "tavern" },
  ],
  log: [],
});

const browser = await chromium.launch();
const errors = [];
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));
try {
  const ctx = await browser.newContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  console.log("Game Mode lists the exits from the players' map above the board");
  const exits = gm.locator(".map-exits");
  await exits.waitFor({ timeout: 15_000 });
  assert.deepEqual(await exits.locator("button.chip").allInnerTexts(), ["→ Ember Tavern", "→ North Gate", "World"]);
  await shot(gm, "1-game-mode-exits");

  console.log("The World overlay, near here: the party's map and maps up to two steps away");
  await exits.getByRole("button", { name: "World" }).click();
  const world = gm.locator(".world-map");
  await world.waitFor();
  const card = (name) => world.locator(`.world-card[aria-label="${name}"]`);
  const cards = () => world.locator(".world-card").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")).sort());
  const near = await cards();
  assert.ok(near.includes("Market Square") && near.includes("Ashwood Road") && near.includes("Tavern Cellar"));
  assert.ok(!near.includes("Bandit Camp") && !near.includes("Old Mine, floor 1"), "three steps away is left out");
  await card("North Gate").click();
  await world.locator(".world-side h3", { hasText: "North Gate" }).waitFor();
  await shot(gm, "2-world-near-here");

  console.log("All maps: folders as regions, floors and the loose map apart");
  await world.getByRole("button", { name: "Near here only" }).click();
  const all = await cards();
  assert.equal(all.length, 9, "every linked map, the loose one apart");
  assert.ok(!all.includes("Dream Sequence"));
  assert.deepEqual(await world.locator(".world-region-name").allInnerTexts(), ["The Ashen City", "Ashwood Wilds", "Old Mine"]);
  assert.equal(await world.locator(".world-line.floor").count(), 2);
  assert.equal(await world.locator(".world-line.hidden-exit").count(), 1);
  await world.locator(".world-loose").getByRole("button", { name: "Dream Sequence" }).waitFor();
  await card("Market Square").click();
  await shot(gm, "3-world-all-maps");

  console.log("Take the party to the North Gate");
  await card("North Gate").click();
  await world.getByRole("button", { name: "Take the party" }).click();
  await world.waitFor({ state: "detached" });
  await gm.locator(".map-exits button.chip", { hasText: "Ashwood Road" }).waitFor({ timeout: 10_000 });
  assert.ok(await gm.locator(".gm-map-frame .token[title=\"Guard\"]").count(), "the gate's guards are on the table");

  console.log("Edit Mode: World map from the Maps menu, and a pin that leads to another map");
  await gm.getByRole("button", { name: "Edit Mode" }).click();
  await gm.waitForSelector(".me-banner", { timeout: 15_000 });
  await gm.getByRole("button", { name: "Maps", exact: true }).click();
  await gm.getByRole("button", { name: "World map" }).click();
  await world.waitFor();
  assert.equal(await world.getByRole("button", { name: "Near here only" }).count(), 0, "Edit Mode shows every map");
  assert.ok((await world.locator(".world-line.scene").count()) >= 1, "scene order shows in Edit Mode");
  await shot(gm, "4-world-edit-mode");
  await world.getByRole("button", { name: "Close" }).click();

  await gm.locator('button.pin-head[aria-label="Gate road"]').click();
  const use = gm.locator(".thing-editor");
  await use.waitFor();
  assert.equal(await use.getByLabel("Leads to", { exact: true }).inputValue(), "road");
  await use.scrollIntoViewIfNeeded();
  await shot(gm, "5-exit-editor", use);

  assert.deepEqual(errors, []);
  console.log("World map e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
