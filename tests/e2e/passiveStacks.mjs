// End-to-end: copies of the same Passive on one Weapon show as one row with a stack count
// (shared/passiveStacks.ts). The GM opens a library Weapon with three copies of Inflict Bleed: the
// Passives list and the item card each show it once with ×3, and its remove button takes off one copy.
// Run with `npm run test:e2e -- tests/e2e/passiveStacks.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, createUserWithEmailAndPassword, getAuth, updateProfile } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore, setDoc } from "firebase/firestore";
import { connectFunctionsEmulator, getFunctions, httpsCallable } from "firebase/functions";

const SITE = process.env.SMOKE_SITE ?? "http://localhost:5173";
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const run = Date.now().toString(36);
const GM = { email: `gm-stacks-${run}@example.com`, password: "password123", name: "Stacks GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `Stacks ${run}` });
const gameId = made.id;

const die = (id, kind, sides, basePower) => ({ id, kind, counter: false, sides, basePower });
const bleed = (id) => ({ id, name: "Inflict Bleed", cost: 1, description: "On Hit: inflict 1 Bleed" });
await setDoc(doc(db, "games", gameId, "equipment", "saw"), {
  id: "saw", kind: "weapon", name: "Thorn Saw", hands: 1, rank: 8, property: "small", category: "melee", style: "offensive", offensiveType: "slash", meleeRange: 1,
  description: "Every tooth is a little hook.",
  passives: [bleed("p1"), { id: "p2", name: "Keen Edge", cost: 1, description: "+1 Power on Slash dice" }, bleed("p3"), bleed("p4")],
  pages: [{ id: "h1", name: "Rip", kind: "basic", cost: 1, type: "melee", effect: "", dice: [die("e1", "slash", 6, 1), die("e2", "slash", 4, 1)] }],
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

  await gm.goto(`${SITE}/games/${gameId}/equipment`);
  await gm.click(".equipment-card >> text=Thorn Saw", { timeout: 20_000 });
  const ed = gm.locator(".item-editor.weapon");
  await ed.waitFor();

  // The Passives list: one row for Inflict Bleed with ×3, its cost per copy.
  const rows = ed.locator(".passive-sockets .slot-row");
  await eventually(async () => assert.equal(await rows.count(), 2));
  const bleedRow = rows.filter({ hasText: "Inflict Bleed" });
  assert.equal(await bleedRow.locator(".stack-count").innerText(), "×3");
  assert.equal(await bleedRow.locator(".stack-count").getAttribute("aria-label"), "3 stacks");
  assert.match(await bleedRow.innerText(), /Cost 1 each/);
  assert.equal(await rows.filter({ hasText: "Keen Edge" }).locator(".stack-count").count(), 0, "a single copy shows no count");
  // The budget still counts every copy.
  assert.match(await ed.locator(".passive-budget").innerText(), /Cost 4 \//);
  console.log("Passives list: copies stack into one row with ×3");

  // The item card: Inflict Bleed once, with ×3.
  const card = ed.locator(".item-card-passives");
  assert.equal(await card.getByText("Inflict Bleed", { exact: true }).count(), 1);
  assert.equal(await card.locator(".stack-count").innerText(), "×3");
  console.log("Item card: copies stack with ×3");

  if (SHOTS) {
    await gm.mouse.move(0, 0);
    await ed.locator('[data-field="passives"]').scrollIntoViewIfNeeded();
    await gm.waitForTimeout(500);
    await gm.screenshot({ path: join(SHOTS, "1-weapon-stacks.png") });
  }

  // Remove takes off one copy.
  await bleedRow.getByRole("button", { name: "Remove one Inflict Bleed" }).click();
  await eventually(async () => {
    const w = (await getDoc(doc(db, "games", gameId, "equipment", "saw"))).data();
    assert.deepEqual(w.passives.map((p) => p.id), ["p1", "p2", "p3"]);
  });
  await eventually(async () => assert.equal(await bleedRow.locator(".stack-count").innerText(), "×2"));
  console.log("Remove takes off one copy");

  assert.deepEqual(errors, []);
  console.log("Passive stacks end-to-end passed");
} finally {
  await browser.close();
}
process.exit(0);
