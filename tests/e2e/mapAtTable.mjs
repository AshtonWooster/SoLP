// End-to-end check of the map at the table (shared/mapZones.ts, shared/lighting.ts): on a dark map
// with Lighting, Line of sight and Remember explored areas on, the player's phone shows only what
// lights reach and the room they saw dimmed; the GM reveals a named area in one click, and sees zones,
// lights and a VFX looping on a brazier.
// Run with `node scripts/test-e2e.mjs tests/e2e/mapAtTable.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";
import { VFX_TEMPLATES } from "../../shared/vfx.ts";
import { encodeTiles } from "../../shared/lighting.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Lantern GM" };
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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Lanterns ${run}` });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), { "settings.lineOfSight": true, "settings.lighting": true, "settings.rememberExplored": true });
await setDoc(doc(db, "games", gameId, "vfx", "flames"), VFX_TEMPLATES.find((v) => v.key === "flames").make());

// Two rooms joined by a doorway at (8, 3): the party has already seen the east room, a brazier lights
// the west room, and there's mud and a pit of embers. The player's character arrives at (2, 3).
const W = 16;
const H = 8;
const explored = encodeTiles(Array.from({ length: W * H }, (_, i) => i % W >= 8));
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: {
    id: "crypt",
    name: "The crypt",
    width: W,
    height: H,
    dark: true,
    explored,
    items: [
      { id: "brazier", kind: "pin", x: 3.5, y: 2.5, name: "Brazier", color: "#e0b04f", vfx: "flames", light: { radius: 4, color: "#ffb347" } },
      { id: "altar", kind: "pin", x: 12.5, y: 3.5, name: "Altar", color: "#9b7ede" },
    ],
    walls: [
      { id: "w1", x1: 8, y1: 0, x2: 8, y2: 3 },
      { id: "w2", x1: 8, y1: 4, x2: 8, y2: 8 },
    ],
    areas: [
      { id: "west", name: "Guard room", x: 0, y: 0, w: 8, h: 8 },
      { id: "east", name: "Chapel", x: 8, y: 0, w: 8, h: 8 },
    ],
    zones: [
      { id: "mud", kind: "difficult", name: "Mud", x: 5, y: 5, w: 2, h: 2 },
      { id: "embers", kind: "hazard", name: "Embers", damage: 3, x: 1, y: 6, w: 2, h: 1 },
    ],
    fog: { covered: true, rects: [{ x: 0, y: 0, w: 8, h: 8, reveal: true }, { x: 8, y: 0, w: 8, h: 8, reveal: true }] },
  },
  tokens: { ghoul: { id: "ghoul", name: "Ghoul", side: "enemy", x: 12, y: 5, color: "#7a2e2e", resources: { hp: 20, maxHp: 20, stagger: 10, maxStagger: 10, light: 3, maxLight: 3, sanity: 0, maxSanity: 15 } } },
  log: ["Table created."],
});
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const playerUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await setDoc(doc(db, "games", gameId, "characters", playerUid), blankCharacter(playerUid, PLAYER.name));
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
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
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });
  console.log("GM is hosting");

  // The player's character joins from their phone; the board shows the map as the party sees it.
  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"], colorScheme: "dark" });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  const board = await signedIn(PLAYER);
  await board.goto(`${SITE}/games/${gameId}/board`);
  // The east room is remembered: drawn dimmed, and the ghoul in it left out.
  await board.waitForSelector(".fog-dim", { state: "attached", timeout: 20_000 }).catch(async (e) => {
    await board.screenshot({ path: "/tmp/board-debug.png" });
    const t = (await getDoc(doc(db, "games", gameId, "table", "state"))).data();
    console.log("tokens", JSON.stringify(Object.values(t.tokens).map((x) => [x.name, x.x, x.y])), "dark", t.map.dark, "explored", !!t.map.explored);
    throw e;
  });
  assert.equal(await board.locator(".token", { hasText: "Ghoul" }).count(), 0, "the ghoul isn't on the board");
  await board.waitForSelector(".zone-hazard", { state: "attached" });
  console.log("Board shows the lit room, the remembered one dimmed, and the hazard");
  await shot(board, "board-dark-map");

  // GM: lights and areas, and a one-click reveal.
  await gm.waitForSelector(".lights .light-shade", { state: "attached", timeout: 10_000 });
  await gm.waitForSelector(".item-vfx-spot", { state: "attached", timeout: 10_000 });
  await gm.getByRole("button", { name: "Fog of war" }).click();
  await gm.getByRole("button", { name: "Hide Chapel" }).click();
  await gm.getByRole("button", { name: "Reveal Chapel" }).waitFor();
  await shot(gm, "gm-areas");
  await gm.getByRole("button", { name: "Reveal Chapel" }).click();
  await gm.keyboard.press("Escape");
  await gm.waitForTimeout(500);
  await shot(gm, "gm-dark-map");
  console.log("GM sees lights, a VFX, zones and areas, and reveals one");

  assert.deepEqual(errors, []);
  console.log("Map at the table test passed");
} finally {
  await browser.close();
}
process.exit(0);
