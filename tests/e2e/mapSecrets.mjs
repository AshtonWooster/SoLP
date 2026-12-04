// End-to-end check of secrets and things on the map (shared/mapThings.ts): a player searches a chest
// from their phone, the GM screen's Secrets menu offers an Insight roll for a hidden stone the player
// walked near, and the Map editor shows a thing's Use settings.
// Run with `node scripts/test-e2e.mjs tests/e2e/mapSecrets.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Secret GM" };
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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Secrets ${run}` });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), { "settings.playersUseMap": true });

// A crypt: a wall down x = 7 with a secret door and a locked door in it, and things in the first room.
// The player's character sits down at (2, 2) when they join.
const pin = (id, x, y, name, extra) => ({ id, kind: "pin", x, y, name, ...extra });
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: {
    id: "crypt",
    name: "The crypt",
    width: 14,
    height: 8,
    items: [
      pin("chest", 3.5, 2.5, "Chest", { color: "#e0b04f", thing: { kind: "search", text: "Under a moth-eaten cloak: a brass key and a note that says \"The lever opens the east wall\".", links: ["secret"] } }),
      pin("letter", 1.5, 3.5, "Letter", { color: "#9b7ede", thing: { kind: "read", text: "If you are reading this, the warden is already dead." } }),
      pin("lever", 2.5, 1.5, "Rusty lever", { color: "#6cc070", thing: { kind: "lever", links: ["secret"] } }),
      pin("stone", 3.5, 3.5, "Loose stone", { hidden: true, notice: 12, color: "#5c8fe0", note: "A hollow behind it holds 30 Ahn." }),
      pin("pit", 5.5, 5.5, "Pit trap", { hidden: true, color: "#d9534f", thing: { kind: "trap", stat: "insight", need: 12, damage: 6, text: "The floor gives way!" } }),
    ],
    walls: [
      { id: "w1", x1: 7, y1: 0, x2: 7, y2: 2 },
      { id: "secret", x1: 7, y1: 2, x2: 7, y2: 4, door: true, secret: true, notice: 14 },
      { id: "w2", x1: 7, y1: 4, x2: 7, y2: 5 },
      { id: "locked", x1: 7, y1: 5, x2: 7, y2: 6, door: true, locked: true, key: "Brass key" },
      { id: "w3", x1: 7, y1: 6, x2: 7, y2: 8 },
      { id: "crack", x1: 10, y1: 0, x2: 10, y2: 3, hp: 20 },
    ],
  },
  tokens: {},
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

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"], colorScheme: "dark" });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  // Beside the chest, the letter and the lever: three things to use, and no secret door.
  const strip = phone.locator(".nearby-strip");
  await strip.waitFor({ timeout: 15_000 });
  for (const name of ["Search Chest", "Read Letter", "Pull Rusty lever"]) await strip.getByRole("button", { name }).waitFor();
  assert.equal(await strip.getByRole("button", { name: /door/ }).count(), 0, "the secret door is a wall to players");
  console.log("Phone shows what's nearby");
  await shot(phone, "phone-nearby");

  await strip.getByRole("button", { name: "Search Chest" }).click();
  await phone.getByText("Under a moth-eaten cloak").waitFor({ timeout: 10_000 });
  console.log("Search found the chest's contents");
  await shot(phone, "phone-found");

  // The GM's Secrets menu: the stone the player is near, and everything set up on the map.
  const secrets = gm.getByRole("button", { name: "Secrets and things to use" });
  await gm.waitForSelector('.count-badge[aria-label="Characters near something hidden"]', { timeout: 10_000 });
  await secrets.click();
  const menu = gm.locator(".secrets-menu");
  await menu.getByText("is near Loose stone").waitFor();
  await menu.getByText("Chest").first().waitFor();
  await menu.getByText(/searched/).first().waitFor();
  console.log("Secrets menu lists the notice prompt and the map's things");
  await shot(gm, "gm-secrets");
  // The search revealed the secret door.
  await menu.locator("li", { hasText: "Secret door" }).waitFor({ state: "detached", timeout: 10_000 });
  console.log("The search revealed the secret door");
  await gm.keyboard.press("Escape");

  // Edit Mode: the lever's Use settings.
  await gm.getByRole("button", { name: /Edit Mode/ }).click();
  const lever = gm.locator(".me-pin-wrap", { hasText: "Rusty lever" });
  await lever.waitFor({ state: "attached", timeout: 30_000 });
  await lever.dispatchEvent("pointerdown", { button: 0, isPrimary: true, pointerId: 1 });
  await gm.dispatchEvent("body", "pointerup", { button: 0, isPrimary: true, pointerId: 1 }).catch(() => {});
  const editor = gm.locator(".thing-editor");
  await editor.waitFor({ timeout: 10_000 });
  assert.equal(await editor.locator("select").first().inputValue(), "lever");
  await editor.getByText("Door at 7, 2").waitFor();
  console.log("Map editor shows the Use section");
  await shot(gm, "editor-use");

  assert.deepEqual(errors, []);
  console.log("Map secrets test passed");
} finally {
  await browser.close();
}
process.exit(0);
