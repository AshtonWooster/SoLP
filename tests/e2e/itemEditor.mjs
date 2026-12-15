// End-to-end: the Weapon and Armor editor (design/item-editors) on the Firebase emulators. The GM
// opens a library Weapon: its nameplate's stat line jumps to fields, its range is changed to make a
// melee/ranged hybrid, its Pages open as tabs inside it, and ⋯ duplicates it. An Armor's stat line
// reads in words. Then the player opens her sheet: the loadout row picks which item is open.
// Run with `npm run test:e2e -- tests/e2e/itemEditor.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter, blankNpc, blankWeapon } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-item-${run}@example.com`, password: "password123", name: "Item GM" };
const PLAYER = { email: `wren-item-${run}@example.com`, password: "password123", name: "Wren" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

async function account({ email, password, name }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email });
  return cred.user.uid;
}

await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Ashen City ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;

const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const page = (id, name, kind, cost, dice, extra = {}) => ({ id, name, kind, cost, type: "melee", dice, effect: "", ...extra });
const passive = (id, name, cost, description) => ({ id, name, cost, description });
await setDoc(doc(db, "games", gameId, "equipment", "blade"), {
  id: "blade", kind: "weapon", name: "Cinder Blade", hands: 1, rank: 8, property: "small", category: "melee", style: "offensive", offensiveType: "slash", meleeRange: 1,
  description: "A short blade forged in a Backstreets kiln. It never quite cools.", set: "Ashen Vow",
  passives: [passive("p1", "Keen Edge", 1, "+1 Power on Slash dice"), passive("p2", "Ember Core", 1, "On Hit with full Light: inflict 1 Burn"), passive("p3", "Brittle Hilt", -1, "Take +1 Stagger from Blunt")],
  pages: [
    page("h1", "Hack", "basic", 1, [die("e1", "slash", 6, 1), die("e2", "slash", 4, 1)]),
    page("h2", "Parry", "basic", 1, [die("e3", "block", 6, 1), die("e4", "slash", 4, 1)]),
    page("h3", "Searing Cut", "special", 2, [die("e5", "slash", 5, 1), die("e6", "slash", 5, 2), die("e7", "evade", 4, 1)], { effect: "A cut that keeps burning." }),
  ],
  updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "equipment", "plate"), {
  id: "plate", kind: "armor", name: "Gilded Plate", rank: 6, description: "Gold leaf over Backstreets steel. Looks better than it holds.", set: "Ashen Vow",
  passives: [passive("a1", "Thick Hide", 1, "Take 1 less damage from Blunt"), passive("a2", "Triple-R Plating", 2, "Up to 20 Charge; gain 1 when hit")],
  pages: [], resistances: { slash: 0.5, pierce: 0.5, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 2 }, updatedAt: 1,
});

// Wren joins and makes her sheet: two one-handed weapons and an armor.
await signOut(auth);
const wrenUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
const ch = blankCharacter(wrenUid, "Wren");

ch.weapons = [
  { id: "w1", name: "Ember Knife", rank: 8, hands: 1, property: "small", category: "melee", style: "offensive", offensiveType: "slash", meleeRange: 1, description: "Still warm.", passives: [passive("k1", "Searing Edge", 1, "Inflicts Burn")], pages: [page("q1", "Quick Slash", "basic", 1, [die("f1", "slash", 4, 1), die("f2", "slash", 4, 1)]), page("q2", "Parry", "basic", 1, [die("f3", "block", 5, 1)])] },
  { id: "w2", name: "Ash Repeater", rank: 8, hands: 1, property: "lowCaliber", category: "ranged", style: "defensive", offensiveType: "pierce", meleeRange: 1, rangedRange: 6, description: "", passives: [], pages: [page("r1", "Snap Shot", "basic", 1, [die("g1", "pierce", 5, 1)], { type: "ranged" })] },
];
ch.armor = { id: "a1", name: "Patched Coat", rank: 8, description: "", passives: [passive("c1", "Padding", 1, "Take 1 less from Slash")], pages: [], resistances: { slash: 0.5, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 } };
ch.deck = [{ pageId: "q1", copies: 4 }, { pageId: "q2", copies: 4 }, { pageId: "r1", copies: 4 }];
await setDoc(doc(db, "games", gameId, "characters", wrenUid), ch);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
// An NPC with a fresh Weapon: no property or type picked yet.
await setDoc(doc(db, "games", gameId, "enemies", "grunt"), { ...blankNpc(), name: "Ash Grunt", side: "enemy", weapons: [{ ...blankWeapon(), id: "gw", name: "Rusty Pipe" }] });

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
const focusedIn = (p, selector) => p.evaluate((s) => !!document.activeElement?.closest(s), selector);

