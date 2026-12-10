// End-to-end: the effect options added 10 December 2026, in the effect editor on the Firebase emulators
// in a real browser. The GM opens a Passive that ignores changes to its dice and takes less Stagger
// damage, picks the new On Use Min and Max actions for "When I use a Page", and sets a limit on how many
// stacks of an Effect its owner can hold; then opens a Stun status that skips a turn. Run with
// `npm run test:e2e -- tests/e2e/effectOptionsDec10.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-fx10-${run}@example.com`, password: "password123", name: "Effects GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Effects ${run}` });
const gameId = made.id;

await setDoc(doc(db, "games", gameId, "effects", "haste"), { name: "Haste", kind: "status", decay: "allAtRoundEnd", updatedAt: 1, rules: [] });
await setDoc(doc(db, "games", gameId, "effects", "stunned"), {
  name: "Stunned",
  kind: "status",
  decay: "allAtTurnEnd",
  updatedAt: 1,
  rules: [{ id: "s1", when: "turnStart", checks: [], actions: [{ kind: "skipTurn", target: { who: "me" }, amount: { kind: "number", n: 1 } }] }],
});
await setDoc(doc(db, "games", gameId, "effects", "ironwill"), {
  name: "Iron Will",
  kind: "passive",
  slot: "armor",
  cost: 2,
  decay: "none",
  updatedAt: 1,
  rules: [
    { id: "r1", when: "roll", checks: [], actions: [{ kind: "ignorePower", amount: { kind: "number", n: 1 }, ignore: "losses" }] },
    { id: "r2", when: "takingDamage", checks: [], actions: [{ kind: "lessStaggerTaken", amount: { kind: "number", n: 25 }, percent: true }] },
    { id: "r3", when: "use", checks: [], actions: [{ kind: "pageRaiseMax", amount: { kind: "number", n: 1 }, pick: "all" }] },
  ],
});

async function eventually(check, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return await check();
    } catch (err) {
      if (Date.now() > end) throw err;
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}
const saved = async (id) => (await getDoc(doc(db, "games", gameId, "effects", id))).data();

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive&open=ironwill`);
  const rule1 = gm.locator('section[aria-label="Rule 1"]');
  await rule1.waitFor({ timeout: 20_000 });
  await gm.locator("text=the die ignores anything that lowers its Power, Min and Max").first().waitFor();
  await gm.locator("text=I take 25% less Stagger damage").first().waitFor();
  assert.equal(await rule1.locator('select[aria-label="Which changes"]').inputValue(), "losses");

  // "When I use a Page" offers the Min and Max of the Page's dice, up and down, not only Power.
  const rule3 = gm.locator('section[aria-label="Rule 3"]');
  const offered = await rule3.locator('select[aria-label="Action"] option').allTextContents();
  for (const label of ["Dice on the Page gain Power", "Dice on the Page lose Power", "Increase the Max of dice on the Page", "Lower the Max of dice on the Page", "Raise the Min of dice on the Page", "Lower the Min of dice on the Page"]) {
    assert.ok(offered.includes(label), `On Use offers "${label}"`);
  }
  await rule3.locator('select[aria-label="Action"]').selectOption("pageRaiseMin");
  await gm.locator("text=the Min of a random die on the Page goes up by 1").first().waitFor();

  // Gains and losses both, then a stack limit.
  await rule1.locator('select[aria-label="Which changes"]').selectOption("both");
  const limit = gm.locator('section[aria-label="Stack limit"]');
  await limit.locator('select[aria-label="Limit stacks of"]').selectOption("on");
  await limit.locator('select[aria-label="Limited Effect"]').selectOption("haste");
  await gm.locator("text=I can have up to 3 Haste").first().waitFor();
  await eventually(async () => {
    const d = await saved("ironwill");
    assert.equal(d.rules[0].actions[0].ignore, undefined);
    assert.equal(d.rules[2].actions[0].kind, "pageRaiseMin");
    assert.deepEqual(d.cap, { effectId: "haste", max: 3 });
  });
  console.log("Effect editor: ignore dice changes, less Stagger damage, On Use Min and Max, stack limit");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-iron-will.png"), fullPage: true });
    await rule3.screenshot({ path: join(SHOTS, "2-on-use-min-max.png") });
  }

  await gm.goto(`${SITE}/games/${gameId}/effects?kind=status&open=stunned`);
  await gm.locator('section[aria-label="Rule 1"]').waitFor({ timeout: 20_000 });
  await gm.locator("text=At the start of my turn, I skip my next turn").first().waitFor();
  console.log("Effect editor: skip a turn");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "3-stunned.png"), fullPage: true });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
process.exit(0);
