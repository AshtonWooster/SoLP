// End-to-end: a Page's one description and On Use effects, and VFX on Dice effects, on the Firebase
// emulators in a real browser. The GM opens an older library Page with text on a die, moves it into
// the Page description, slots an On Use effect, then links a VFX to a Dice effect to play on its target.
// Run with `npm run test:e2e -- tests/e2e/pageEffects.mjs`. Set SHOTS_DIR to save screenshots.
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
const GM = { email: `gm-pe-${run}@example.com`, password: "password123", name: "Page GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Pages ${run}` });
const gameId = made.id;

const me = { who: "me" };
const them = { who: "them" };
const dieFx = (name, when, actions) => ({ name, kind: "die", decay: "none", rules: [{ id: "r1", when, checks: [], actions }], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "effects", "focus"), dieFx("Focus", "use", [{ kind: "give", target: me, amount: { kind: "number", n: 2 }, effectId: "preset:poise" }]));
await setDoc(doc(db, "games", gameId, "effects", "cleave"), dieFx("Cleave", "hit", [{ kind: "give", target: them, amount: { kind: "number", n: 1 }, effectId: "preset:bleed" }]));
// A Page saved before Pages had one description: text on each die.
const die = (id, kind, sides, basePower, extra = {}) => ({ id, kind, counter: false, sides, basePower, ...extra });
await setDoc(doc(db, "games", gameId, "pages", "rend"), {
  id: "rend", name: "Rending Arc", kind: "special", cost: 2, type: "melee",
  dice: [die("d1", "slash", 6, 3, { effect: "On Hit: Inflict 2 Bleed", effectIds: ["cleave"] }), die("d2", "blunt", 4, 2)],
  effect: "On Use: Gain 1 Light", updatedAt: 1,
});
const layer = { id: "l1", type: "particles", color: "#ff3d5a", color2: "#ffd166", size: 1.4, speed: 1.2, opacity: 0.9, shape: "spark", flow: "burst", count: 18 };
await setDoc(doc(db, "games", gameId, "vfx", "spray"), { name: "Blood spray", layers: [layer], statuses: [], play: "proc", updatedAt: 1 });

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

const browser = await chromium.launch();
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

  // The older Page: its die's own text shows, with a way to move it; a die without text has no box.
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.click('button[aria-label^="Rending Arc"]', { timeout: 20_000 });
  const dieText = gm.locator('input[aria-label="This die\'s own text"]');
  await dieText.waitFor();
  assert.equal(await dieText.count(), 1, "only the die that has text shows a box");
  assert.equal(await dieText.inputValue(), "On Hit: Inflict 2 Bleed");
  if (SHOTS) await gm.locator(".page-bench").screenshot({ path: join(SHOTS, "1-before-move.png") });
  await gm.click("text=Move to Page description");
  assert.equal(await dieText.count(), 1, "the box stays while editing");
  assert.equal(await gm.inputValue('textarea[aria-label="Page description"]'), "On Use: Gain 1 Light\nDie 1: On Hit: Inflict 2 Bleed");

  // An On Use effect on the Page itself.
  await gm.click('button[aria-label="Slot an On Use effect"]');
  await gm.click('.effect-picker-pop .effect-picker-opt:has-text("Focus")');
  await gm.waitForSelector(".page-effects >> text=Focus");
  await eventually(async () => {
    const saved = (await getDoc(doc(db, "games", gameId, "pages", "rend"))).data();
    assert.deepEqual(saved.effectIds, ["focus"]);
    assert.equal(saved.dice[0].effect, undefined);
    assert.deepEqual(saved.dice[0].effectIds, ["cleave"], "the die keeps its Dice effect");
    assert.match(saved.effect, /Die 1: On Hit: Inflict 2 Bleed$/);
  });
  console.log("Moved a die's text into the Page description and slotted an On Use effect");
  if (SHOTS) {
    await gm.reload();
    await gm.click('button[aria-label^="Rending Arc"]', { timeout: 20_000 });
    await gm.waitForSelector(".page-effects >> text=Focus");
    assert.equal(await dieText.count(), 0, "once moved, the die has no text box");
    await gm.locator(".page-bench").screenshot({ path: join(SHOTS, "2-page-editor.png") });
    await gm.screenshot({ path: join(SHOTS, "3-page-library.png") });
  }

  // A VFX on a Dice effect, played on the one it hits.
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=spray`);
  await gm.getByRole("tab", { name: /Where it plays/ }).click({ timeout: 20_000 });
  const section = gm.locator('section[aria-label="Dice effects"]');
  await section.locator("button >> text=Cleave").click({ timeout: 20_000 });
  await section.locator("text=On the one it goes off against").click();
  await eventually(async () => {
    const saved = (await getDoc(doc(db, "games", gameId, "vfx", "spray"))).data();
    assert.deepEqual(saved.statuses, ["cleave"]);
    assert.equal(saved.target, "them");
  });
  console.log("Linked a VFX to a Dice effect, played on its target");
  if (SHOTS) await section.screenshot({ path: join(SHOTS, "4-vfx-dice-effects.png") });

  // The Effect library shows it on the Dice effect too.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=die&open=cleave`);
  await gm.waitForTimeout(1500);
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "5-effect-library.png") });
  assert.deepEqual(errors, [], "no page crashed");
  console.log("Page effects e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
