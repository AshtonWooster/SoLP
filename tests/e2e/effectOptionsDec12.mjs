// End-to-end: the effect options added 12 December 2026, in the effect editor on the Firebase emulators
// in a real browser. The GM opens a Passive whose dice make the die they clash with ignore Power
// changes and switches it to both dice, then opens a Daze status that skips two turns starting with
// the current one and makes it three, and gives a Charge status a hard limit on itself. Run with `npm run test:e2e -- tests/e2e/effectOptionsDec12.mjs`.
// Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-fx12-${run}@example.com`, password: "password123", name: "Effects GM" };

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

const n1 = { kind: "number", n: 1 };
await setDoc(doc(db, "games", gameId, "effects", "steady"), {
  name: "Steady Hand",
  kind: "passive",
  slot: "weapon",
  cost: 2,
  decay: "none",
  updatedAt: 1,
  rules: [{ id: "r1", when: "roll", checks: [], actions: [{ kind: "ignorePower", amount: n1, whose: "them" }] }],
});
await setDoc(doc(db, "games", gameId, "effects", "daze"), {
  name: "Daze",
  kind: "status",
  decay: "allAtTurnEnd",
  updatedAt: 1,
  rules: [{ id: "s1", when: "gained", checks: [], actions: [{ kind: "skipTurn", target: { who: "me" }, amount: n1, turns: 2, now: true }] }],
});

await setDoc(doc(db, "games", gameId, "effects", "charge"), { name: "Charge", kind: "status", decay: "none", updatedAt: 1, rules: [] });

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

  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive&open=steady`);
  const rule1 = gm.locator('section[aria-label="Rule 1"]');
  await rule1.waitFor({ timeout: 20_000 });
  await gm.locator("text=the die it clashes with ignores changes to its Power, Min and Max").first().waitFor();
  assert.equal(await rule1.locator('select[aria-label="Whose die"]').inputValue(), "them");
  await rule1.locator('select[aria-label="Whose die"]').selectOption("both");
  await gm.locator("text=both dice in the Clash ignore changes to their Power, Min and Max").first().waitFor();
  await eventually(async () => assert.equal((await saved("steady")).rules[0].actions[0].whose, "both"));
  await rule1.locator('select[aria-label="Whose die"]').selectOption("mine");
  await eventually(async () => assert.equal((await saved("steady")).rules[0].actions[0].whose, undefined));
  await rule1.locator('select[aria-label="Whose die"]').selectOption("both");
  await eventually(async () => assert.equal((await saved("steady")).rules[0].actions[0].whose, "both"));
  console.log("Effect editor: ignore changes on the die it clashes with, or both dice");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-ignore-both-dice.png"), fullPage: true });
  }

  await gm.goto(`${SITE}/games/${gameId}/effects?kind=status&open=daze`);
  const daze = gm.locator('section[aria-label="Rule 1"]');
  await daze.waitFor({ timeout: 20_000 });
  await gm.locator("text=I skip my current (or next) turn and the one after it").first().waitFor();
  assert.equal(await daze.locator('select[aria-label="Starting"]').inputValue(), "now");
  await daze.locator('input[aria-label="Turns in a row"]').fill("3");
  await daze.locator('input[aria-label="Turns in a row"]').blur();
  await gm.locator("text=I skip my current (or next) turn and the 2 after it").first().waitFor();
  await eventually(async () => assert.equal((await saved("daze")).rules[0].actions[0].turns, 3));
  console.log("Effect editor: skip several turns, starting with the current one");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "2-skip-turns.png"), fullPage: true });
    await daze.screenshot({ path: join(SHOTS, "3-skip-turns-rule.png") });
  }

  // A status's limit on itself: "Charge (itself)" in the Limit menu, a hard limit of 10.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=status&open=charge`);
  const limit = gm.locator('section[aria-label="Stack limit"]');
  await limit.waitFor({ timeout: 20_000 });
  await limit.locator('select[aria-label="Limit stacks of"]').selectOption("on");
  await limit.locator('select[aria-label="Limited Effect"]').selectOption("self");
  await limit.locator('input[aria-label="Most stacks"]').fill("10");
  await limit.locator('input[aria-label="Most stacks"]').blur();
  await gm.locator("text=No one can have more than 10 stacks of this, whatever gives them.").first().waitFor();
  await eventually(async () => assert.deepEqual((await saved("charge")).cap, { effectId: "self", max: 10 }));
  console.log("Effect editor: a status's hard limit on itself");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "4-charge-limit.png"), fullPage: true });
    await limit.screenshot({ path: join(SHOTS, "5-charge-limit-card.png") });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
process.exit(0);
