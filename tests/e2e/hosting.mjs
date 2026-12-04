// End-to-end check of the GM hosting tools: a standby GM screen takes over when the hosting screen
// drops (shared/standby.ts), and the GM remote on a phone runs the table (shared/remote.ts).
// Run with `node scripts/test-e2e.mjs tests/e2e/hosting.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Host GM" };
const PLAYER = { email: `player-${run}@example.com`, password: "password123", name: "Remote Player" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Hosting ${run}` });
const gameId = made.id;
// Standby is off by default; this game turns it on.
await updateDoc(doc(db, "games", gameId), { "settings.standbyHost": true });
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
console.log(`game ${gameId}`);

const browser = await chromium.launch();
const errors = [];
async function signedIn(who, opts = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: SHOTS ? 2 : 1 }) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
    localStorage.setItem("solp-theme", "reception");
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
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png` });

try {
  // The GM's laptop hosts.
  const laptop = await signedIn(GM);
  await laptop.goto(`${SITE}/games/${gameId}/gm`);
  await laptop.waitForSelector("text=Sweeper", { timeout: 30_000 });
  console.log("Laptop is hosting");

  // A player's phone connects.
  const player = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await player.goto(`${SITE}/games/${gameId}/play`);
  await player.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  console.log("Player connected");

  // The GM's phone opens the remote and changes the Sweeper's Health.
  const phone = await signedIn(GM, { ...devices["Pixel 7"], colorScheme: "dark" });
  await phone.goto(`${SITE}/games/${gameId}/remote`);
  await phone.waitForSelector(".remote-token", { timeout: 45_000 });
  const sweeper = phone.locator(".remote-token", { hasText: "Sweeper" }).first();
  const before = await sweeper.locator(".remote-token-nums").innerText();
  await sweeper.locator(".remote-token-head").click();
  await phone.getByRole("radio", { name: "5" }).click();
  await sweeper.getByRole("button", { name: /Health −5/ }).click();
  const [hp, max] = before.split("/").map(Number);
  await phone.waitForFunction(
    ([want]) => [...document.querySelectorAll(".remote-token")].some((el) => el.textContent.includes("Sweeper") && el.querySelector(".remote-token-nums")?.textContent === want),
    [`${Math.max(0, hp - 5)}/${max}`],
    { timeout: 10_000 },
  );
  // The laptop's log shows the change the remote made.
  await laptop.waitForSelector(`text=/hp=${Math.max(0, hp - 5)}/`, { timeout: 10_000 });
  console.log("Remote changed Health on the hosted table");
  await shot(phone, "remote-table");
  // A quick popup reaches the player's phone.
  await phone.getByRole("tab", { name: "Popup" }).click();
  await phone.fill(".remote-field input", "The lights go out");
  await phone.fill(".remote-field textarea", "Everyone roll Prudence.");
  await shot(phone, "remote-popup");
  await phone.getByRole("button", { name: /Send to players/ }).click();
  // It's up on the table: the laptop's Popups button counts it.
  await laptop.waitForSelector('.count-badge[aria-label="1 up"]', { timeout: 10_000 });
  console.log("Remote's popup is up on the table");
  await phone.close();

  // A co-GM screen (the GM's second device) joins the table and stands by.
  const second = await signedIn(GM);
  await second.goto(`${SITE}/games/${gameId}/gm`);
  await second.getByRole("button", { name: "Join the table" }).click();
  await second.waitForSelector(".standby-chip", { timeout: 45_000 });
  console.log("Second GM screen is standing by");
  await shot(second, "standby-chip");

  // The laptop's tab crashes: it closes without closing the table.
  await laptop.context().close();
  await second.waitForSelector(".standby-bar", { timeout: 30_000 });
  await second.waitForTimeout(3_000);
  await shot(second, "standby-countdown");
  console.log("Standby is counting down");
  // It takes over by itself, and the player's phone reconnects to it.
  await second.waitForSelector(".standby-bar", { state: "detached", timeout: 40_000 });
  await second.waitForSelector(".gm-header .badge:not(.standby-chip):text-is('Hosting')", { timeout: 20_000 });
  assert.equal(await second.locator(".standby-chip").count(), 0);
  // The Health change survived the takeover.
  await second.waitForSelector(`text=/hp=${Math.max(0, hp - 5)}/`, { timeout: 10_000 });
  await player.waitForSelector(".waiting-screen", { state: "detached", timeout: 60_000 });
  await player.waitForSelector("text=/Not in combat|Make your character|Create my character/", { timeout: 30_000 });
  console.log("Standby took over and the player reconnected");
  await shot(second, "standby-hosting");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Hosting tools test passed");
} finally {
  await browser.close();
}
process.exit(0);
