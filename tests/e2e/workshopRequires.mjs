// End-to-end: listings that require others, and adds that reuse what a game has (shared/dedupe.ts).
// A GM publishes a Passive pack from their game, then a Weapon using it, ticking "Require" on the
// publish form; the Weapon's page says what it needs; adding it to another game brings the pack
// along, and adding it again copies nothing.
// Run with `node scripts/test-e2e.mjs tests/e2e/workshopRequires.mjs`. SHOTS=<folder> saves dark screenshots.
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
const GM = { email: `gm-wr-${run}@example.com`, password: "password123", name: "Workshop GM" };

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


const RENDING = "rendingPassive000000001";
const BLEED = "bleedStatus000000000001";
await setDoc(doc(db, "games", gameId, "effects", BLEED), { name: "Bleed", kind: "status", note: "Lose 1 Health per stack when you act", decay: "halfAtTurnEnd", rules: [], updatedAt: 1 });
await setDoc(doc(db, "games", gameId, "effects", RENDING), {
  name: "Rending", kind: "passive", slot: "weapon", cost: 1, note: "On hit: inflict 2 Bleed", decay: "none", updatedAt: 1,
  rules: [{ id: "r1", when: "hit", checks: [], actions: [{ kind: "give", target: { who: "them" }, amount: { kind: "number", n: 2 }, effectId: BLEED }] }],
});
const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
await setDoc(doc(db, "games", gameId, "equipment", "hookedAxe0000000000001"), {
  id: "hookedAxe0000000000001", kind: "weapon", name: "Hooked Axe", rank: 8, hands: 1, category: "melee", description: "Catches and tears.",
  passives: [{ id: "p1", name: "Rending", cost: 1, description: "", effectId: RENDING }],
  pages: [{ id: "pg1", name: "Hook", kind: "basic", cost: 1, type: "melee", dice: [die("d1", "slash", 6, 2)], effect: "" }],
  updatedAt: 1,
});
const { data: other } = await httpsCallable(fns, "createGame")({ name: `Outpost ${run}` });

const browser = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {});
const errors = [];
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: "dark" });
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

  // 1. The Passive pack, published from the game.
  await gm.goto(`${SITE}/games/${gameId}/packages?publish=1&pick=effects:${RENDING}&pick=effects:${BLEED}`);
  const packForm = await publishForm("Bleed kit");
  await packForm.getByLabel("Kind").selectOption("effect");
  await packForm.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });
  const packId = gm.url().split("/").pop();

  // 2. The Weapon: its Passive comes from the pack, so the form offers to require it.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Hooked Axe", { timeout: 20_000 });
  await gm.getByRole("button", { name: "More for this weapon" }).click();
  await gm.getByRole("menuitem", { name: "Export to the Workshop…" }).click();
  const form = await publishForm("Hooked Axe");
  const requireBox = form.getByRole("checkbox", { name: /Require Bleed kit/ });
  await requireBox.waitFor({ timeout: 20_000 });
  assert.ok(await requireBox.isChecked(), "requiring is the default");
  await form.locator(".publish-requires").scrollIntoViewIfNeeded();
  await shot("1-publish-requires", form);
  await form.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });
  const axeId = gm.url().split("/").pop();
  const axe = (await adminDb.doc(`workshop/${axeId}`).get()).data();
  assert.deepEqual(axe.versions[0].requires.map((r) => r.listingId), [packId]);
  assert.equal(axe.summary, "1 weapon or armor", "the pack's effects are left out");
  await gm.locator(".workshop-requires").waitFor({ timeout: 20_000 });
  await shot("2-listing-needs", gm.locator(".workshop-hero"));

  // 3. Adding it to another game brings the pack along.
  const add = gm.getByRole("region", { name: "Add to a game" });
  await add.getByLabel("Game").selectOption(other.id);
  await add.getByRole("button", { name: "Check" }).click();
  await add.locator(".workshop-needs").waitFor({ timeout: 20_000 });
  await shot("3-add-needs", add);
  await add.getByRole("button", { name: "Add to game" }).click();
  await add.getByRole("status").waitFor({ timeout: 30_000 });
  const fx = (await adminDb.collection(`games/${other.id}/effects`).get()).docs.map((d) => d.data().name).sort();
  assert.deepEqual(fx, ["Bleed", "Rending"]);
  assert.equal((await adminDb.collection(`games/${other.id}/equipment`).get()).size, 1);

  // 4. Adding it again: everything is in the game already.
  await add.getByRole("button", { name: "Check" }).click();
  await add.locator(".workshop-reused").waitFor({ timeout: 20_000 });
  await add.locator(".workshop-reused summary").click();
  await shot("4-add-reused", add);
  await add.getByRole("button", { name: "Add to game" }).click();
  await gm.waitForFunction(() => /already in the game/.test(document.querySelector(".workshop-add [role=status]")?.textContent ?? ""), null, { timeout: 30_000 });
  assert.equal((await adminDb.collection(`games/${other.id}/equipment`).get()).size, 1, "no second Axe");
  assert.equal((await adminDb.collection(`games/${other.id}/effects`).get()).size, 2);
  assert.deepEqual(errors, []);
  console.log("workshop requires: ok");
} finally {
  await browser.close();
}
process.exit(0);
