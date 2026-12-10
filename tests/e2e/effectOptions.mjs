// End-to-end: the newer automated effect options in the effect editor, on the Firebase emulators in a
// real browser. The GM opens a Passive that uses them ("When something happens near…", OR between
// checks, % Stagger, dice on the Page gaining Power, how many copies work, reach), switches a check
// from AND to OR, and picks "rounded up" for a "for every X stacks". Run with
// `npm run test:e2e -- tests/e2e/effectOptions.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-fx-${run}@example.com`, password: "password123", name: "Effects GM" };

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

await setDoc(doc(db, "games", gameId, "effects", "bloodletter"), {
  name: "Bloodletter",
  kind: "passive",
  slot: "weapon",
  cost: 2,
  maxCopies: 5,
  reach: { n: 1, type: "melee" },
  decay: "none",
  updatedAt: 1,
  rules: [
    {
      id: "r1",
      when: "use",
      checks: [
        { kind: "health", gauge: "stagger", whose: "them", cmp: "atMost", n: 50 },
        { kind: "moved", cmp: "atLeast", n: 3 },
      ],
      actions: [{ kind: "pagePower", amount: { kind: "effectStacks", n: 1, effectId: "preset:bleed", whose: "them", per: 3 }, pick: "random", count: 1 }],
    },
    {
      id: "r2",
      when: "nearby",
      near: { event: "hit", range: 2, of: "me" },
      checks: [{ kind: "side", side: "enemies" }],
      actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 1 }, effectId: "preset:bleed" }],
    },
    {
      id: "r3",
      when: "rollMax",
      checks: [],
      actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: "preset:bleed" }],
    },
    {
      id: "r4",
      when: "use",
      checks: [],
      actions: [{ kind: "pageRaiseMax", amount: { kind: "number", n: 1 }, pick: "all" }],
    },
    {
      id: "r5",
      when: "use",
      checks: [],
      actions: [{ kind: "pageLowerPower", amount: { kind: "number", n: 1 }, pick: "random", countBy: { kind: "effectStacks", n: 1, effectId: "preset:bleed", whose: "me" } }],
    },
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
const saved = async () => (await getDoc(doc(db, "games", gameId, "effects", "bloodletter"))).data();

// A Chromium of your own (another Playwright version than this project's): CHROMIUM_PATH=/path/to/chrome.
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

  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive&open=bloodletter`);
  const rule1 = gm.locator('section[aria-label="Rule 1"]');
  await rule1.waitFor({ timeout: 20_000 });
  // The card text reads the new pieces back.
  await gm.locator("text=a random die on the Page gets +1 Power for every 3 Bleed on them").first().waitFor();
  await gm.locator("text=When someone within 2 tiles of me is hit").first().waitFor();
  await gm.locator("text=Up to 5 copies of this work at once").first().waitFor();
  // "Increase the Max of dice on the Page" (a 2-10 die becomes 2-11), with its dice picker.
  await gm.locator("text=the Max of every die on the Page goes up by 1").first().waitFor();
  const rule4 = gm.locator('section[aria-label="Rule 4"]');
  assert.equal(await rule4.locator('select[aria-label="Which dice"]').inputValue(), "all");
  // How many random dice, as an amount instead of a number.
  await gm.locator("text=random dice (equal to my Bleed) on the Page get −1 Power").first().waitFor();

  // AND → OR between the two checks, and "rounded up".
  await rule1.locator('select[aria-label="And or or"]').selectOption("or");
  await rule1.locator('details.piece-adjust summary').first().click();
  await rule1.locator('select[aria-label="Amount rounded"]').selectOption("up");
  await eventually(async () => {
    const d = await saved();
    assert.equal(d.rules[0].checks[1].or, true);
    assert.equal(d.rules[0].actions[0].amount.round, "up");
    assert.equal(d.maxCopies, 5);
    assert.deepEqual(d.reach, { n: 1, type: "melee" });
    assert.deepEqual(d.rules[1].near, { event: "hit", range: 2, of: "me" });
  });
  await gm.locator("text=or if I moved at least 3 tiles in a straight line this turn").first().waitFor();
  console.log("Effect editor: near, OR, rounding, Page dice Power, copies and reach");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-effect-options.png"), fullPage: true });
    await rule1.screenshot({ path: join(SHOTS, "2-rule-or-page-power.png") });
    await gm.locator('section[aria-label="Rule 2"]').screenshot({ path: join(SHOTS, "3-rule-nearby.png") });
    await gm.locator('section[aria-label="Rule 4"]').screenshot({ path: join(SHOTS, "4-rule-increase-max.png") });
    await gm.locator('section[aria-label="Rule 5"]').screenshot({ path: join(SHOTS, "5-rule-dice-by-amount.png") });
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
process.exit(0);