const browser = await chromium.launch();
const errors = [];
async function login(ctx, who) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", who.email);
  await p.fill("input[type=password]", who.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const context = async (viewport) => {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
  });
  return ctx;
};
try {
  const gm = await login(await context({ width: 1440, height: 1000 }), GM);

  // A library Weapon: one nameplate, the stat line in words.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Cinder Blade", { timeout: 20_000 });
  const ed = gm.locator(".item-editor.weapon");
  await ed.waitFor();
  assert.equal(await ed.locator(".item-name").inputValue(), "Cinder Blade");
  assert.deepEqual(await ed.locator(".item-stat").allInnerTexts(), ["Small melee", "One-handed", "Reach 1 tile", "Offensive", "Slash dice", "3 Pages"]);
  assert.match(await ed.locator(".item-eyebrow").innerText(), /in the library/i);
  assert.equal(await gm.locator(".item-loadout").count(), 0, "the library edits one item: no loadout row");
  console.log("Weapon: nameplate and stat line");

  // A stat jumps to its field.
  await ed.locator(".item-stat", { hasText: "Offensive" }).click();
  await eventually(async () => assert.ok(await focusedIn(gm, '[data-field="style"]'), "Offensive focuses the Type tiles"));
  await ed.locator(".item-stat", { hasText: "Reach 1 tile" }).click();
  await eventually(async () => assert.ok(await focusedIn(gm, '[data-field="range"]'), "Reach focuses the range"));
  console.log("Weapon: tapping a stat jumps to its field");

  // Change the range: a hybrid with a Ranged range of 4.
  await ed.getByRole("button", { name: "Change range" }).click();
  await ed.locator('input[aria-label="Ranged range"]').fill("4");
  await ed.locator('input[aria-label="Ranged range"]').blur();
  await ed.getByLabel("Hybrid: it can carry Ranged Pages too").check();
  await eventually(async () => {
    const w = await saved("games", gameId, "equipment", "blade");
    assert.equal(w.hybrid, true);
    assert.equal(w.rangedRange, 4);
  });
  await ed.locator(".item-stat", { hasText: "Reach 1 tile · range 4 tiles" }).waitFor();
  await ed.locator(".item-stat", { hasText: "Small hybrid" }).waitFor();
  console.log("Weapon: a custom range and a melee/ranged hybrid save");
  if (SHOTS) {
    await gm.mouse.move(0, 0);
    await gm.evaluate(() => window.scrollTo(0, 0));
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-weapon.png"), fullPage: true });
  }

  // Its Pages are tabs inside it: the nameplate stays.
  await ed.locator('.item-tabs [role="tab"]', { hasText: "Searing Cut" }).click();
  await ed.locator(".page-designer").waitFor();
  assert.equal(await ed.locator('.page-designer input[aria-label="Page name"]').inputValue(), "Searing Cut");
  assert.ok(await ed.locator(".item-plate .item-name").isVisible(), "the nameplate stays above the Page");
  if (SHOTS) {
    await gm.waitForTimeout(400);
    await gm.screenshot({ path: join(SHOTS, "2-page-in-weapon.png"), fullPage: true });
  }
  // A stat on the nameplate goes back to the Weapon's own tab and its field.
  await ed.locator(".item-stat", { hasText: "One-handed" }).click();
  await ed.locator('[data-field="hands"]').waitFor();
  assert.equal(await ed.locator(".page-designer").count(), 0);
  console.log("Weapon: Pages open as tabs inside it");

  // Layout (Dec 15 fixes): the Rank label sits above the gem and reads across; the Rank number is at the
  // gem's centre; the Type tiles fill their bar; dice symbols sit centred inside their cubes on the tabs.
  const box = (l) => l.boundingBox();
  await gm.waitForTimeout(800); // let the smooth scroll from the stat jump settle before measuring
  const label = await box(ed.locator(".item-rank > .bench-label"));
  const gem = await box(ed.locator(".item-gem"));
  assert.ok(label.y + label.height <= gem.y + 1, "the Rank label is above the gem");
  assert.ok(label.width > label.height, "the Rank label reads across");
  assert.ok(Math.abs(label.x + label.width / 2 - (gem.x + gem.width / 2)) < 2, "the Rank label is centred over the gem");
  const num = await box(ed.locator(".item-gem b"));
  assert.ok(Math.abs(num.x + num.width / 2 - (gem.x + gem.width / 2)) < 1.5 && Math.abs(num.y + num.height / 2 - (gem.y + gem.height / 2)) < 1.5, "the Rank number is at the gem's centre");
  await ed.locator('select[aria-label="Weapon rank"]').selectOption("7");
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "blade")).rank, 7));
  assert.equal(await ed.locator(".item-gem b").innerText(), "7");
  await ed.getByRole("button", { name: "Higher Rank (weaker)" }).click();
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "blade")).rank, 8));
  const bar = await box(ed.locator('[aria-label="Weapon type"]'));
  const last = await box(ed.locator('[aria-label="Weapon type"] button').last());
  assert.ok(bar.x + bar.width - (last.x + last.width) < 2, "the Type tiles fill their bar");
  for (const cube of await ed.locator(".item-tab .dice-icon").all()) {
    const c = await box(cube);
    const g = await box(cube.locator("svg"));
    assert.ok(g.x >= c.x && g.y >= c.y && g.x + g.width <= c.x + c.width && g.y + g.height <= c.y + c.height, "a tab's dice symbol stays inside its cube");
    assert.ok(Math.abs(g.x + g.width / 2 - (c.x + c.width / 2)) < 1 && Math.abs(g.y + g.height / 2 - (c.y + c.height / 2)) < 1, "a tab's dice symbol is centred in its cube");
  }
  console.log("Weapon: Rank label above the gem, number centred, Type bar full, tab dice centred");

  // Weapons don't pick a Damage Type for their dice any more. This one was saved with Slash: it says so
  // and the limit can be removed.
  assert.equal(await ed.locator('[aria-label="Offensive Type"]').count(), 0);
  await ed.locator('[data-field="offensiveType"]', { hasText: "Slash attack dice only" }).waitFor();
  await ed.getByRole("button", { name: "Remove the limit" }).click();
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "blade")).offensiveType, undefined));
  assert.equal(await ed.locator('[data-field="offensiveType"]').count(), 0);
  assert.equal(await ed.locator(".item-stat", { hasText: "Slash dice" }).count(), 0);
  console.log("Weapon: no Damage Type to pick; a saved one's limit can be removed");
  if (SHOTS) {
    await gm.mouse.move(0, 0);
    await gm.evaluate(() => window.scrollTo(0, 0));
    await gm.waitForTimeout(400);
    const plate = await box(ed.locator(".item-plate"));
    const build = await box(ed.locator('[data-field="build"]'));
    await gm.screenshot({ path: join(SHOTS, "6-weapon-fixes.png"), clip: { x: plate.x - 8, y: plate.y - 8, width: plate.width + 16, height: build.y + build.height - plate.y + 16 } });
  }

  // ⋯: Duplicate, Export to a file, Export to the Workshop, Remove.
  await ed.getByRole("button", { name: "More for this weapon" }).click();
  const items = await gm.getByRole("menuitem").allInnerTexts();
  assert.deepEqual(items.map((s) => s.trim()), ["Duplicate", "Export to a file", "Export to the Workshop…", "Remove weapon"]);
  await gm.getByRole("menuitem", { name: "Duplicate" }).click();
  await eventually(async () => {
    const names = (await getDocs(collection(db, "games", gameId, "equipment"))).docs.map((d) => d.data().name);
    assert.ok(names.includes("Cinder Blade (copy)"));
  });
  await gm.locator(".item-name").and(gm.locator('[value="Cinder Blade (copy)"]')).waitFor();
  console.log("Weapon: ⋯ duplicates it");

  // An Armor: the same frame; its stat line reads in words and jumps to its resistances.
  await gm.click(".equipment-card >> text=Gilded Plate");
  const ar = gm.locator(".item-editor.armor");
  await ar.waitFor();
  assert.deepEqual(await ar.locator(".item-stat").allInnerTexts(), ["Endures Slash and Pierce", "Fatal to Blunt stagger", "2 Passives", "Set: Ashen Vow"]);
  assert.equal(await ar.locator(".item-tabs").count(), 0, "Armor has no Pages tabs");
  await ar.locator(".item-stat", { hasText: "Fatal to Blunt stagger" }).click();
  await eventually(async () => assert.ok(await focusedIn(gm, '[data-field="resistances"]')));
  console.log("Armor: stat line in words");
  if (SHOTS) {
    await gm.evaluate(() => window.scrollTo(0, 0));
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "3-armor.png"), fullPage: true });
  }

  // Resistances: the arrows (buttons and keys) step between the official multipliers; any number can be typed.
  const slashRes = () => saved("games", gameId, "equipment", "plate").then((a) => a.resistances.slash);
  await ar.getByRole("button", { name: "Raise slash resistance" }).click();
  await eventually(async () => assert.equal(await slashRes(), 1));
  await ar.getByRole("button", { name: "Raise slash resistance" }).click();
  await eventually(async () => assert.equal(await slashRes(), 1.5));
  const slashInput = ar.locator('input[aria-label="slash resistance"]');
  await slashInput.press("ArrowDown");
  await eventually(async () => assert.equal(await slashRes(), 1));
  await slashInput.press("ArrowDown");
  await eventually(async () => assert.equal(await slashRes(), 0.5));
  await slashInput.fill("0.8");
  await eventually(async () => assert.equal(await slashRes(), 0.8));
  await slashInput.press("ArrowUp");
  await eventually(async () => assert.equal(await slashRes(), 1));
  await ar.getByRole("button", { name: "Lower slash resistance" }).click();
  await eventually(async () => assert.equal(await slashRes(), 0.5));
  for (let i = 0; i < 3; i++) await ar.getByRole("button", { name: "Lower stagger blunt resistance" }).click();
  await eventually(async () => assert.equal((await saved("games", gameId, "equipment", "plate")).staggerResistances.blunt, 0.5)); // Fatal x2 → Weak → Normal → Endured
  console.log("Armor: resistance arrows step through the official values; custom values can be typed");
  if (SHOTS) {
    await slashInput.fill("0.8");
    await ar.locator('[data-field="resistances"]').hover();
    await gm.waitForTimeout(400);
    await ar.locator('[data-field="resistances"]').screenshot({ path: join(SHOTS, "8-armor-resistances.png") });
  }

  // Wren's sheet: the loadout row picks which item is open.
  const wren = await login(await context({ width: 1440, height: 1000 }), PLAYER);
  await wren.goto(`${SITE}/games/${gameId}/characters/${wrenUid}?tab=decks`);
  const row = wren.locator(".item-loadout");
  await row.waitFor({ timeout: 20_000 });
  assert.equal(await row.locator(".item-loadout-card").count(), 3);
  assert.ok(await row.getByRole("button", { name: /Add weapon/ }).isDisabled(), "both hands are full");
  assert.ok(await row.getByRole("button", { name: /Add armor/ }).isDisabled(), "one armor at a time");
  assert.match(await row.locator(".item-loadout-card", { hasText: "Ember Knife" }).innerText(), /8 in your deck/);
  await wren.locator(".item-editor .item-name").and(wren.locator('[value="Ember Knife"]')).waitFor();
  await row.getByRole("button", { name: "Edit Patched Coat" }).click();
  await wren.locator(".item-editor.armor .item-name").and(wren.locator('[value="Patched Coat"]')).waitFor();
  await row.getByRole("button", { name: "Edit Ember Knife" }).click();
  const knife = wren.locator(".item-editor.weapon");
  assert.match(await knife.locator(".item-eyebrow").innerText(), /yours/i);
  // Deck copies from the Pages section save to her sheet.
  await knife.getByRole("button", { name: "Lower copies of Quick Slash" }).click();
  await eventually(async () => assert.equal((await saved("games", gameId, "characters", wrenUid)).deck.find((d) => d.pageId === "q1")?.copies, 3));
  console.log("Sheet: the loadout row opens each item; deck copies save");
  if (SHOTS) {
    await knife.locator(".item-stat", { hasText: "Reach 1 tile" }).hover();
    await wren.waitForTimeout(400);
    await wren.screenshot({ path: join(SHOTS, "4-character-sheet.png"), fullPage: true });
    await wren.setViewportSize({ width: 390, height: 844 });
    await wren.waitForTimeout(600);
    await wren.locator(".item-studio").screenshot({ path: join(SHOTS, "5-phone.png") });
  }

  // An NPC's Weapon picks its property and Offensive or Defensive too (core rules, Dec 15).
  await gm.goto(`${SITE}/games/${gameId}/npcs`);
  await gm.locator(".npc-preview", { hasText: "Ash Grunt" }).first().click({ timeout: 20_000 });
  await gm.getByRole("tab", { name: "Weapons & Armor" }).click({ timeout: 20_000 });
  const npcEd = gm.locator(".item-editor.weapon");
  await npcEd.waitFor();
  await npcEd.locator('[aria-label="Melee properties"] >> text=Medium').click();
  await npcEd.locator('[aria-label="Weapon type"] >> text=Defensive').click();
  await eventually(async () => {
    const w = (await saved("games", gameId, "enemies", "grunt")).weapons[0];
    assert.equal(w.property, "medium");
    assert.equal(w.style, "defensive");
    assert.equal(w.offensiveType, undefined);
  });
  console.log("NPC: its Weapon picks a property and Offensive or Defensive");
  if (SHOTS) {
    await gm.mouse.move(0, 0);
    await npcEd.locator('[data-field="build"]').scrollIntoViewIfNeeded();
    await gm.waitForTimeout(400);
    await npcEd.screenshot({ path: join(SHOTS, "7-npc-weapon.png") });
  }

  assert.deepEqual(errors, []);
  console.log("Item editor end-to-end passed");
} finally {
  await browser.close();
}
process.exit(0);
