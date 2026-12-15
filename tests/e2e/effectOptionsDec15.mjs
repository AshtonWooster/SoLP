// End-to-end: the effect options added 15 December 2026, in the effect editor on the Firebase emulators
// in a real browser. The GM opens a Dice effect that gives dice on its Page Power when its die hits and
// points it at the next die, then turns a Passive's rule into an "Always" rule that gives an extra
// Speed Die, and a status into an Always Slash Resistance. Run with `npm run test:e2e -- tests/e2e/effectOptionsDec15.mjs`.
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
const GM = { email: `gm-fx15-${run}@example.com`, password: "password123", name: "Effects GM" };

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
await setDoc(doc(db, "games", gameId, "effects", "followup"), {
  name: "Follow-up",
  kind: "die",
  decay: "none",
  updatedAt: 1,
  rules: [{ id: "r1", when: "clashWin", checks: [], actions: [{ kind: "pagePower", amount: { kind: "number", n: 2 }, pick: "random", count: 1 }] }],
});
await setDoc(doc(db, "games", gameId, "effects", "endure"), { name: "Endure", kind: "status", decay: "none", updatedAt: 1, rules: [{ id: "e1", when: "turnEnd", checks: [], actions: [{ kind: "loseStacks", amount: n1 }] }] });
await setDoc(doc(db, "games", gameId, "effects", "quick"), {
  name: "Quickened",
  kind: "passive",
  slot: "augment",
  cost: 2,
  decay: "none",
  updatedAt: 1,
  rules: [{ id: "q1", when: "roundStart", checks: [], actions: [{ kind: "heal", target: { who: "me" }, amount: n1 }] }],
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

  // A Dice effect: "When this die wins a Clash, the next die on the Page gets +2 Power".
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=die&open=followup`);
  const rule1 = gm.locator('section[aria-label="Rule 1"]');
  await rule1.waitFor({ timeout: 20_000 });
  await gm.locator("text=When this die wins a Clash, a random die on the Page gets +2 Power.").first().waitFor();
  const which = rule1.locator('select[aria-label="Which dice"]');
  const picks = await which.locator("option").evaluateAll((os) => os.map((o) => o.value));
  for (const p of ["next", "previous", "others", "nth"]) assert.ok(picks.includes(p), p);
  await which.selectOption("next");
  await gm.locator("text=When this die wins a Clash, the next die on the Page gets +2 Power.").first().waitFor();
  await eventually(async () => assert.equal((await saved("followup")).rules[0].actions[0].pick, "next"));
  await which.selectOption("nth");
  await gm.locator("text=the 2nd die on the Page gets +2 Power").first().waitFor();
  await rule1.locator('input[aria-label="Die number"]').fill("3");
  await rule1.locator('input[aria-label="Die number"]').blur();
  await gm.locator("text=the 3rd die on the Page gets +2 Power").first().waitFor();
  await eventually(async () => assert.equal((await saved("followup")).rules[0].actions[0].count, 3));
  await which.selectOption("next");
  await eventually(async () => assert.equal((await saved("followup")).rules[0].actions[0].pick, "next"));
  console.log("Effect editor: a die's rule changes the next die on its Page");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-next-die.png"), fullPage: true });
    await rule1.screenshot({ path: join(SHOTS, "2-next-die-rule.png") });
  }

  // A Passive made Always: its heal (a one-off) gives way to an extra Speed Die, and "how often" goes.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive&open=quick`);
  const q = gm.locator('section[aria-label="Rule 1"]');
  await q.waitFor({ timeout: 20_000 });
  assert.equal(await q.locator('select[aria-label="How often"]').count(), 1);
  await q.locator('select[aria-label="When"]').selectOption("always");
  await gm.locator("text=Always, I get 1 more Speed Die.").first().waitFor();
  assert.equal(await q.locator('select[aria-label="How often"]').count(), 0);
  await eventually(async () => {
    const r = (await saved("quick")).rules[0];
    assert.equal(r.when, "always");
    assert.deepEqual(r.actions.map((a) => a.kind), ["speedDice"]);
  });
  const actions = await q.locator("select").filter({ has: gm.locator('option[value="speedDice"]') }).first().locator("option").evaluateAll((os) => os.map((o) => o.value));
  assert.ok(actions.includes("addPower") && actions.includes("draw") && actions.includes("discard") && !actions.includes("heal"), "only always-on actions are offered");
  console.log("Effect editor: an Always Passive with an extra Speed Die");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "3-always-speed-die.png"), fullPage: true });
    await q.screenshot({ path: join(SHOTS, "4-always-rule.png") });
  }

  // "+ Do something else": an Always Page draw, once a turn.
  await q.locator("button", { hasText: "+ Do something else" }).click();
  await q.locator('select[aria-label="Action"]').nth(1).selectOption("draw");
  await gm.locator("text=Always, I get 1 more Speed Die and I draw 1 Page at the start of each of my turns.").first().waitFor();
  await eventually(async () => assert.deepEqual((await saved("quick")).rules[0].actions.map((a) => a.kind), ["speedDice", "draw"]));
  console.log("Effect editor: an Always Passive that draws a Page each turn");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await q.screenshot({ path: join(SHOTS, "5-always-draw-rule.png") });
  }

  // A status made Always: a Resistance that holds while it's on its holder.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=status&open=endure`);
  const e = gm.locator('section[aria-label="Rule 1"]');
  await e.waitFor({ timeout: 20_000 });
  await e.locator('select[aria-label="When"]').selectOption("always");
  await e.locator('select[aria-label="Action"]').first().selectOption("resist");
  await e.locator('select[aria-label="Resistance type"]').selectOption("slash");
  await gm.locator("text=Always, my Resistance and Stagger Resistance to Slash are Endured.").first().waitFor();
  assert.equal(await e.locator('select[aria-label="Who"]').count(), 0);
  assert.equal(await e.locator('select[aria-label="Resistance for"]').count(), 0);
  await eventually(async () => {
    const r = (await saved("endure")).rules[0];
    assert.equal(r.when, "always");
    assert.equal(r.actions[0].kind, "resist");
    assert.equal(r.actions[0].dmgType, "slash");
  });
  console.log("Effect editor: an Always status that changes a Resistance");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await e.screenshot({ path: join(SHOTS, "6-always-resist-rule.png") });
  }
  // …or to a random type, picked once a combat.
  await e.locator('select[aria-label="Resistance type"]').selectOption("random");
  await gm.locator("text=Always, my Resistance and Stagger Resistance to a random damage type (picked once a combat) are Endured.").first().waitFor();
  await eventually(async () => assert.equal((await saved("endure")).rules[0].actions[0].dmgType, "random"));
  console.log("Effect editor: an Always Resistance to a random type");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await e.screenshot({ path: join(SHOTS, "7-always-random-resist-rule.png") });
  }
  // …and as many random types as its stacks (1 per stack), or still just one.
  await e.locator('select[aria-label="How many types"]').selectOption("perStack");
  await gm.locator("text=to 1 random damage type per stack (picked once a combat) are Endured.").first().waitFor();
  await eventually(async () => assert.equal((await saved("endure")).rules[0].actions[0].countBy?.kind, "perStack"));
  console.log("Effect editor: an Always Resistance to 1 random type per stack");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await e.screenshot({ path: join(SHOTS, "8-always-random-resist-per-stack.png") });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
process.exit(0);
