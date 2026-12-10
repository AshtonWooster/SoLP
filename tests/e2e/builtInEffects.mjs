// End-to-end: a new game's effect library starts without the built-in statuses (Burn, Bleed…: they
// come from the Workshop now) and points the GM there, while a game from before keeps them. Run with
// `npm run test:e2e -- tests/e2e/builtInEffects.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, deleteField, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-builtin-${run}@example.com`, password: "password123", name: "Built-in GM" };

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
const fresh = (await httpsCallable(fns, "createGame")({ name: `New ${run}` })).data.id;
const older = (await httpsCallable(fns, "createGame")({ name: `Older ${run}` })).data.id;
assert.equal((await getDoc(doc(db, "games", fresh))).data().settings.builtInEffects, false, "createGame saves new games without the built-ins");
// A game from before the change has nothing saved.
await updateDoc(doc(db, "games", older), { "settings.builtInEffects": deleteField() });

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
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

  await gm.goto(`${SITE}/games/${fresh}/effects?kind=status`);
  await gm.locator("text=Make one, or add some from the").waitFor({ timeout: 20_000 });
  assert.equal(await gm.locator(".chip.static", { hasText: "Built in" }).count(), 0, "no built-ins in a new game");
  assert.equal(await gm.locator('a[href="/workshop"]').count() > 0, true);
  console.log("New game: no built-in statuses, Workshop link");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "1-new-game-statuses.png") });

  await gm.goto(`${SITE}/games/${fresh}/effects?kind=proficiency`);
  await gm.locator("text=find a tree in the").waitFor({ timeout: 20_000 });
  assert.equal(await gm.locator("button", { hasText: "Add placeholder Proficiencies" }).count(), 0);
  console.log("New game: no placeholder Proficiencies");

  await gm.goto(`${SITE}/games/${older}/effects?kind=status`);
  await gm.locator(".chip.static", { hasText: "Built in" }).first().waitFor({ timeout: 20_000 });
  assert.equal(await gm.locator(".chip.static", { hasText: "Built in" }).count(), 7, "an older game keeps its 7 built-ins");
  console.log("Older game: built-ins kept");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "2-older-game-statuses.png") });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
process.exit(0);
