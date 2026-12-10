// End-to-end: crafting (Game setting "Crafting", shared/crafting.ts) on the Firebase emulators. The GM
// turns on Crafting and Equipment can break, and has a Smoke Schematic in the item library: 2 Scrap
// Metal and any Rope make 2 Smoke Canisters, rolled with Smithing. Mira holds the Schematic and the
// materials. On her phone she asks to craft; the GM approves it in the Popups menu with +3 on the
// roll; she rolls, and her sheet gets the Smoke Canisters with the materials spent. Then the GM
// writes a recipe in the item library and marks Mira's Weapon Broken on her sheet.
// Run with `npm run test:e2e -- tests/e2e/crafting.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter } from "../../shared/ruleset.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-craft-${run}@example.com`, password: "password123", name: "Crafting GM" };
const PLAYER = { email: `mira-craft-${run}@example.com`, password: "password123", name: "Mira" };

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

const gmUid = await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Crafting ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await signOut(auth);
const miraUid = await account(PLAYER);
await httpsCallable(fns, "joinGame")({ code });
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);
await updateDoc(doc(db, "games", gameId), { "settings.crafting": true, "settings.equipmentBreaks": true });

const item = (name, extra = {}) => ({ name, description: "", kind: "item", stacking: true, maxStack: 9, updatedAt: 1, ...extra });
const library = {
  scrap: item("Scrap Metal", { description: "Bent plates and bolts.", tags: ["Metal"] }),
  hemp: item("Hemp Rope", { tags: ["Rope"] }),
  smoke: item("Smoke Canister", { description: "Throw it to fill a room with smoke." }),
  dud: item("Sputtering Canister", { description: "Smokes a little." }),
  plan: item("Smoke Schematic", {
    stacking: false,
    maxStack: 1,
    description: "Workshop notes for a smoke canister.",
    recipe: {
      output: { kind: "item", itemId: "smoke", name: "Smoke Canister", count: 2 },
      materials: [
        { itemId: "scrap", name: "Scrap Metal", count: 2 },
        { tag: "Rope", name: "Rope", count: 1 },
      ],
      ahn: 50,
      stats: ["smithing", "intelligence"],
      need: 12,
      mixedFrom: 10,
      mixed: { makes: "flawed", lose: "all", ahn: true },
      flawed: { itemId: "dud", itemName: "Sputtering Canister" },
      masterworkFrom: 30,
      masterwork: { extra: 1 },
      fail: { lose: "half", ahn: false },
      note: "Needs a workbench.",
    },
  }),
  repair: item("Field Repair Kit", { stacking: false, maxStack: 1, recipe: { output: { kind: "repair", what: "any" }, materials: [{ itemId: "scrap", name: "Scrap Metal", count: 1 }], stats: ["smithing"], need: 10, fail: { lose: "all", ahn: false } } }),
};
for (const [id, t] of Object.entries(library)) await setDoc(doc(db, "games", gameId, "items", id), t);

// Mira makes her own sheet.
await signOut(auth);
await signInWithEmailAndPassword(auth, PLAYER.email, PLAYER.password);
const inv = (id, templateId, count) => ({ ...library[templateId], recipe: undefined, id, templateId, count });
const ch = blankCharacter(miraUid, "Mira");
ch.secondary = { ...ch.secondary, smithing: 3 };
ch.ahn = 300;
ch.weapons = [{ id: "w1", name: "Ember Knife", hands: 1, description: "", passives: [{ id: "p1", name: "Searing Edge", cost: 1, description: "Inflicts Burn" }], pages: [] }];
ch.inventory = { slotCount: 9, items: [inv("i1", "scrap", 4), inv("i2", "hemp", 1), inv("i3", "plan", 1), inv("i4", "repair", 1)].map(({ recipe: _r, ...x }) => x), trinket: null };
await setDoc(doc(db, "games", gameId, "characters", miraUid), ch);
await signOut(auth);
await signInWithEmailAndPassword(auth, GM.email, GM.password);


const res = { hp: 44, maxHp: 44, stagger: 32, maxStagger: 32, light: 4, maxLight: 4, sanity: 0, maxSanity: 15 };
await setDoc(doc(db, "games", gameId, "table", "state"), {
  map: { id: "shop", name: "Workshop", width: 10, height: 6 },
  tokens: { mira: { id: "mira", name: "Mira", side: "player", x: 3, y: 2, color: "#4fb3bf", ownerId: miraUid, justice: 0, resources: res } },
  log: [],
});

async function eventually(check, ms = 15_000) {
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
async function signedIn(who, opts) {
  const ctx = await browser.newContext({ colorScheme: "dark", ...opts });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
    localStorage.setItem("solp-theme", "library");
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(`${who.name}: ${e.message}`));
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", who.email);
  await p.fill("input[type=password]", who.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  return p;
}
const shot = async (p, name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));

