// End-to-end: the redesigned Page, effect, Passive and equipment editors, on the Firebase emulators in
// a real browser. The GM edits a library Page (type and rarity tiles, a die added by type, Counter, two
// VFX slotted on the Page), gives a Dice effect two VFX, makes a Passive from its "Made for" tiles, and
// sets a weapon's property and an armor's Rank from their tiles. Run with
// `npm run test:e2e -- tests/e2e/editorRedesign.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-ed-${run}@example.com`, password: "password123", name: "Editor GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Editors ${run}` });
const gameId = made.id;
await updateDoc(doc(db, "games", gameId), { "settings.weaponProperties": true, "settings.armorByRank": true });

const me = { who: "me" };
const them = { who: "them" };
const dieFx = (name, when, actions) => ({ name, kind: "die", decay: "none", rules: [{ id: "r1", when, checks: [], actions }], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "effects", "searing"), dieFx("Searing", "hit", [{ kind: "give", target: them, amount: { kind: "number", n: 2 }, effectId: "preset:burn" }]));
await setDoc(doc(db, "games", gameId, "effects", "focus"), dieFx("Poise Up", "use", [{ kind: "give", target: me, amount: { kind: "number", n: 2 }, effectId: "preset:poise" }]));
await setDoc(doc(db, "games", gameId, "effects", "keen"), { name: "Keen Edge", kind: "passive", slot: "weapon", cost: 1, note: "+1 Power on Slash dice", decay: "none", rules: [], updatedAt: 1 });
const die = (id, kind, sides, basePower, extra = {}) => ({ id, kind, counter: false, sides, basePower, ...extra });
await setDoc(doc(db, "games", gameId, "pages", "cut"), {
  id: "cut", name: "Searing Cut", kind: "basic", cost: 2, type: "melee",
  dice: [die("d1", "slash", 6, 1, { effectIds: ["searing"] })],
  effect: "A cut that keeps burning long after the blade has passed.", effectIds: ["focus"], updatedAt: 1,
});
const layer = (color) => ({ id: "l1", type: "particles", color, color2: "#ffd166", size: 1.4, speed: 1.2, opacity: 0.9, shape: "spark", flow: "burst", count: 18 });
await setDoc(doc(db, "games", gameId, "vfx", "flare"), { name: "Golden flare", layers: [layer("#ffd166")], statuses: [], play: "proc", updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "vfx", "ember"), { name: "Ember slash", layers: [layer("#ff7a3d")], statuses: [], play: "proc", target: "them", updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "vfx", "smoke"), { name: "Smoke puff", layers: [layer("#888888")], statuses: [], play: "proc", updatedAt: 1 });
const page = (id, name, kind, cost, dice) => ({ id, name, kind, cost, type: "melee", dice, effect: "" });
await setDoc(doc(db, "games", gameId, "equipment", "blade"), {
  // Saved before weapons stopped picking a Damage Type: it keeps its Slash-only limit.
  id: "blade", kind: "weapon", name: "Cinder Blade", hands: 1, rank: 8, offensiveType: "slash", description: "A short blade forged in a Backstreets kiln.",
  passives: [{ id: "p1", name: "Keen Edge", cost: 1, description: "+1 Power on Slash dice", effectId: "keen" }],
  pages: [page("h1", "Hack", "basic", 1, [die("e1", "slash", 6, 1)]), page("h2", "Parry", "basic", 1, [die("e2", "block", 6, 1), die("e3", "slash", 4, 1)])], updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "equipment", "plate"), {
  id: "plate", kind: "armor", name: "Gilded Plate", rank: 6, description: "Gold leaf over Backstreets steel.", passives: [],
  pages: [], resistances: { slash: 0.5, pierce: 0.5, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 2 }, updatedAt: 1,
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
const saved = async (path) => (await getDoc(doc(db, ...path))).data();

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

  // The Page editor: tiles for type and rarity, a die added by type, Counter, and two VFX on the Page.
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.click('button[aria-label^="Searing Cut"]', { timeout: 20_000 });
  const bench = gm.locator(".page-bench");
  await bench.waitFor();
  await bench.locator('[aria-label="Basic or Special"] >> text=Special').click();
  await bench.locator('[aria-label="Page type"] [role=radio][title="Ranged"]').click();
  await bench.locator('[aria-label="Page type"] [role=radio][title="Melee"]').click();
  await bench.locator('button[aria-label="Add a Pierce die"]').click();
  await bench.locator('button[aria-label="Add a Block die"]').click();
  await bench.locator(".die-row").nth(2).locator("button.die-counter").click();
  await bench.locator('button[aria-label="More Light"]').click();
  const vfxPick = bench.locator('select[aria-label="Add a VFX to this Page"]');
  await vfxPick.selectOption("flare");
  await vfxPick.selectOption("ember");
  await bench.locator(".page-vfx >> text=Ember slash").waitFor();
  await eventually(async () => {
    const p = await saved(["games", gameId, "pages", "cut"]);
    assert.equal(p.kind, "special");
    assert.equal(p.type, "melee");
    assert.equal(p.cost, 3);
    assert.deepEqual(p.dice.map((d) => d.kind), ["slash", "pierce", "block"]);
    assert.equal(p.dice[2].counter, true);
    assert.deepEqual(p.vfxIds, ["flare", "ember"]);
    assert.deepEqual(p.effectIds, ["focus"], "On Use effects stay");
  });
  // The preview card shows the On Use effect, the die's Dice effect and the description.
  await bench.locator(".bench-card >> text=Poise Up").waitFor();
  await bench.locator(".bench-card .bench-line >> text=Searing").waitFor();
  // Dice reorder.
  await bench.locator('.die-row').nth(1).locator('button[aria-label="Move this die down"]').click();
  await eventually(async () => assert.deepEqual((await saved(["games", gameId, "pages", "cut"])).dice.map((d) => d.kind), ["slash", "block", "pierce"]));
  console.log("Page editor: tiles, dice by type, Counter, reorder and two Page VFX");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-page-editor.png"), fullPage: true });
  }

  // A Dice effect with two VFX, in their own panel.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=die&open=searing`);
  const panel = gm.locator('section[aria-label="Visual effects"]');
  await panel.waitFor({ timeout: 20_000 });
  await panel.locator('select[aria-label="Add a VFX"]').selectOption("ember");
  await panel.locator("text=Ember slash").waitFor();
  await panel.locator('select[aria-label="Add a VFX"]').selectOption("smoke");
  await panel.locator("text=Smoke puff").waitFor();
  await eventually(async () => {
    assert.deepEqual((await saved(["games", gameId, "vfx", "ember"])).statuses, ["searing"]);
    assert.deepEqual((await saved(["games", gameId, "vfx", "smoke"])).statuses, ["searing"]);
  });
  console.log("Dice effect: two VFX");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "2-effect-editor.png"), fullPage: true });
  }

  // A new Passive: Made for tiles and the cost stepper.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive`);
  await gm.locator(".page-head").getByRole("button", { name: "New Passive" }).click({ timeout: 20_000 });
  await gm.getByRole("menuitem", { name: "Armor Passive" }).click();
  const slots = gm.locator('[role=radiogroup][aria-label="What this Passive is for"]');
  await slots.waitFor();
  assert.equal(await slots.locator("[aria-checked=true]").innerText(), "Armor");
  await slots.locator("text=Weapon").click();
  await gm.click('button[aria-label="Raise cost"]');
  await eventually(async () => {
    const all = (await getDocs(collection(db, "games", gameId, "effects"))).docs.map((d) => d.data());
    const made = all.find((d) => d.name === "New Armor Passive");
    assert.equal(made?.slot, "weapon");
    assert.equal(made?.cost, 2);
  });
  console.log("Passive: Made for tiles and cost");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "3-passive-editor.png"), fullPage: true });
  }

  // The weapon: property and type tiles; a property sets hands.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Cinder Blade", { timeout: 20_000 });
  const plate = gm.locator(".item-editor.weapon");
  await plate.waitFor();
  await plate.locator('[aria-label="Melee properties"] >> text=Heavy').click();
  await plate.locator('[aria-label="Weapon type"] >> text=Offensive').click();
  assert.equal(await plate.locator('[aria-label="Hands"] [aria-checked=true]').innerText(), "Two");
  assert.ok(await plate.locator('[aria-label="Hands"] button').first().isDisabled(), "a property sets hands");
  await eventually(async () => {
    const w = await saved(["games", gameId, "equipment", "blade"]);
    assert.equal(w.property, "heavy");
    assert.equal(w.style, "offensive");
    assert.equal(w.hands, 2);
  });
  console.log("Weapon: property and type tiles");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "4-weapon-editor.png"), fullPage: true });
  }

  // The Page designer from a Weapon: it takes the whole studio, names the Weapon and its rules, shows
  // Page Points, flags dice that break a saved Offensive Type, switches Pages from its ribbon, slots an
  // effect from the searchable menu, and goes back to the Weapon.
  assert.equal(await plate.locator('[aria-label="Offensive Type"]').count(), 0, "weapons no longer pick a Damage Type");
  await gm.click('.item-tabs [role="tab"]:has-text("Hack")');
  const designer = gm.locator(".page-designer");
  await designer.waitFor();
  await designer.locator(".pd-chip.main", { hasText: "Cinder Blade" }).waitFor();
  await designer.locator(".pd-chip", { hasText: "Offensive Type Slash" }).waitFor();
  await designer.locator('[aria-label="Page Points"]').waitFor();
  assert.ok(await gm.locator(".item-plate .item-name").isVisible(), "the Weapon's nameplate stays above its Page");
  await designer.locator('button[aria-label="Add a Pierce die"]').click();
  await designer.locator(".pd-warn", { hasText: "Die 2 breaks Cinder Blade's Offensive Type (Slash)" }).waitFor();
  await eventually(async () => {
    const w = await saved(["games", gameId, "equipment", "blade"]);
    const hack = w.pages.find((p) => p.id === "h1");
    assert.deepEqual(hack.dice.map((d) => d.kind), ["slash", "pierce"]);
    // A new die rolls the Weapon owner's Rank range (Rank 8: 2-5).
    assert.deepEqual([hack.dice[1].basePower + 1, hack.dice[1].sides + hack.dice[1].basePower], [2, 5]);
  });
  // Tapping the name on the card jumps to the name field.
  await designer.locator('.bench-card button[aria-label="Edit the name"]').click();
  assert.equal(await gm.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Page name");
  // Slot a Dice effect from the searchable menu on the new die.
  await designer.locator(".die-row").nth(1).locator('button[aria-label="Slot a Dice effect on this die"]').click();
  await designer.locator('.effect-picker-pop input[type="search"]').fill("sear");
  await designer.locator(".effect-picker-pop .effect-picker-group", { hasText: "When it hits" }).waitFor();
  await designer.locator('.effect-picker-pop .effect-picker-opt:has-text("Searing")').click();
  await eventually(async () => assert.deepEqual((await saved(["games", gameId, "equipment", "blade"])).pages.find((p) => p.id === "h1").dice[1].effectIds, ["searing"]));
  await designer.locator(".pd-autolines", { hasText: "Pierce 2:" }).waitFor();
  console.log("Page designer: context, Page Points, Offensive Type, tap to jump, effect menu");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "7-page-designer-weapon.png"), fullPage: true });
  }
  await gm.locator('.item-tabs [role="tab"]', { hasText: "Parry" }).click();
  await gm.locator('.page-designer input[aria-label="Page name"]').waitFor();
  assert.equal(await gm.locator('.page-designer input[aria-label="Page name"]').inputValue(), "Parry");
  await gm.locator('.item-tabs [role="tab"]', { hasText: "Weapon" }).click();
  await plate.locator('[aria-label="Melee properties"]').waitFor();
  console.log("Page designer: ribbon and back to the Weapon");

  // The armor: Rank stepper.
  await gm.click(".equipment-card >> text=Gilded Plate");
  const armor = gm.locator(".item-editor.armor");
  await armor.waitFor();
  await armor.locator('button[aria-label="Lower Rank (stronger)"]').click();
  await eventually(async () => assert.equal((await saved(["games", gameId, "equipment", "plate"])).rank, 5));
  console.log("Armor: Rank stepper");
  if (SHOTS) {
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "5-armor-editor.png"), fullPage: true });
  }

  // On a phone the Page editor stacks.
  if (SHOTS) {
    await gm.setViewportSize({ width: 390, height: 844 });
    await gm.goto(`${SITE}/games/${gameId}/pages`);
    await gm.click('button[aria-label^="Searing Cut"]', { timeout: 20_000 });
    await gm.locator(".page-bench").waitFor();
    await gm.waitForTimeout(600);
    await gm.locator(".page-bench").screenshot({ path: join(SHOTS, "6-page-editor-phone.png") });
  }
  assert.deepEqual(errors, [], "no page crashed");
  console.log("Editor redesign e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
