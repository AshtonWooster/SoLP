// End-to-end: the Game settings that went on 12 December. A saved game that still holds the old
// fields shows none of their switches, and each person turns E.G.O. cinematics and Marks on the map
// off for themselves in Account settings, saved in their account's preferences. Run with
// `npm run test:e2e -- tests/e2e/settingsCleanup.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-clean-${run}@example.com`, password: "password123", name: "Cleanup GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Cleanup ${run}` });
const gameId = made.id;
// A game saved before the change, with every retired switch set the "old" way.
const OLD = { approveTransfers: true, crafting: false, proficiencyRanks: false, equipmentBreaks: false, egoCinematics: true, mapMarks: true };
await updateDoc(doc(db, "games", gameId), Object.fromEntries(Object.entries(OLD).map(([k, v]) => [`settings.${k}`, v])));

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

const GONE = ["Approve item trades", "Crafting", "Proficiency ranks", "Equipment can break", "E.G.O. cinematics", "Marks on the map"];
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

  await gm.goto(`${SITE}/games/${gameId}/settings?tab=settings`);
  const switches = gm.locator(".settings-switches");
  await switches.first().waitFor({ timeout: 20_000 });
  await gm.getByRole("switch", { name: "Party stash", exact: true }).waitFor({ timeout: 20_000 });
  for (const g of GONE) assert.equal(await gm.getByRole("switch", { name: g, exact: true }).count(), 0, `${g} has no switch`);
  console.log("Game settings show none of the retired switches");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "1-game-settings.png"), fullPage: true });

  await gm.goto(`${SITE}/settings#account-preferences`);
  const cine = gm.getByRole("switch", { name: "E.G.O. cinematics", exact: true });
  const marks = gm.getByRole("switch", { name: "Marks on the map", exact: true });
  await cine.waitFor({ timeout: 20_000 });
  assert.equal(await cine.isChecked(), true, "on by default");
  assert.equal(await marks.isChecked(), true, "on by default");
  await cine.click();
  await marks.click();
  await eventually(async () => {
    const prefs = (await getDoc(doc(db, "users", cred.user.uid))).data().prefs;
    assert.equal(prefs.egoCinematics, false);
    assert.equal(prefs.mapMarks, false);
  });
  console.log("E.G.O. cinematics and Marks on the map saved as the person's own preferences");
  if (SHOTS) {
    await gm.locator("#account-preferences").scrollIntoViewIfNeeded();
    await gm.locator("#account-preferences").screenshot({ path: join(SHOTS, "2-account-preferences.png") });
  }
  assert.deepEqual(errors, []);
  console.log("Settings cleanup e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
