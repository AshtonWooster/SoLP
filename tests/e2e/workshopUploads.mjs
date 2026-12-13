// End-to-end: publishing to the Workshop with pictures, on the Firebase emulators in a real browser.
// A GM publishes a library Weapon whose Page has art in the game's Storage (the browser can't read
// it, so the function packs it: this used to fail with "images couldn't be read"), opens the
// Workshop page's Publish panel and uploads an equipment file and a .solp of effects, then filters
// Effects by Passives and Weapons & Armor by Armor.
// Run with `node scripts/test-e2e.mjs tests/e2e/workshopUploads.mjs`. SHOTS=<folder> saves dark screenshots.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { strToU8, zipSync } from "fflate";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";
import { connectStorageEmulator, getDownloadURL, getStorage, ref, uploadBytes } from "firebase/storage";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-ws-${run}@example.com`, password: "password123", name: "Workshop GM" };

const app = initializeApp({ projectId: "demo-solp", apiKey: "demo-key", authDomain: "demo-solp.firebaseapp.com", storageBucket: "demo-solp.appspot.com" });
const auth = getAuth(app);
connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = getFirestore(app);
connectFirestoreEmulator(db, "127.0.0.1", 8080);
const fns = getFunctions(app);
connectFunctionsEmulator(fns, "127.0.0.1", 5001);
const storage = getStorage(app);
connectStorageEmulator(storage, "127.0.0.1", 9199);

// The admin SDK, to mark the GM a trusted creator so listings go public at once.
const require = createRequire(new URL("../../functions/package.json", import.meta.url));
const admin = require("firebase-admin/app").initializeApp({ projectId: "demo-solp" }, "e2e-admin");
const adminDb = require("firebase-admin/firestore").getFirestore(admin);

const cred = await createUserWithEmailAndPassword(auth, GM.email, GM.password);
await updateProfile(cred.user, { displayName: GM.name });
await setDoc(doc(db, "users", cred.user.uid), { displayName: GM.name, email: GM.email });
await fetch("http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-solp/accounts:update", {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
  body: JSON.stringify({ localId: cred.user.uid, emailVerified: true }),
}).then((r) => assert.ok(r.ok, "email confirmed"));
await cred.user.getIdToken(true);
await adminDb.doc(`publicProfiles/${cred.user.uid}`).set({ name: "Ashen Smith", adds: 0, trusted: true, bytes: 0, updatedAt: 1 });
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Forge ${run}` });
const gameId = made.id;

// Page art in the game's Storage, as the Page editor uploads it.
const art = ref(storage, `games/${gameId}/assets/pages/cleave.png`);
await uploadBytes(art, readFileSync(new URL("../../public/icon-512.png", import.meta.url)), { contentType: "image/png" });
const artUrl = await getDownloadURL(art);
const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const page = (id, name, kind, cost, dice, extra = {}) => ({ id, name, kind, cost, type: "melee", dice, effect: "", ...extra });
await setDoc(doc(db, "games", gameId, "effects", "keen"), { name: "Keen Edge", kind: "passive", slot: "weapon", cost: 1, note: "+1 Power on Slash dice", decay: "none", rules: [], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "equipment", "zw"), {
  id: "zw", kind: "weapon", name: "Ember Zweihander", rank: 7, hands: 2, category: "melee", description: "A greatsword that never cools.",
  passives: [{ id: "p1", name: "Keen Edge", cost: 1, description: "", effectId: "keen" }],
  pages: [page("pg1", "Cleave", "basic", 2, [die("d1", "slash", 6, 3), die("d2", "slash", 4, 2)], { image: artUrl }), page("pg2", "Molten Arc", "special", 3, [die("d3", "slash", 8, 4)])],
  updatedAt: 1,
});

// Files to upload on the Workshop page: an Equipment library export and a .solp of effects.
const coatFile = join(tmpdir(), `Fixer coats ${run}.json`);
writeFileSync(coatFile, JSON.stringify({ format: "solp-equipment", version: 1, game: "Elsewhere", equipment: [
  { id: "c1", kind: "armor", name: "Grade 6 Fixer Coat", rank: 6, description: "", passives: [], pages: [page("pg3", "Brace", "basic", 1, [die("d4", "block", 6, 2)])], resistances: { slash: 0.5, pierce: 1, blunt: 1.5 }, staggerResistances: { slash: 1, pierce: 1, blunt: 1 }, updatedAt: 1 },
] }));
const effect = (name, kind, note, extra = {}) => ({ name, kind, note, decay: "none", rules: [], ...extra });
const fxFile = join(tmpdir(), `Duelist kit ${run}.solp`);
writeFileSync(fxFile, zipSync({ "package.json": strToU8(JSON.stringify({ format: "solp-package", version: 1, name: "Duelist kit", createdAt: 1, contents: { effects: {
  a: effect("Riposte Stance", "passive", "Counter dice gain +1 Power", { cost: 2, slot: "weapon", tags: ["Duelist"] }),
  b: effect("Swordplay", "proficiency", "Slash dice gain +1 Power at Rank 7 and below"),
  c: effect("Feint", "die", "On Clash Win: gain 1 Haste"),
} } })) }));

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark" });
await ctx.addInitScript(() => {
  localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm", "game"] }));
  localStorage.setItem("solp-theme", "library");
});
const gm = await ctx.newPage();
gm.on("pageerror", (e) => errors.push(e.message));
const shot = async (name, locator) => SHOTS && (locator ? locator.screenshot({ path: `${SHOTS}/${name}.png` }) : gm.screenshot({ path: `${SHOTS}/${name}.png` }));
const publishForm = async (title) => {
  const form = gm.getByRole("region", { name: "Publish to the Workshop" });
  await form.getByLabel("Title").fill(title);
  await form.getByLabel("Your public name").fill("Ashen Smith");
  await form.getByRole("checkbox", { name: /I made this/ }).check();
  return form;
};

