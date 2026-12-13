// End-to-end check that the GM screen's tool rail fits the window: one column on a tall screen, two
// on a laptop, three on a short window (src/components/RailMenu.tsx Rail), and a wrapping row on a narrow one.
// Run with `node scripts/test-e2e.mjs tests/e2e/gmRail.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-${run}@example.com`, password: "password123", name: "Rail GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Rail ${run}` });

const browser = await chromium.launch();
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1200 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${SITE}/login`);
  await page.fill("input[type=email]", GM.email);
  await page.fill("input[type=password]", GM.password);
  await page.click("button.big-button");
  await page.waitForURL(`${SITE}/`, { timeout: 20_000 });
  await page.goto(`${SITE}/games/${made.id}/gm`);
  await page.waitForSelector("text=Sweeper", { timeout: 30_000 });

  const rail = async () =>
    page.evaluate(() => {
      const nav = document.querySelector(".gm-toolbar");
      const tools = [...nav.querySelectorAll(".rail-btn")].map((b) => b.getBoundingClientRect());
      return {
        twoCol: nav.classList.contains("two-col"),
        lefts: new Set(tools.map((r) => Math.round(r.left))).size,
        lowest: Math.max(...tools.map((r) => r.bottom)),
        squashed: [...nav.querySelectorAll(".rail-btn")].filter((b) => b.getBoundingClientRect().height < 36).map((b) => `${b.getAttribute("aria-label")} ${b.getBoundingClientRect().height}`),
        vh: innerHeight,
      };
    });
  const at = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    return rail();
  };

  // A tall monitor: one column, as before.
  let r = await at(1920, 1200);
  assert.equal(r.twoCol, false, "one column on a tall screen");
  assert.equal(r.lefts, 1);
  assert.ok(r.lowest <= r.vh, "every tool on screen");

  // Laptops: two columns, every tool on screen at full size.
  for (const [w, h] of [[1366, 657], [1280, 720], [1536, 730], [1440, 790]]) {
    r = await at(w, h);
    assert.equal(r.twoCol, true, `two columns at ${w}×${h}`);
    assert.equal(r.lefts, 2);
    assert.ok(r.lowest <= r.vh, `every tool on screen at ${w}×${h} (lowest ${r.lowest}, window ${r.vh})`);
    assert.deepEqual(r.squashed, [], "buttons keep their size");
    if (SHOTS && w === 1366) await page.screenshot({ path: `${SHOTS}/rail-two-columns-${w}x${h}.png` });
  }

  // A short window (a laptop browser not maximised): three columns, still every tool on screen.
  for (const [w, h] of [[1440, 560], [900, 600]]) {
    r = await at(w, h);
    assert.equal(r.lefts, 3, `three columns at ${w}×${h}`);
    assert.ok(r.lowest <= r.vh, `every tool on screen at ${w}×${h} (lowest ${r.lowest}, window ${r.vh})`);
    assert.deepEqual(r.squashed, [], "buttons keep their size");
    if (SHOTS && w === 1440) await page.screenshot({ path: `${SHOTS}/rail-three-columns-${w}x${h}.png` });
  }
  r = await at(1366, 657);

  // A rail menu still opens beside the rail.
  await page.click(".gm-toolbar [aria-label='Clocks and calendar']");
  await page.waitForSelector(".toolbar-dropdown");
  const beside = await page.evaluate(() => document.querySelector(".toolbar-dropdown").getBoundingClientRect().left > document.querySelector(".gm-toolbar").getBoundingClientRect().right);
  assert.ok(beside, "menu opens to the rail's right");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rail-two-columns-menu-1366x657.png` });
  await page.keyboard.press("Escape");

  // Back to a tall window: one column again.
  r = await at(1920, 1200);
  assert.equal(r.twoCol, false, "back to one column");

  // A narrow screen keeps its wrapping row.
  r = await at(760, 900);
  assert.equal(r.twoCol, false, "no columns on a narrow screen");

  // Labels under the tools (account setting) still fit on a laptop.
  await page.setViewportSize({ width: 1366, height: 657 });
  await setDoc(doc(db, "users", cred.user.uid), { prefs: { railLabels: true } }, { merge: true });
  await page.waitForSelector(".gm-toolbar.labelled", { timeout: 30_000 });
  await page.waitForTimeout(600);
  r = await rail();
  assert.equal(r.twoCol, true, "two labelled columns");
  assert.ok(r.lowest <= r.vh, `every labelled tool on screen (lowest ${r.lowest}, window ${r.vh})`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/rail-two-columns-labelled-1366x657.png` });

  assert.deepEqual(errors, []);
  console.log("GM rail fits ✔");
} finally {
  await browser.close();
}
process.exit(0);