try {
  const gm = await signedIn(GM, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await gm.goto(`${SITE}/games/${gameId}/gm`);
  await gm.waitForSelector(".gm-map-frame", { timeout: 30_000 });

  const phone = await signedIn(PLAYER, { ...devices["Pixel 7"] });
  await phone.goto(`${SITE}/games/${gameId}/play`);
  await phone.waitForSelector(".waiting-screen", { state: "detached", timeout: 45_000 });
  await phone.locator(".pt-actions").waitFor({ timeout: 20_000 });
  await phone.getByRole("button", { name: "Crafting" }).click();
  const panel = phone.locator(".crafting-panel");
  const smoke = panel.locator(".craft-schematic", { hasText: "2 Smoke Canister" });
  await smoke.waitFor({ timeout: 15_000 });
  await smoke.locator(".chip", { hasText: "Scrap Metal 2/2" }).waitFor();
  await smoke.locator(".chip", { hasText: "Rope 1/1" }).waitFor();
  // Nothing is Broken yet, so the repair kit has nothing to do.
  await panel.locator(".craft-schematic", { hasText: "Repair a Weapon or Armor" }).locator("text=Nothing of yours that this repairs is Broken").waitFor();
  console.log("The phone lists the Schematics, with what Mira has and needs");
  await shot(phone, "1-phone-schematics");

  await smoke.getByRole("button", { name: "Ask the GM to craft" }).click();
  await panel.locator(".craft-request.state-asked", { hasText: "2 Smoke Canister" }).waitFor({ timeout: 10_000 });
  console.log("Mira asks; the request waits for the GM");

  // The GM sees it in the Popups menu, gives +3, and approves.
  await gm.locator(".rail-btn[aria-label='Popups for players'] .count-badge", { hasText: "1" }).waitFor({ timeout: 10_000 });
  await gm.click(".rail-btn[aria-label='Popups for players']");
  const req = gm.locator(".gm-craft", { hasText: "wants to craft" });
  await req.waitFor({ timeout: 10_000 });
  await req.getByLabel("Bonus on the roll").fill("3");
  await req.getByLabel("Note to the player").fill("The forge is hot: +3.");
  await shot(gm, "2-gm-approve");
  await req.getByRole("button", { name: "Approve: let them roll" }).click();
  console.log("The GM approves with +3");

  const approved = panel.locator(".craft-request.state-approved");
  await approved.waitFor({ timeout: 10_000 });
  await approved.locator("text=Your GM: The forge is hot: +3.").waitFor();
  await approved.getByRole("button", { name: /^Roll / }).click();
  const done = panel.locator(".craft-request.state-done");
  await done.waitFor({ timeout: 10_000 });
  const result = await done.innerText();
  console.log("Rolled:", result.replace(/\s+/g, " "));
  await shot(phone, "3-phone-result");

  // The sheet was settled once, as the result says.
  const sheet = await eventually(async () => {
    const s = (await getDoc(doc(db, "games", gameId, "characters", miraUid))).data();
    assert.ok(s.inventory.items.length !== 4 || s.inventory.items.find((i) => i.templateId === "scrap").count !== 4, "settled");
    return s;
  });
  const count = (tid) => sheet.inventory.items.filter((i) => i.templateId === tid).reduce((n, i) => n + i.count, 0);
  if (/Success|Masterwork/.test(result)) {
    assert.ok(count("smoke") >= 2);
    assert.equal(count("scrap"), 2);
    assert.equal(sheet.ahn, 250);
  } else if (/Mixed/.test(result)) {
    assert.equal(count("dud"), 2);
  } else {
    assert.equal(count("scrap"), 3, "a Fail loses half the Scrap, rounded up");
    assert.equal(sheet.ahn, 300);
  }
  console.log("Mira's sheet is settled:", sheet.inventory.items.map((i) => `${i.name}×${i.count}`).join(", "), `${sheet.ahn} Ahn`);
  await gm.locator(".gm-craft.state-done").waitFor({ timeout: 10_000 });
  await gm.keyboard.press("Escape");

  // The GM writes a recipe in the item library.
  await gm.goto(`${SITE}/games/${gameId}/items?open=plan`);
  const editor = gm.locator(".recipe-editor");
  await editor.waitFor({ timeout: 20_000 });
  await editor.locator(".recipe-band.band-fail").waitFor();
  await editor.scrollIntoViewIfNeeded();
  // The material rows fit the editor: nothing spills past it.
  const spill = await editor.locator(".recipe-material").evaluateAll((rows) => rows.some((r) => r.scrollWidth > r.clientWidth + 1));
  assert.equal(spill, false, "material rows fit");
  console.log("The item library shows the recipe editor");
  await shot(gm, "4-recipe-editor", editor);

  // Equipment can break: the GM marks Mira's Ember Knife Broken on her sheet.
  await gm.goto(`${SITE}/games/${gameId}/characters/${miraUid}?tab=decks`);
  const sw = gm.locator(".equip-broken-switch input");
  await sw.waitFor({ timeout: 20_000 });
  await sw.check();
  await gm.locator(".equip-box .equip-broken", { hasText: "Broken" }).waitFor();
  await eventually(async () => assert.equal((await getDoc(doc(db, "games", gameId, "characters", miraUid))).data().weapons[0].broken, true));
  console.log("The GM marks the Ember Knife Broken");
  await shot(gm, "5-broken-switch");

  assert.deepEqual(errors, []);
  console.log("Crafting e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
