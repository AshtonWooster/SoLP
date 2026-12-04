// The large-table check (beta plan A11), in real browsers on the emulators: a big campaign
// (tests/fixtures/bigTable.ts) on the GM screen, a phone slowed to a low-end Android's speed, and the
// board. Reports how long each takes to show the table and how much the main thread stalls.
// Not part of CI: run with `npm run test:e2e -- tests/e2e/largeTable.mjs`.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { bigTable } from "../fixtures/bigTable.ts";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Smoke GM" };
const PLAYER = { email: `player-${run}@example.com`, password: "password123", name: "Smoke Player" };

// Accounts and a game, made through the same functions the app calls.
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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Smoke ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
const big = bigTable();
await setDoc(doc(db, "games", gameId, "table", "state"), JSON.parse(JSON.stringify(big)));
await signOut(auth);
await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
console.log(`game ${gameId}, invite ${code}`);

const browser = await chromium.launch();
const errors = [];
async function signedIn(who) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] })));
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", who.email);
  await page.fill("input[type=password]", who.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return page;
}


/** Long tasks (over 50 ms) on a page from now on: how many, and their total time. */
const watchStalls = (page) =>
  page.evaluate(() => {
    window.__stalls = { n: 0, ms: 0 };
    new PerformanceObserver((l) => l.getEntries().forEach((e) => ((window.__stalls.n += 1), (window.__stalls.ms += e.duration)))).observe({ type: "longtask", buffered: false });
  });
const stalls = (page) => page.evaluate(() => window.__stalls);
const report = [];
const timed = async (label, fn) => {
  const start = Date.now();
  await fn();
  const ms = Date.now() - start;
  report.push(`${label}: ${(ms / 1000).toFixed(1)} s`);
  console.log(report.at(-1));
};

try {
  const gm = await signedIn(GM);
  await timed("GM screen shows the big table", async () => {
    await gm.goto(`${SITE}/games/${gameId}/gm`);
    await gm.waitForSelector("text=Thug 15", { timeout: 60_000 });
  });
  await watchStalls(gm);

  const player = await signedIn(PLAYER);
  const cdp = await player.context().newCDPSession(player);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await player.setViewportSize({ width: 412, height: 915 });
  await timed("Phone (4x slower CPU) connects and shows the table", async () => {
    await player.goto(`${SITE}/games/${gameId}/play`);
    await player.waitForSelector(".waiting-screen", { state: "detached", timeout: 90_000 });
  });
  await watchStalls(player);

  const board = await (await player.context()).newPage();
  board.on("pageerror", (e) => errors.push(`board: ${e.message}`));
  await timed("Board shows the big table", async () => {
    await board.goto(`${SITE}/games/${gameId}/board`);
    await board.waitForSelector("text=Thug 15", { timeout: 60_000 });
  });

  // Let everything settle, as between turns.
  await gm.waitForTimeout(5000);
  const g = await stalls(gm);
  const p = await stalls(player);
  report.push(`GM main-thread stalls while two devices joined: ${g.n}, ${Math.round(g.ms)} ms in all`);
  report.push(`Phone main-thread stalls after it showed the table: ${p.n}, ${Math.round(p.ms)} ms in all`);
  console.log(report.slice(-2).join("\n"));
  assert.deepEqual(errors, [], "no page crashed");
  console.log("LARGE TABLE REPORT\n" + report.join("\n"));
} finally {
  await browser.close();
}
process.exit(0);
