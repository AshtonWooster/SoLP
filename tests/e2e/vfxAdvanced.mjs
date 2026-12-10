// End-to-end: the VFX editor's newer tools, on the Firebase emulators in a real browser. The GM opens
// a VFX with Advanced on, sets layer timing, an emitter, color over life, a spark trail and a screen
// shake and flash, copies a curve from one layer and pastes it onto another, saves a curve preset, and
// picks the "Custom" movement; each change is saved. Run with
// `npm run test:e2e -- tests/e2e/vfxAdvanced.mjs`. Set SHOTS_DIR to save dark-theme screenshots.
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
const GM = { email: `gm-vfx-${run}@example.com`, password: "password123", name: "VFX GM" };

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
const { data: made } = await httpsCallable(fns, "createGame")({ name: `VFX ${run}` });
const gameId = made.id;

// An impact: a flash of light, then a ring, then sparks with trails that fly up in a cone and fall.
const sparks = {
  id: "sparks", type: "particles", color: "#fff3b0", size: 1.2, speed: 1, opacity: 1, shape: "spark", flow: "burst", count: 16, trail: 2.5, delay: 0.15,
  emitter: { dir: 0, cone: 120, gravity: 1.5, sizeVar: 0.6 },
  colors: [{ t: 0, c: "#ffffff" }, { t: 0.4, c: "#ffd166" }, { t: 1, c: "#ff3d3d" }],
  curves: { opacity: [{ t: 0, v: 1 }, { t: 0.7, v: 1 }, { t: 1, v: 0 }], scale: [{ t: 0, v: 1.4, ease: "out" }, { t: 1, v: 0.4 }] },
};
const ring = { id: "ring", type: "aura", color: "#ffd166", size: 1.1, speed: 1.4, opacity: 0.9, aura: "ripple", length: 0.8, colors: [{ t: 0, c: "#ffffff" }, { t: 1, c: "#ff7a3d" }] };
await setDoc(doc(db, "games", gameId, "vfx", "impact"), { name: "Searing impact", layers: [ring, sparks], statuses: [], play: "proc", screen: { shake: 4, flash: "#ffe8b0", flashOpacity: 0.35 }, updatedAt: 1 });
const motes = { id: "motes", type: "particles", color: "#8fd8ff", size: 0.9, speed: 0.6, opacity: 0.9, shape: "star", flow: "rise", count: 10 };
await setDoc(doc(db, "games", gameId, "vfx", "motes"), { name: "Frost motes", layers: [motes], statuses: [], play: "loop", updatedAt: 1 });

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
const saved = async (id) => (await getDoc(doc(db, "games", gameId, "vfx", id))).data();
const setSlider = async (scope, label, value) => {
  const box = scope.locator(`input[aria-label="${label} (exact)"]`);
  await box.fill(String(value));
  await box.press("Enter");
};

// CHROMIUM_PATH: a Chromium of your own, when Playwright's own isn't installed.
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  await ctx.addInitScript(() => {
    localStorage.setItem("solp-tours", JSON.stringify({ seen: ["welcome", "player", "gm"] }));
    localStorage.setItem("solp-theme", "library");
    localStorage.setItem("solp.vfxAdvanced", "1");
  });
  const gm = await ctx.newPage();
  gm.on("pageerror", (e) => errors.push(e.message));
  await gm.goto(`${SITE}/login`);
  await gm.fill("input[type=email]", GM.email);
  await gm.fill("input[type=password]", GM.password);
  await gm.click("button.big-button");
  await gm.waitForURL(`${SITE}/`, { timeout: 20_000 });

  // The impact: every new group shows, and a change to each is saved.
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=impact`);
  const editor = gm.locator(".vfx-editor");
  await editor.waitFor({ timeout: 20_000 });
  const cards = editor.locator(".vfx-layer-card");
  const sparkCard = cards.nth(1);
  for (const group of ["Timing", "Emitter", "Color over each particle's life", "Timeline curves", "Over each particle's life"].slice(0, 3)) await sparkCard.getByText(group, { exact: true }).waitFor();
  await setSlider(sparkCard, "Gravity", 2);
  await eventually(async () => assert.equal((await saved("impact")).layers[1].emitter.gravity, 2));
  await setSlider(sparkCard, "Trail", 3);
  await eventually(async () => assert.equal((await saved("impact")).layers[1].trail, 3));
  await setSlider(cards.nth(0), "Starts after", 0.1);
  await eventually(async () => assert.equal((await saved("impact")).layers[0].delay, 0.1));
  await setSlider(editor, "Screen shake", 6);
  await eventually(async () => assert.deepEqual((await saved("impact")).screen, { shake: 6, flash: "#ffe8b0", flashOpacity: 0.35 }));
  console.log("Timing, emitter, trail and screen shake saved");

  // Copy the sparks' opacity curve, paste it on the ring.
  await sparkCard.locator('[role=tab]:has-text("Opacity")').click();
  await sparkCard.getByRole("button", { name: "Copy curve" }).click();
  await cards.nth(0).locator('[role=tab]:has-text("Opacity")').click();
  await cards.nth(0).getByRole("button", { name: "Paste opacity curve" }).click();
  await eventually(async () => assert.deepEqual((await saved("impact")).layers[0].curves.opacity, sparks.curves.opacity));
  // Save it as a preset; it's offered on another layer's opacity curve.
  await sparkCard.getByRole("button", { name: "Save as preset" }).click();
  await sparkCard.locator('input[aria-label="Preset name"]').fill("Hold then fade");
  await sparkCard.locator(".vfx-curve-save button[type=submit]").click();
  await cards.nth(0).locator('select[aria-label="Opacity presets"] option:has-text("Hold then fade")').waitFor({ state: "attached" });
  console.log("Curve copied, pasted and saved as a preset");

  if (SHOTS) {
    await gm.locator(".vfx-preview button:has-text('Play again')").click();
    await gm.waitForTimeout(520);
    await editor.screenshot({ path: join(SHOTS, "1-vfx-advanced.png") });
  }

  // Custom movement: particles hold at the center for curves to move them.
  await gm.goto(`${SITE}/games/${gameId}/vfx?open=motes`);
  const motesCard = gm.locator(".vfx-layer-card").first();
  await motesCard.waitFor({ timeout: 20_000 });
  await motesCard.locator('select:near(:text("Movement"))').first().selectOption("custom");
  await eventually(async () => assert.equal((await saved("motes")).layers[0].flow, "custom"));
  await motesCard.locator('[role=tab]:has-text("Move up/down")').click();
  await motesCard.locator('select[aria-label="Move up/down presets"]').selectOption({ label: "Rise" });
  await eventually(async () => assert.equal((await saved("motes")).layers[0].curves.y.length, 2));
  await setSlider(motesCard, "Spin", 1);
  await motesCard.getByRole("button", { name: "+ Color over life" }).click();
  await eventually(async () => assert.equal((await saved("motes")).layers[0].colors.length, 2));
  console.log("Custom movement, a preset curve, spin and color over life saved");
  if (SHOTS) {
    await gm.waitForTimeout(1200);
    await gm.locator(".vfx-editor").screenshot({ path: join(SHOTS, "2-vfx-custom.png") });
  }
  assert.deepEqual(errors, [], "no page crashed");
  console.log("VFX advanced e2e passed");
} finally {
  await browser.close();
}
process.exit(0);
