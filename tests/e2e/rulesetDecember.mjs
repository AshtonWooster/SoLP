// End-to-end: the 5 December rulebook in a real browser, on the Firebase emulators. The GM picks the
// Latest ruleset preset (the rulebook's core rules are always on now, so only Ammo, recovery and
// Effects wearing off are left to choose), gives a library Mass Attack Page a target limit and an
// Instant Page a range, then gives a library Weapon an Offensive Type and reads its Special Page Points guide. Run with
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
const page = (id, name, cost, dice, type = "melee") => ({ id, name, kind: "basic", cost, type, dice, effect: "" });
await setDoc(doc(db, "games", gameId, "pages", "sweep"), { ...page("sweep", "Wide Sweep", 2, [die("s", "slash", 6, 1)], "massIndividual"), updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "pages", "flare"), { ...page("flare", "Signal Flare", 1, [], "instant"), updatedAt: 1 });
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

  // Game settings: the rulebook's core rules have no switch; Latest ruleset turns on what's left.
  await gm.goto(`${SITE}/games/${gameId}/settings?tab=settings`);
  await gm.locator('[aria-label="Combat rules presets"] strong >> text=Latest ruleset').click({ timeout: 20_000 });
  await eventually(async () => {
    const s = (await saved("games", gameId)).settings;
    for (const k of ["rangedAmmo", "endOfCombatRecovery", "clearEffectsAfterCombat"]) assert.equal(s[k], true, k);
  });
  const switches = gm.locator(".settings-switches");
  await switches.locator("text=Ranged Pages use Ammo").first().waitFor();
  const listed = await switches.innerText();
  for (const label of ["Knocked Out rules", "Revive with Medicine", "Non-lethal blows", "Weapon properties", "Mass Attacks use the Weapon's range", "Armor follows", "Switch Ammo from the inventory", "Force Damage", "Rounds and joining mid-combat"]) {
    assert.ok(!listed.includes(label), `${label} has no switch`);
  }
  console.log("Game settings: the core rules are always on; Latest ruleset sets the rest");
  if (SHOTS) {
    const list = switches;
    await list.locator("text=Ranged Pages use Ammo").first().scrollIntoViewIfNeeded();
    await gm.waitForTimeout(400);
    await list.screenshot({ path: join(SHOTS, "1-game-settings.png") });
  }

  // Library Pages: a Mass Attack's optional target limit, and an Instant Page's range.
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.click('button[aria-label^="Wide Sweep"]', { timeout: 20_000 });
  let pageBench = gm.locator(".page-bench");
  await pageBench.locator("text=Any number in range").waitFor();
  await pageBench.locator('input[aria-label="Limit how many targets"]').check();
  await pageBench.locator('input[aria-label="Most targets"]').fill("3");
  await pageBench.locator('input[aria-label="Most targets"]').blur();
  await eventually(async () => assert.equal((await saved("games", gameId, "pages", "sweep")).maxTargets, 3));
  if (SHOTS) {
    await gm.waitForTimeout(400);
    await pageBench.screenshot({ path: join(SHOTS, "3-mass-attack-targets.png") });
  }
  await pageBench.locator('input[aria-label="Limit how many targets"]').uncheck();
  await eventually(async () => assert.equal((await saved("games", gameId, "pages", "sweep")).maxTargets, undefined));
  // An open Page takes the whole tab; go back to the grid for the next one.
  await gm.click("text=Back to all Pages");
  await gm.click('button[aria-label^="Signal Flare"]');
  pageBench = gm.locator(".page-bench");
  await pageBench.locator("text=0: only its user").waitFor();
  await pageBench.locator('input[aria-label="Instant range"]').fill("4");
  await pageBench.locator('input[aria-label="Instant range"]').blur();
  await eventually(async () => assert.equal((await saved("games", gameId, "pages", "flare")).instantRange, 4));
  console.log("Library Pages: a Mass Attack's target limit and an Instant Page's range save");

  // The Weapon: Offensive Type tiles, a mismatched die flagged, and the Page Points guide.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Workshop Maul", { timeout: 20_000 });
  const bench = gm.locator(".item-editor.weapon");
  await bench.waitFor();
  await bench.locator('[aria-label="Offensive Type"] >> text=Blunt').click();
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "maul")).offensiveType, "blunt"));
  await bench.locator('[aria-label="Offensive Type"] [aria-checked="true"]', { hasText: "Blunt" }).waitFor();
  const guide = bench.locator(".weapon-points");
  await guide.locator("summary").click();
  // In the library the Weapon's Rank (8) stands for the character's: 3-Light Page, 2 × 2 + 2 × 2 = 8, and Heavy's +2.
  await guide.locator("text=Overhead Smash").waitFor();
  assert.match(await guide.innerText(), /Overhead Smash: 10 to make it Special/);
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