try {
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // 1. A library Weapon straight from the Equipment library, Page art and all.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Ember Zweihander", { timeout: 20_000 });
  await gm.getByRole("button", { name: "More for this weapon" }).click();
  await gm.getByRole("menuitem", { name: "Export to the Workshop…" }).click();
  const form = await publishForm("Ember Zweihander");
  assert.equal(await form.getByLabel("Kind").inputValue(), "equipment", "the form starts on Weapons & Armor");
  await shot("1-publish-weapon", form);
  await form.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });
  const weaponId = gm.url().split("/").pop();
  const weapon = (await adminDb.doc(`workshop/${weaponId}`).get()).data();
  assert.equal(weapon.type, "equipment");
  assert.deepEqual(weapon.subtypes, ["weapon"]);
  assert.ok(weapon.thumb, "the Page art became the thumbnail");
  assert.ok(!(await gm.locator(".error").count()), "no upload error");

  // 2. The Workshop page's Publish button: upload an equipment file.
  await gm.goto(`${SITE}/workshop`);
  await gm.getByRole("button", { name: "Publish", exact: true }).click();
  const start = gm.getByRole("region", { name: "Publish to the Workshop" });
  await start.getByText(`Forge ${run}`).waitFor();
  await shot("2-workshop-publish-panel", gm.locator("main"));
  await start.getByLabel("Upload a file to publish").setInputFiles(coatFile);
  const coatForm = await publishForm("Grade 6 Fixer Coat");
  assert.equal(await coatForm.getByLabel("Kind").inputValue(), "equipment");
  await coatForm.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });

  // 3. And a .solp of effects.
  await gm.goto(`${SITE}/workshop?publish`);
  await gm.getByLabel("Upload a file to publish").setInputFiles(fxFile);
  const fxForm = await publishForm("Duelist kit");
  assert.equal(await fxForm.getByLabel("Kind").inputValue(), "effect");
  await fxForm.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });
  // Build tags travel with the set: the listing counts them and its contents can be read by build.
  const fxId = gm.url().split("/").pop();
  const fxListing = (await adminDb.doc(`workshop/${fxId}`).get()).data();
  assert.deepEqual(fxListing.builds, [{ tag: "Duelist", n: 1 }]);
  assert.deepEqual(fxListing.contents.find((l) => l.name === "Riposte Stance"), { kind: "effects", name: "Riposte Stance", ek: "passive", tags: ["Duelist"] });
  assert.ok(fxListing.words.includes("duelist"), "a build tag is searchable");
  await gm.getByRole("button", { name: /#Duelist/ }).waitFor({ timeout: 20_000 });

  // 4. Browse: Effects by kind, Weapons & Armor by Weapons or Armor.
  await gm.goto(`${SITE}/workshop`);
  await gm.getByRole("tab", { name: "Effects" }).click();
  await gm.getByRole("button", { name: "Passives" }).click();
  await gm.waitForSelector(".workshop-card >> text=Duelist kit", { timeout: 20_000 });
  await gm.getByRole("tab", { name: "Weapons & Armor" }).click();
  await gm.waitForSelector(".workshop-card >> text=Ember Zweihander", { timeout: 20_000 });
  await gm.waitForSelector(".workshop-card >> text=Grade 6 Fixer Coat");
  await shot("3-browse-weapons-armor", gm.locator("main"));
  await gm.getByRole("button", { name: "Armor", exact: true }).click();
  await gm.waitForFunction(() => document.querySelectorAll(".workshop-card").length === 1, null, { timeout: 20_000 });
  await gm.waitForSelector(".workshop-card >> text=Grade 6 Fixer Coat");
  await gm.getByRole("tab", { name: "Effects" }).click();
  await gm.getByRole("button", { name: "Dice effects" }).click();
  await gm.waitForSelector(".workshop-card >> text=Duelist kit", { timeout: 20_000 });
  await shot("4-browse-effects-by-kind", gm.locator("main"));
  assert.deepEqual(errors, []);
  console.log("workshop uploads: ok");
} finally {
  await browser.close();
}
process.exit(0);
