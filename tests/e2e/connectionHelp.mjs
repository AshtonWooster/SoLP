// End-to-end check of the help for players who can't connect (design/connection-plan in the project):
// - a device with WebRTC turned off says so instead of hanging on "Connecting…", and its
//   Test my connection says what to do (shared/connectionCheck.ts, shared/reconnect.ts);
// - the hosting GM screen tells the GM who keeps failing to connect (shared/connectionTrouble.ts);
// - a GM screen with WebRTC turned off warns that nobody can connect.
// Run with `node scripts/test-e2e.mjs tests/e2e/connectionHelp.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Host GM" };
const PLAYER = { email: `player-${run}@example.com`, password: "password123", name: "Vpn Player" };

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
const games = [];
for (const name of ["Trouble", "No WebRTC"]) {
  const { data } = await httpsCallable(fns, "createGame")({ name: `${name} ${run}` });
  games.push({ id: data.id, code: (await getDoc(doc(db, "games", data.id, "gm", "meta"))).data().inviteCode });
}
await signOut(auth);
await account(PLAYER);
for (const g of games) await httpsCallable(fns, "joinGame")({ code: g.code });
await signOut(auth);
const [trouble, noRtc] = games;

const browser = await chromium.launch();
const errors = [];
/** WebRTC turned off, as a VPN extension or privacy setting does. */
const webrtcOff = () => {
  delete window.RTCPeerConnection;
  delete window.webkitRTCPeerConnection;
};
/** A network that lets the handshake through but never the connection: the host's answer goes nowhere. */
const neverConnects = () => {
  RTCPeerConnection.prototype.setRemoteDescription = function () {
    return Promise.resolve();
  };
};
async function signedIn(who, opts, init) {
  const ctx = await browser.newContext({ deviceScaleFactor: SHOTS ? 2 : 1, ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
    localStorage.setItem("solp-theme", "library");
  });
  if (init) await ctx.addInitScript(init);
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
const desktop = { viewport: { width: 1280, height: 800 } };

try {
  // 1. The GM hosts; a player whose network never lets the connection open tries twice.
  const gm = await signedIn(GM, desktop);
  await gm.goto(`${SITE}/games/${trouble.id}/gm`);
  await gm.waitForSelector("text=Sweeper", { timeout: 30_000 });
  const stuck = await signedIn(PLAYER, { ...devices["Pixel 7"] }, neverConnects);
  await stuck.goto(`${SITE}/games/${trouble.id}/play`);
  const bar = gm.locator(".connection-bar");
  await bar.waitFor({ timeout: 120_000 });
  assert.match(await bar.innerText(), /Vpn Player is having trouble connecting/);
  console.log("The GM hears who can't connect");
  await shot(gm, "1-gm-trouble");
  await bar.getByRole("button", { name: "Dismiss" }).click();
  await bar.waitFor({ state: "detached" });
  await stuck.context().close();

  // 2. A phone with WebRTC turned off says so, and Test my connection says what to do.
  const off = await signedIn(PLAYER, { ...devices["Pixel 7"], colorScheme: "dark" }, webrtcOff);
  await off.goto(`${SITE}/games/${trouble.id}/play`);
  await off.waitForSelector("text=/WebRTC is turned off in this browser, so it can't reach/", { timeout: 30_000 });
  await off.getByRole("button", { name: "Test my connection" }).click();
  await off.waitForSelector(".connection-check[data-verdict=off]", { timeout: 15_000 });
  assert.match(await off.locator(".connection-result").innerText(), /VPN extension/);
  console.log("A phone with WebRTC off says why");
  await shot(off, "2-phone-webrtc-off");
  await off.context().close();

  // 3. A GM screen with WebRTC turned off warns that nobody can connect.
  const gmOff = await signedIn(GM, desktop, webrtcOff);
  await gmOff.goto(`${SITE}/games/${noRtc.id}/gm`);
  await gmOff.waitForSelector("text=Sweeper", { timeout: 30_000 });
  await gmOff.waitForSelector(".connection-bar >> text=/no phone or board can connect/", { timeout: 15_000 });
  console.log("A GM screen with WebRTC off warns");
  await shot(gmOff, "3-gm-webrtc-off");

  assert.deepEqual(errors, [], "no page crashed");
  console.log("Connection help test passed");
} finally {
  await browser.close();
}
process.exit(0);
