// End-to-end: the 5 December rulebook in a real browser, on the Firebase emulators. The GM picks the
// Latest ruleset preset (which now turns on Revive with Medicine, Non-lethal blows, Mass Attacks use
// the Weapon's range, Force Damage, and Rounds and joining mid-combat), then gives a library Weapon
// an Offensive Type and reads its Special Page Points guide. Run with
// `npm run test:e2e -- tests/e2e/rulesetDecember.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-dec-${run}@example.com`, password: "password123", name: "Ruleset GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `December ${run}` });
const gameId = made.id;

const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const page = (id, name, cost, dice) => ({ id, name, kind: "basic", cost, type: "melee", dice, effect: "" });
await setDoc(doc(db, "games", gameId, "equipment", "maul"), {
  id: "maul", kind: "weapon", name: "Workshop Maul", hands: 2, rank: 8, category: "melee", property: "heavy", style: "offensive",
  description: "A sledge from a Backstreets workshop.", passives: [],
  pages: [page("m1", "Overhead Smash", 3, [die("a", "blunt", 8, 2), die("b", "slash", 6, 1)]), page("m2", "Brace", 1, [die("c", "block", 6, 1)])],
  updatedAt: 1,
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
const saved = async (...path) => (await getDoc(doc(db, ...path))).data();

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

  // Game settings: the Latest ruleset preset turns on the five new switches.
  await gm.goto(`${SITE}/games/${gameId}/settings?tab=settings`);
  await gm.locator('[aria-label="Combat rules presets"] strong >> text=Latest ruleset').click({ timeout: 20_000 });
  await eventually(async () => {
    const s = (await saved("games", gameId)).settings;
    for (const k of ["reviveWithMedicine", "nonLethalBlows", "massAttackWeaponRange", "forceDamage", "roundOrder", "weaponProperties"]) assert.equal(s[k], true, k);
  });
  for (const label of ["Revive with Medicine", "Non-lethal blows", "Mass Attacks use the Weapon's range", "Force Damage", "Rounds and joining mid-combat"]) {
    await gm.locator(`.settings-switches >> text=${label}`).first().waitFor();
  }
  console.log("Game settings: Latest ruleset turns on the 5 December rules");
  if (SHOTS) {
    const list = gm.locator(".settings-switches");
    await list.locator("text=Knocked Out rules").first().scrollIntoViewIfNeeded();
    await gm.waitForTimeout(400);
    await list.screenshot({ path: join(SHOTS, "1-game-settings.png") });
  }

  // The Weapon: Offensive Type tiles, a mismatched die flagged, and the Page Points guide.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Workshop Maul", { timeout: 20_000 });
  const bench = gm.locator(".equip-bench.weapon");
  await bench.waitFor();
  await bench.locator('[aria-label="Offensive Type"] >> text=Blunt').click();
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "maul")).offensiveType, "blunt"));
  await bench.locator("text=Its attack dice are all Blunt").waitFor();
  const guide = bench.locator("details.weapon-points");
  await guide.locator("summary").click();
  // In the library the Weapon's Rank (8) stands for the character's: 3-Light Page, 2 × 2 + 2 × 2 = 8, and Heavy's +2.
  await guide.locator("text=Overhead Smash").waitFor();
  assert.match(await guide.innerText(), /Overhead Smash: 10 Page Points to make it a Special Page \(8, \+2/);
  assert.match(await guide.innerText(), /Adding 1, 2 or 3 dice costs 3, 7, 12/);
  console.log("Weapon: Offensive Type and the Special Page Points guide");
  if (SHOTS) {
    await guide.scrollIntoViewIfNeeded();
    await gm.waitForTimeout(400);
    await gm.screenshot({ path: join(SHOTS, "2-weapon-offensive-type.png"), fullPage: true });
  }
  assert.deepEqual(errors, []);
  console.log("5 December ruleset end-to-end passed");
} finally {
  await browser.close();
}
process.exit(0);
