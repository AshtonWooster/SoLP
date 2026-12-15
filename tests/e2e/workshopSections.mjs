// End-to-end: picking one kind of effect to publish, and a listing that shows under more than one
// section. The GM narrows the Packages page's effects to Passives and ticks them all; then publishes a
// Weapon that also shows under Effects, and finds it in browse under Effects > Passives.
// Run with `node scripts/test-e2e.mjs tests/e2e/workshopSections.mjs`. SHOTS=<folder> saves dark screenshots.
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
const GM = { email: `gm-wsec-${run}@example.com`, password: "password123", name: "Workshop GM" };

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



const fx = (id, name, kind, note, extra = {}) => setDoc(doc(db, "games", gameId, "effects", id), { name, kind, note, decay: "none", rules: [], updatedAt: 1, ...extra });
await fx("rendingPassive000000001", "Rending", "passive", "On hit: inflict 2 Bleed", { cost: 1, slot: "weapon" });
await fx("riposte0000000000000001", "Riposte Stance", "passive", "Counter dice gain +1 Power", { cost: 2 });
await fx("swordplay00000000000001", "Swordplay", "proficiency", "Slash dice gain +1 Power");
await fx("bleedStatus000000000001", "Bleed", "status", "Lose Health when you act", { decay: "halfAtTurnEnd" });
await fx("feint000000000000000001", "Feint", "die", "On Clash Win: gain 1 Haste");
await setDoc(doc(db, "games", gameId, "equipment", "hookedAxe0000000000001"), {
  id: "hookedAxe0000000000001", kind: "weapon", name: "Hooked Axe", rank: 8, hands: 1, category: "melee", description: "Catches and tears.",
  passives: [{ id: "p1", name: "Rending", cost: 1, description: "", effectId: "rendingPassive000000001" }],
  pages: [{ id: "pg1", name: "Hook", kind: "basic", cost: 1, type: "melee", dice: [{ id: "d1", kind: "slash", counter: false, sides: 6, basePower: 2 }], effect: "" }],
  updatedAt: 1,
});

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

try {
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // 1. Only the Passives, ticked all at once.
  await gm.goto(`${SITE}/games/${gameId}/packages`);
  await gm.getByRole("button", { name: "Effects", exact: true }).click({ timeout: 20_000 });
  const kinds = gm.getByRole("group", { name: "Show effects of one kind" });
  await kinds.getByRole("button", { name: "Passives" }).click();
  await gm.getByRole("checkbox", { name: "All passives" }).check();
  const tree = gm.locator(".package-tree");
  assert.equal(await tree.locator(".package-group", { has: kinds }).locator(".package-items li").count(), 2, "only the two Passives show");
  await gm.getByText("2 effects", { exact: false }).first().waitFor();
  await shot("1-pick-passives", gm.locator(".packages-panel"));
  // Showing every kind again: the others weren't ticked.
  await kinds.getByRole("button", { name: "All" }).click();
  assert.equal(await tree.getByRole("checkbox", { name: "Swordplay" }).isChecked(), false);

  // 2. A Weapon that also shows under Effects.
  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Hooked Axe", { timeout: 20_000 });
  await gm.getByRole("button", { name: "More for this weapon" }).click();
  await gm.getByRole("menuitem", { name: "Export to the Workshop…" }).click();
  const form = gm.getByRole("region", { name: "Publish to the Workshop" });
  await form.getByLabel("Title").fill("Hooked Axe");
  await form.getByLabel("Your public name").fill("Ashen Smith");
  await form.getByRole("checkbox", { name: /I made this/ }).check();
  await form.getByRole("group", { name: "Also show under" }).getByRole("button", { name: "Effects (Passives)" }).click();
  await shot("2-also-show-under", form.locator(".publish-sections"));
  await form.getByRole("button", { name: "Publish", exact: true }).click();
  await gm.waitForURL(/\/workshop\/[\w-]+$/, { timeout: 60_000 });
  const axeId = gm.url().split("/").pop();
  assert.deepEqual((await adminDb.doc(`workshop/${axeId}`).get()).data().sections, ["effect", "effect:passive"]);

  // 3. Browse: it's under Weapons & Armor, and Effects > Passives too.
  await gm.goto(`${SITE}/workshop`);
  await gm.getByRole("tab", { name: "Effects" }).click();
  await gm.getByRole("button", { name: "Passives" }).click();
  await gm.waitForSelector(".workshop-card >> text=Hooked Axe", { timeout: 20_000 });
  await shot("3-browse-effects-passives", gm.locator("main"));
  await gm.getByRole("button", { name: "Dice effects" }).click();
  await gm.waitForFunction(() => ![...document.querySelectorAll(".workshop-card")].some((c) => c.textContent.includes("Hooked Axe")), null, { timeout: 20_000 });
  await gm.getByRole("tab", { name: "Weapons & Armor" }).click();
  await gm.waitForSelector(".workshop-card >> text=Hooked Axe", { timeout: 20_000 });
  assert.deepEqual(errors, []);
  console.log("workshop sections: ok");
} finally {
  await browser.close();
}
process.exit(0);
