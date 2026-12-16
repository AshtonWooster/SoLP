// End-to-end: a player loads gear onto their sheet (shared/loadGear.ts) on the Firebase emulators.
// With "Load gear from your libraries" on, Pia copies the GM's Armor and a Page from the libraries;
// then she loads a Weapon from a Workshop listing (only that piece and the effect it uses come
// along) and an Augment from an NPC listing; and from a listing's own page in the Workshop.
// Run with `npm run test:e2e -- tests/e2e/loadGear.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { chromium } from "playwright";
import { zipSync } from "fflate";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, signInWithEmailAndPassword, signOut, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc, updateDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { blankCharacter, blankNpc, normalizeNpc } from "../../shared/ruleset.ts";
import { cleanEffect } from "../../shared/effects.ts";
import { uploadPath } from "../../shared/workshop.ts";
import { publishListing } from "../../functions/src/workshop.ts";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-gear-${run}@example.com`, password: "password123", name: "Gear GM" };
const PIA = { email: `pia-gear-${run}@example.com`, password: "password123", name: "Pia" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);

const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin/app").initializeApp({ projectId: "demo-solp", storageBucket: "demo-solp.appspot.com" }, "e2e-gear");
const adminDb = require("firebase-admin/firestore").getFirestore(admin);
const bucket = require("firebase-admin/storage").getStorage(admin).bucket();

async function account({ email, password, name }) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  await updateProfile(cred.user, { displayName: name });
  await setDoc(doc(db, "users", cred.user.uid), { displayName: name, email });
  return cred.user.uid;
}

let n = 0;
const die = (kind, lo, hi) => ({ id: `d${n++}`, kind, counter: false, sides: hi - lo + 1, basePower: lo - 1 });
const page = (id, name, kind, cost, dice) => ({ id, name, kind, cost, type: "melee", dice, effect: "" });

// The GM's game, with "Load gear from your libraries" on and something in each library.
await account(GM);
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Ember ${run}` });
const gameId = made.id;
const code = (await getDoc(doc(db, "games", gameId, "gm", "meta"))).data().inviteCode;
await updateDoc(doc(db, "games", gameId), { "settings.playersLoadLibraryGear": true });
await setDoc(doc(db, "games", gameId, "equipment", "coat00000000000000001"), {
  id: "coat00000000000000001", kind: "armor", name: "Ashen Greatcoat", rank: 8, description: "Scorched wool.", passives: [{ id: "pa", name: "Warm", cost: 1, description: "" }], pages: [],
  resistances: { slash: 0.5, pierce: 1, blunt: 1.5 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "equipment", "pike00000000000000001"), {
  id: "pike00000000000000001", kind: "weapon", name: "Iron Pike", rank: 9, hands: 2, description: "", passives: [], pages: [page("jab", "Jab", "basic", 1, [die("pierce", 2, 6)])], updatedAt: 1,
});
await setDoc(doc(db, "games", gameId, "pages", "sweep0000000000000001"), { ...page("sweep0000000000000001", "Cinder Sweep", "special", 2, [die("slash", 3, 7), die("slash", 2, 5)]), updatedAt: 1 });
await signOut(auth);

const piaUid = await account(PIA);
await httpsCallable(fns, "joinGame")({ code });
const pia = blankCharacter(piaUid, "Pia");
pia.weapons = [{ id: "knife", name: "Kitchen Knife", description: "", passives: [], pages: [page("stab", "Stab", "basic", 0, [die("pierce", 1, 4)])], hands: 1 }];
await setDoc(doc(db, "games", gameId, "characters", piaUid), pia);
await signOut(auth);

// Two Workshop listings from a trusted creator: a Weapons pack and an NPC with an Augment.
const SMITH = { uid: "smith-" + run, admin: false, name: "Ashen Smith" };
await adminDb.doc(`publicProfiles/${SMITH.uid}`).set({ name: "Ashen Smith", adds: 0, trusted: true, bytes: 0, updatedAt: 1 });
const kindle = cleanEffect({ name: "Kindle", kind: "passive", note: "On hit: inflict 1 Burn" });
const unused = cleanEffect({ name: "Unused Ward", kind: "passive" });
const pkg = (contents) => ({ format: "solp-package", version: 1, name: "P", createdAt: 1, contents });
async function publish(p, form) {
  const id = `up${++n}`;
  const zip = zipSync({ "package.json": new TextEncoder().encode(JSON.stringify(p)) });
  await bucket.file(uploadPath(SMITH.uid, id, "package")).save(Buffer.from(zip), { contentType: "application/zip" });
  const { listingId } = await publishListing(adminDb, bucket, SMITH, { uploadId: id, description: "", tags: "", publicName: "Ashen Smith", agree: true, ...form });
  return listingId;
}
const ember = { id: "ember", kind: "weapon", name: "Ember Blade", rank: 7, hands: 1, description: "Never quite cools.", updatedAt: 1,
  passives: [{ id: "pk", name: "Kindle", cost: 1, description: "", effectId: "eKindle" }],
  pages: [page("e1", "Flare Cut", "basic", 1, [die("slash", 3, 7)]), page("e2", "Pyre", "special", 3, [die("slash", 4, 9), die("blunt", 3, 6)])] };
const tower = { id: "tower", kind: "armor", name: "Tower Plate", rank: 6, description: "", updatedAt: 1, passives: [{ id: "pw", name: "Ward", cost: 1, description: "", effectId: "eWard" }], pages: [], resistances: { slash: 0.5, pierce: 0.5, blunt: 1 } };
const forgeId = await publish(pkg({ equipment: { ember, tower }, effects: { eKindle: kindle, eWard: unused } }), { title: "Ember Forge", type: "equipment", description: "A blade that never cools, and the plate to match." });
const warden = normalizeNpc({ ...blankNpc(), name: "Cinder Warden", rank: 6, augment: { name: "Furnace Heart", description: "A pilot light where the heart was.", passives: [{ id: "ph", name: "Stoke", cost: 2, description: "Gain 1 Strength at turn start." }] } });
await publish(pkg({ npcs: { warden } }), { title: "Cinder Warden", type: "npc", description: "A boss with a furnace for a heart." });

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const errors = [];
const ctx = await browser.newContext({ colorScheme: "dark", viewport: { width: 1400, height: 950 }, deviceScaleFactor: SHOTS ? 2 : 1 });
await ctx.addInitScript(() => {
  localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game", "library", "sheet"] }));
  localStorage.setItem("solp-theme", "library");
});
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push(e.message));
const shot = async (name, target) => SHOTS && (await (target ?? p).screenshot({ path: join(SHOTS, `${name}.png`) }));
const sheet = async () => (await adminDb.doc(`games/${gameId}/characters/${piaUid}`).get()).data();
async function eventually(check, ms = 20_000) {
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

try {
  await p.goto(`${SITE}/login`);
  await p.fill("input[type=email]", PIA.email);
  await p.fill("input[type=password]", PIA.password);
  await p.click("button.big-button");
  await p.waitForURL(`${SITE}/`, { timeout: 20_000 });
  await p.goto(`${SITE}/games/${gameId}/characters/${piaUid}?tab=decks`);
  await p.getByRole("button", { name: "Load gear" }).click();
  const dialog = p.getByRole("dialog", { name: "Load gear" });

  // 1. From the GM's libraries: Armor, and a Page onto her Weapon. The two-handed Pike won't fit.
  await dialog.getByRole("button", { name: "Use Ashen Greatcoat" }).waitFor({ timeout: 20_000 });
  await shot("1-library", dialog.locator(".overlay-box"));
  await dialog.getByRole("button", { name: "Use Ashen Greatcoat" }).click();
  await dialog.getByRole("status").filter({ hasText: "Ashen Greatcoat is on your sheet." }).waitFor();
  await dialog.getByRole("button", { name: "Add Iron Pike" }).click();
  await dialog.getByRole("status").filter({ hasText: "both hands" }).waitFor();
  await dialog.locator(".gear-page .pv-card").first().click();
  await dialog.getByRole("status").filter({ hasText: "Cinder Sweep is on Kitchen Knife." }).waitFor();
  await eventually(async () => {
    const s = await sheet();
    assert.equal(s.armor?.name, "Ashen Greatcoat");
    assert.notEqual(s.armor.id, "coat00000000000000001", "a copy");
    assert.deepEqual(s.weapons[0].pages.map((x) => x.name), ["Stab", "Cinder Sweep"]);
  });

  // 2. From the Workshop: the Ember Blade, with only the effect it uses.
  await dialog.getByRole("tab", { name: "Workshop" }).click();
  await dialog.getByRole("button", { name: /Ember Forge/ }).click();
  await dialog.getByRole("button", { name: "Load Ember Blade" }).waitFor({ timeout: 30_000 });
  await shot("2-workshop", dialog.locator(".overlay-box"));
  await dialog.getByRole("button", { name: "Load Ember Blade" }).click();
  await dialog.getByRole("status").filter({ hasText: "Ember Blade is on your sheet." }).waitFor({ timeout: 30_000 });
  await eventually(async () => {
    const s = await sheet();
    assert.deepEqual(s.weapons.map((w) => w.name), ["Kitchen Knife", "Ember Blade"]);
  });
  const fx = (await adminDb.collection(`games/${gameId}/effects`).get()).docs.map((d) => d.data().name);
  assert.deepEqual(fx, ["Kindle"], "only what the Blade uses");
  assert.equal((await adminDb.collection(`games/${gameId}/equipment`).get()).size, 2, "the GM's library is untouched");
  await dialog.getByRole("button", { name: "Close" }).click();
  await p.locator(".item-loadout >> text=Ember Blade").waitFor({ timeout: 20_000 });
  await shot("3-sheet");

  // 3. An Augment from an NPC listing, on the Augment tab.
  await p.goto(`${SITE}/games/${gameId}/characters/${piaUid}?tab=augment`);
  await p.getByRole("button", { name: "Load an Augment" }).click();
  const aug = p.getByRole("dialog", { name: "Load an Augment" });
  await aug.getByRole("button", { name: "NPCs" }).click();
  await aug.getByRole("button", { name: /Cinder Warden/ }).click();
  await aug.getByRole("button", { name: "Load Furnace Heart" }).click();
  await aug.getByRole("status").filter({ hasText: "Your Augment is now Furnace Heart." }).waitFor({ timeout: 30_000 });
  await eventually(async () => assert.equal((await sheet()).augment.name, "Furnace Heart"));
  await aug.getByRole("button", { name: "Close" }).click();
  await p.getByLabel("Augment name").and(p.locator("[value='Furnace Heart']")).waitFor({ timeout: 20_000 });

  // 4. Straight from a listing's page: the Tower Plate onto her sheet.
  await p.goto(`${SITE}/workshop/${forgeId}`);
  const add = p.getByRole("region", { name: "Add to a game" });
  await add.getByRole("button", { name: "Load Tower Plate" }).waitFor({ timeout: 30_000 });
  await shot("4-listing-page", add);
  await add.getByRole("button", { name: "Load Tower Plate" }).click();
  await add.getByRole("status").filter({ hasText: "Tower Plate is on your sheet, in place of Ashen Greatcoat." }).waitFor({ timeout: 30_000 });
  assert.equal((await sheet()).armor.name, "Tower Plate");
  assert.deepEqual(errors, []);
  console.log("load gear: ok");
} finally {
  await browser.close();
}
process.exit(0);
