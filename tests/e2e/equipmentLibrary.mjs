// End-to-end: the Equipment library on the Firebase emulators, in a real browser. The GM sees a
// character's Weapon and Armor there, edits the Weapon in place (it saves to the character), makes a
// library Weapon, imports an equipment file and gives a copy to the character.
// Run with `npm run test:e2e -- tests/e2e/equipmentLibrary.mjs`. Set SHOTS_DIR to save screenshots.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
const run = Date.now().toString(36);
const GM = { email: `gm-eq-${run}@example.com`, password: "password123", name: "Equipment GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Armory ${run}` });
const gameId = made.id;

const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const page = (id, name, kind, cost, dice, effect = "") => ({ id, name, kind, cost, type: "melee", dice, effect });
await setDoc(doc(db, "games", gameId, "enemies", "thug"), {
  name: "Ash Thug",
  side: "enemy",
  rank: 8,
  weapons: [
    { id: "w1", name: "Rusted Cleaver", hands: 2, rank: 8, description: "", passives: [{ id: "p1", name: "Jagged", cost: 1, description: "Bleed 1 on hit" }], pages: [page("pg1", "Hack", "basic", 1, [die("d1", "slash", 6, 2)]), page("pg2", "Rend", "special", 2, [die("d2", "slash", 8, 3), die("d3", "blunt", 4, 1)], "On Hit: Inflict 2 Bleed")] },
  ],
  armor: { id: "a1", name: "Patched Coat", rank: 8, description: "", passives: [], pages: [page("pg3", "Brace", "basic", 1, [die("d4", "block", 6, 2)])], resistances: { slash: 1, pierce: 1.5, blunt: 0.5 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 } },
  pages: [],
  deck: [{ pageId: "pg1", copies: 2 }],
  updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "equipment", "lib1"), {
  id: "lib1", kind: "armor", name: "Gilded Plate", rank: 6, description: "", passives: [{ id: "p2", name: "Bulwark", cost: 2, description: "Take 1 less damage" }],
  pages: [page("pg4", "Hold the Line", "special", 2, [die("d5", "block", 8, 3)])], resistances: { slash: 0.5, pierce: 0.5, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1,
});

// Passives say what they're for; Steady is from before they had to (it fits anywhere).
const passive = (name, slot, note) => ({ name, kind: "passive", cost: 1, note, decay: "none", rules: [], ...(slot ? { slot } : {}), updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "effects", "keen"), passive("Keen Edge", "weapon", "+1 Power on Slash dice"));
await setDoc(doc(db, "games", gameId, "effects", "hide"), passive("Thick Hide", "armor", "Take 1 less damage from Blunt"));
await setDoc(doc(db, "games", gameId, "effects", "steady"), passive("Steady", undefined, "Gain 1 Poise at the start of the Scene"));

const file = join(tmpdir(), `equipment-${run}.json`);
writeFileSync(file, JSON.stringify({ format: "solp-equipment", version: 1, game: "Workshop pack", equipment: [
  { id: "x1", kind: "weapon", name: "Moonlit Rapier", hands: 1, rank: 7, description: "", passives: [], pages: [page("pg5", "Lunge", "basic", 1, [die("d6", "pierce", 6, 3)])], updatedAt: 1 },
  { id: "x2", kind: "armor", name: "Silk Vest", description: "", passives: [], pages: [], resistances: { slash: 1, pierce: 1, blunt: 1 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1 },
] }));

/** Waits until the server has what the page shows: writes show on the page before they're saved. */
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

  // The game page's Weapons & Armor tile opens it; the old Page library link opens its Pages tab.
  await gm.goto(`${SITE}/games/${gameId}`);
  await gm.click(".screen-links.tools >> text=Weapons & Armor");
  await gm.waitForURL(`${SITE}/games/${gameId}/equipment`);
  await gm.waitForSelector(".equipment-card >> text=Rusted Cleaver", { timeout: 20_000 });
  await gm.waitForSelector(".equipment-card >> text=Patched Coat");
  await gm.waitForSelector(".equipment-card >> text=Gilded Plate");

  // Edit the character's Weapon in place: it saves to the character, deck untouched.
  await gm.click(".equipment-card >> text=Rusted Cleaver");
  await gm.fill('input[aria-label="Weapon name"]', "Rusted Greatcleaver");
  await gm.waitForSelector(".save-state.saved", { timeout: 10_000 });
  const thug = (await getDoc(doc(db, "games", gameId, "enemies", "thug"))).data();
  assert.equal(thug.weapons[0].name, "Rusted Greatcleaver");
  assert.deepEqual(thug.deck, [{ pageId: "pg1", copies: 2 }]);
  console.log("Edited a character's weapon in place");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "1-edit-in-place.png") });

  // A new library Weapon.
  await gm.locator(".page-head").getByRole("button", { name: "New", exact: true }).click();
  await gm.getByRole("menuitem", { name: "Weapon" }).click();
  await gm.waitForSelector(".equipment-card >> text=New weapon");
  await eventually(async () => {
    const lib = await getDocs(collection(db, "games", gameId, "equipment"));
    assert.ok(lib.docs.some((d) => d.data().name === "New weapon" && d.data().kind === "weapon"));
  });

  // Import a downloaded equipment file.
  await gm.setInputFiles('input[aria-label="Import weapons and armor"]', file);
  await gm.waitForSelector("text=Import from");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "2-import.png") });
  await gm.click("text=Add 2 to the library");
  await gm.waitForSelector(".equipment-card >> text=Moonlit Rapier", { timeout: 10_000 });
  await eventually(async () => {
    const after = (await getDocs(collection(db, "games", gameId, "equipment"))).docs.map((d) => d.data());
    assert.ok(after.some((d) => d.name === "Moonlit Rapier" && d.id !== "x1"));
    assert.ok(after.some((d) => d.name === "Silk Vest"));
  });
  console.log("Imported an equipment file");

  // Give a copy of the library's Rapier to the character.
  await gm.click(".equipment-card >> text=Moonlit Rapier");
  await gm.selectOption('select[aria-label="Give a copy to a character"]', "npc:thug");
  await gm.waitForSelector("text=Gave Moonlit Rapier to Ash Thug");
  await eventually(async () => {
    const given = (await getDoc(doc(db, "games", gameId, "enemies", "thug"))).data();
    assert.deepEqual(given.weapons.map((w) => w.name), ["Rusted Greatcleaver", "Moonlit Rapier"]);
  });
  console.log("Gave a library weapon to a character");

  // Armor has no Pages: its old one is flagged and can be cleared, and only Armor Passives can be slotted.
  await gm.click(".equipment-card >> text=Gilded Plate");
  await gm.waitForSelector("text=1 old Page on this armor isn't used");
  assert.equal(await gm.locator('[aria-label="Add a Page to Gilded Plate"]').count(), 0);
  // The Passive picker (EffectBrowser): a large popup listing only what fits this gear.
  await gm.click("button.browse-open:has-text('+ Slot an Armor Passive…')");
  const picker = gm.locator(".effect-browser");
  await picker.waitFor();
  const names = await picker.locator(".browse-card:not(.teaser) .browse-name").allTextContents();
  assert.ok(names.includes("Thick Hide"), "an Armor Passive is offered");
  assert.ok(names.includes("Steady"), "an older Passive made for any gear is offered");
  assert.ok(!names.includes("Keen Edge"), "a Weapon Passive isn't offered on Armor");
  await picker.locator(".browse-card", { hasText: "Thick Hide" }).getByRole("button", { name: "Slot" }).click();
  await gm.waitForSelector(".slot-row >> text=Thick Hide");
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "7-armor-passives.png") });
  await gm.click("text=Clear it");
  await gm.click("text=Clear them?");
  await gm.waitForSelector("text=Armor has no Pages: it slots Passives and resistances.");
  await eventually(async () => {
    const plate = (await getDoc(doc(db, "games", gameId, "equipment", "lib1"))).data();
    assert.deepEqual(plate.pages, []);
    assert.deepEqual(plate.passives.map((p) => p.name), ["Bulwark", "Thick Hide"]);
  });
  console.log("Armor: no Pages, Armor Passives only");

  // A new Passive says what it's for.
  await gm.goto(`${SITE}/games/${gameId}/effects?kind=passive`);
  await gm.locator(".page-head").getByRole("button", { name: "New Passive" }).click();
  await gm.getByRole("menuitem", { name: "Weapon Passive" }).click();
  await gm.waitForSelector('[role=radiogroup][aria-label="What this Passive is for"]');
  assert.equal(await gm.locator('[aria-label="What this Passive is for"] [role=radio][aria-checked=true]').innerText(), "Weapon");
  await eventually(async () => {
    const all = (await getDocs(collection(db, "games", gameId, "effects"))).docs.map((d) => d.data());
    assert.ok(all.some((d) => d.name === "New Weapon Passive" && d.slot === "weapon"));
  });
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "8-new-passive.png") });
  console.log("Made a Weapon Passive");

  // Old links to the Page library land on its Pages tab.
  await gm.goto(`${SITE}/games/${gameId}/pages`);
  await gm.waitForSelector('[role=tab][aria-selected=true] >> text=Pages');
  // The art tab names the saved Pages, never the old Page library.
  await gm.click("text=Art for every Page");
  await gm.waitForSelector("h2 >> text=Saved Pages");
  assert.equal(await gm.locator("text=Page library").count(), 0);
  if (SHOTS) await gm.screenshot({ path: join(SHOTS, "6-art-tab.png") });
  if (SHOTS) {
    await gm.goto(`${SITE}/games/${gameId}/equipment`);
    await gm.click(".equipment-card >> text=Gilded Plate");
    await gm.waitForTimeout(800);
    await gm.screenshot({ path: join(SHOTS, "3-library-armor.png") });
    await gm.setViewportSize({ width: 390, height: 844 });
    await gm.reload();
    await gm.waitForSelector(".equipment-card >> text=Gilded Plate", { timeout: 20_000 });
    await gm.screenshot({ path: join(SHOTS, "4-phone.png") });
    await gm.setViewportSize({ width: 1440, height: 900 });
    await gm.goto(`${SITE}/games/${gameId}`);
    await gm.waitForSelector(".screen-links.tools >> text=Weapons & Armor");
    await gm.locator(".screen-links.tools").screenshot({ path: join(SHOTS, "5-game-page-tile.png") });
  }
  assert.deepEqual(errors, [], "no page crashed");
  console.log("EQUIPMENT LIBRARY OK");
} finally {
  await browser.close();
}
process.exit(0);
